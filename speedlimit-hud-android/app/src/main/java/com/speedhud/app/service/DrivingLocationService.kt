package com.speedhud.app.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.speedhud.app.MainActivity
import com.speedhud.app.R
import com.speedhud.app.data.OverpassRoadLookupRepository
import com.speedhud.app.data.PreferencesRepository
import com.speedhud.app.data.RoadLookupRepository
import com.speedhud.app.data.RulesRepository
import com.speedhud.app.data.UserHudPreferences
import com.speedhud.app.data.model.DrivingHudState
import com.speedhud.app.data.model.OsmRoadContext
import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.RoadCategory
import com.speedhud.app.data.model.StateCode
import com.speedhud.app.domain.SpeedLimitEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

class DrivingLocationService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var preferencesRepository: PreferencesRepository
    private lateinit var roadRepo: RoadLookupRepository
    private lateinit var engine: SpeedLimitEngine

    private var currentPrefs = UserHudPreferences()
    private var lastLocation: Location? = null
    private var lastLookupLocation: Location? = null
    private var lastLookupBearingDeg: Float? = null
    private var lastLookupTimestampMs: Long = 0L
    private var lookupJob: Job? = null
    private var cachedRoadContext: OsmRoadContext? = null

    private var lastAlertBeepMs: Long = 0L
    private var lastSpokenLimitKmh: Int? = null
    private var lastSpokenSpecialZone: Boolean = false
    private var tts: TextToSpeech? = null
    private var ttsReady: Boolean = false
    private var toneGenerator: ToneGenerator? = null

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val location = result.lastLocation ?: return
            handleLocationUpdate(location)
        }
    }

    override fun onCreate() {
        super.onCreate()
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
        preferencesRepository = PreferencesRepository(applicationContext)
        roadRepo = OverpassRoadLookupRepository()
        val rules = RulesRepository(applicationContext).loadRules()
        engine = SpeedLimitEngine(rules)

        initAudioAndTts()
        createNotificationChannel()
        observePreferences()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopTrackingAndSelf()
            return START_NOT_STICKY
        }

        if (!hasLocationPermission()) {
            _hudState.update {
                it.copy(
                    isTracking = false,
                    statusMessage = "Location permission required",
                )
            }
            stopSelf()
            return START_NOT_STICKY
        }

        startInForeground(buildNotification("Monitoring road speed limit"))
        _hudState.update {
            it.copy(
                isTracking = true,
                statusMessage = "Acquiring GPS signal...",
            )
        }
        startLocationUpdates()
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        runCatching { fusedLocationClient.removeLocationUpdates(locationCallback) }
        lookupJob?.cancel()
        runCatching {
            tts?.stop()
            tts?.shutdown()
        }
        runCatching { toneGenerator?.release() }
        serviceScope.cancel()
        _hudState.update {
            it.copy(
                isTracking = false,
                statusMessage = "HUD paused",
            )
        }
        super.onDestroy()
    }

    private fun initAudioAndTts() {
        runCatching {
            tts = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    val result = tts?.setLanguage(Locale("en", "IN"))
                    ttsReady = result != TextToSpeech.LANG_MISSING_DATA &&
                        result != TextToSpeech.LANG_NOT_SUPPORTED
                }
            }
        }
        runCatching {
            toneGenerator = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 85)
        }
    }

    private fun observePreferences() {
        serviceScope.launch {
            preferencesRepository.preferencesFlow.collect { prefs ->
                currentPrefs = prefs
                recomputeHudState(lastLocation, cachedRoadContext, null)
            }
        }
    }

    private fun startInForeground(notification: Notification) {
        val foregroundType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        } else {
            0
        }
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            notification,
            foregroundType,
        )
    }

    private fun startLocationUpdates() {
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, GPS_INTERVAL_MS)
            .setMinUpdateIntervalMillis(1000L)
            .setWaitForAccurateLocation(false)
            .build()

        runCatching {
            fusedLocationClient.requestLocationUpdates(
                request,
                locationCallback,
                Looper.getMainLooper(),
            )
        }.onFailure { err ->
            _hudState.update {
                it.copy(
                    isTracking = false,
                    statusMessage = "Location error: ${err.message ?: "unavailable"}",
                )
            }
            stopSelf()
        }
    }

    private fun handleLocationUpdate(location: Location) {
        lastLocation = location
        recomputeHudState(location, cachedRoadContext, null)

        val speedKmh = extractSpeedKmh(location)
        val now = System.currentTimeMillis()
        val isFirstFix = lastLookupLocation == null
        val elapsedMs = now - lastLookupTimestampMs

        val movedFarEnough = lastLookupLocation?.let {
            location.distanceTo(it) >= MIN_LOOKUP_DISTANCE_METERS
        } ?: true

        val headingChanged = if (location.hasBearing() && lastLookupBearingDeg != null) {
            angularDifferenceDeg(location.bearing, lastLookupBearingDeg!!) > HEADING_CHANGE_THRESHOLD_DEG
        } else {
            false
        }

        val maxIntervalElapsed = elapsedMs >= MAX_LOOKUP_INTERVAL_MS
        val minThrottlePassed = isFirstFix || elapsedMs >= MIN_LOOKUP_THROTTLE_MS
        val speedGatePassed = isFirstFix || speedKmh >= MIN_MOVING_SPEED_KMH || maxIntervalElapsed

        val shouldQuery = (lookupJob == null || lookupJob?.isActive == false) &&
            minThrottlePassed &&
            speedGatePassed &&
            (isFirstFix || movedFarEnough || headingChanged || maxIntervalElapsed)

        if (shouldQuery) {
            lastLookupLocation = location
            lastLookupTimestampMs = now
            if (location.hasBearing()) {
                lastLookupBearingDeg = location.bearing
            }
            lookupJob = serviceScope.launch {
                val bearing = if (location.hasBearing()) location.bearing else null
                val roadContext = roadRepo.lookupRoad(
                    latitude = location.latitude,
                    longitude = location.longitude,
                    bearingDegrees = bearing,
                )
                if (roadContext != null) {
                    cachedRoadContext = roadContext
                    recomputeHudState(lastLocation, roadContext, null)
                } else {
                    recomputeHudState(
                        lastLocation,
                        cachedRoadContext,
                        "Road lookup unavailable (using last known)",
                    )
                }
            }
        }
    }

    private fun recomputeHudState(
        location: Location?,
        roadInfo: OsmRoadContext?,
        lookupError: String?,
    ) {
        val speedKmh = location?.let(::extractSpeedKmh) ?: 0

        val lat = location?.latitude ?: 10.0
        val lon = location?.longitude ?: 76.3
        val activeState = engine.detectState(
            latitude = lat,
            longitude = lon,
            hintState = roadInfo?.stateCode,
            preference = currentPrefs.regionPreference,
        )

        val cityOverride = if (location != null) {
            engine.detectCityOverride(location.latitude, location.longitude, roadInfo?.cityName)
        } else {
            roadInfo?.cityName
        }

        val resolution = engine.resolve(
            road = roadInfo,
            state = activeState,
            vehicleClass = currentPrefs.vehicleClass,
            cityOverrideName = cityOverride,
            useToleranceBuffer = currentPrefs.useToleranceBuffer,
        )

        val overspeeding = engine.isOverspeeding(
            currentSpeedKmh = speedKmh,
            alertThresholdKmh = resolution.alertThresholdKmh,
        )

        if (resolution.limitKmh != null &&
            (resolution.limitKmh != lastSpokenLimitKmh || resolution.isSpecialZone != lastSpokenSpecialZone)
        ) {
            lastSpokenLimitKmh = resolution.limitKmh
            lastSpokenSpecialZone = resolution.isSpecialZone
            if (currentPrefs.voiceAlerts) {
                speakLimitChange(resolution.limitKmh, resolution.isSpecialZone, resolution.roadCategory)
            }
        }

        if (overspeeding && currentPrefs.voiceAlerts) {
            maybePlayOverspeedBeep()
        }

        val status = when {
            location == null && !_hudState.value.isTracking -> "Ready to start HUD"
            location == null -> "Acquiring GPS signal..."
            resolution.limitKmh == null -> resolution.reason
            overspeeding -> "OVERSPEED (${speedKmh} > ${resolution.alertThresholdKmh} km/h)"
            else -> resolution.reason
        }

        _hudState.update { prev ->
            prev.copy(
                currentSpeedKmh = speedKmh,
                speedLimitKmh = resolution.limitKmh,
                alertThresholdKmh = resolution.alertThresholdKmh,
                isSpecialZone = resolution.isSpecialZone,
                isOverspeeding = overspeeding,
                roadName = if (location == null && roadInfo == null) "Waiting for GPS..." else resolution.roadName,
                roadRef = resolution.roadRef,
                roadCategory = if (roadInfo == null) RoadCategory.UNKNOWN else resolution.roadCategory,
                activeState = activeState,
                regionPreference = currentPrefs.regionPreference,
                vehicleClass = currentPrefs.vehicleClass,
                useToleranceBuffer = currentPrefs.useToleranceBuffer,
                hudMirrorMode = currentPrefs.hudMirrorMode,
                voiceAlerts = currentPrefs.voiceAlerts,
                statusMessage = status,
                gpsAccuracyMeters = if (location?.hasAccuracy() == true) location.accuracy else prev.gpsAccuracyMeters,
                lastLookupError = lookupError,
                latitude = location?.latitude,
                longitude = location?.longitude,
            )
        }

        if (_hudState.value.isTracking) {
            val limitLabel = resolution.limitKmh?.let { "$it km/h" } ?: "--"
            val notifText = "${speedKmh} km/h • Limit $limitLabel • ${resolution.roadName}"
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, buildNotification(notifText))
        }
    }

    private fun extractSpeedKmh(location: Location): Int {
        if (!location.hasSpeed()) return 0
        val raw = (location.speed * 3.6f).roundToInt().coerceAtLeast(0)
        return if (raw < 2) 0 else raw
    }

    private fun speakLimitChange(
        limitKmh: Int,
        isSpecialZone: Boolean,
        category: RoadCategory,
    ) {
        if (!ttsReady) return
        val phrase = if (isSpecialZone) {
            val zoneName = if (category == RoadCategory.SCHOOL_ZONE) "School zone" else "Hospital zone"
            "$zoneName. Speed limit $limitKmh."
        } else {
            "Speed limit $limitKmh"
        }
        runCatching {
            tts?.speak(phrase, TextToSpeech.QUEUE_FLUSH, null, "limit_$limitKmh")
        }
    }

    private fun maybePlayOverspeedBeep() {
        val now = System.currentTimeMillis()
        if (now - lastAlertBeepMs < ALERT_BEEP_COOLDOWN_MS) return
        lastAlertBeepMs = now
        runCatching {
            toneGenerator?.startTone(ToneGenerator.TONE_PROP_BEEP2, 200)
        }
    }

    private fun angularDifferenceDeg(a: Float, b: Float): Float {
        return abs((a - b + 540f) % 360f - 180f)
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun stopTrackingAndSelf() {
        runCatching { fusedLocationClient.removeLocationUpdates(locationCallback) }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            getString(R.string.notification_channel_id),
            getString(R.string.notification_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Active GPS speed limit monitoring"
        }
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(contentText: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopIntent = Intent(this, DrivingLocationService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, getString(R.string.notification_channel_id))
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(contentText)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPendingIntent)
            .addAction(android.R.drawable.ic_media_pause, "Stop", stopPendingIntent)
            .build()
    }

    companion object {
        const val ACTION_START = "com.speedhud.app.action.START"
        const val ACTION_STOP = "com.speedhud.app.action.STOP"

        private const val NOTIFICATION_ID = 1001
        private const val GPS_INTERVAL_MS = 2_000L
        private const val MIN_LOOKUP_DISTANCE_METERS = 150f
        private const val HEADING_CHANGE_THRESHOLD_DEG = 30f
        private const val MAX_LOOKUP_INTERVAL_MS = 60_000L
        private const val MIN_LOOKUP_THROTTLE_MS = 8_000L
        private const val MIN_MOVING_SPEED_KMH = 5
        private const val ALERT_BEEP_COOLDOWN_MS = 10_000L

        private val _hudState = MutableStateFlow(DrivingHudState())
        val hudState: StateFlow<DrivingHudState> = _hudState.asStateFlow()

        fun start(context: Context) {
            val intent = Intent(context, DrivingLocationService::class.java).apply {
                action = ACTION_START
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, DrivingLocationService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }

        fun syncPreferencesPreview(prefs: UserHudPreferences, engine: SpeedLimitEngine) {
            _hudState.update { prev ->
                val state = when (prefs.regionPreference) {
                    RegionPreference.KL -> StateCode.KL
                    RegionPreference.TN -> StateCode.TN
                    RegionPreference.AUTO -> prev.activeState
                }
                val overspeeding = engine.isOverspeeding(
                    currentSpeedKmh = prev.currentSpeedKmh,
                    alertThresholdKmh = prev.alertThresholdKmh,
                )
                prev.copy(
                    activeState = state,
                    regionPreference = prefs.regionPreference,
                    vehicleClass = prefs.vehicleClass,
                    useToleranceBuffer = prefs.useToleranceBuffer,
                    hudMirrorMode = prefs.hudMirrorMode,
                    voiceAlerts = prefs.voiceAlerts,
                    isOverspeeding = overspeeding,
                )
            }
        }
    }
}
