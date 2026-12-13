package com.speedlimit.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.speedlimit.core.LimitResolver
import com.speedlimit.core.Matcher
import com.speedlimit.core.Resolution
import com.speedlimit.core.RuleSet
import com.speedlimit.core.SegmentIndex
import com.speedlimit.core.SegmentLoader
import java.util.concurrent.Executors

class SpeedLimitService : Service() {
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private lateinit var fusedClient: FusedLocationProviderClient
    private lateinit var traceLogger: TraceLogger

    private data class FixSnapshot(val lat: Double, val lon: Double, val wayId: Long)

    @Volatile
    private var matcher: Matcher? = null

    @Volatile
    private var latestFix: FixSnapshot? = null

    private var updatesStarted = false

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val loc = result.lastLocation ?: return
            val currentMatcher = matcher ?: return
            val ageMs = ((SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos) / 1_000_000L)
                .coerceAtLeast(0L)
            val accuracyM = if (loc.hasAccuracy()) loc.accuracy.toDouble() else Double.POSITIVE_INFINITY
            val speedMps = if (loc.hasSpeed()) loc.speed.toDouble() else 0.0
            val bearingDeg = if (loc.hasBearing()) loc.bearing.toDouble() else Double.NaN

            val details = currentMatcher.matchDetailed(
                lat = loc.latitude,
                lon = loc.longitude,
                accuracyM = accuracyM,
                speedMps = speedMps,
                bearingDeg = bearingDeg,
                ageMs = ageMs,
            )
            latestFix = FixSnapshot(loc.latitude, loc.longitude, details.matchedSegment?.id ?: -1L)
            SpeedLimitState.update(loaded = true, details = details)
            updateNotification(details.displayed)
            val nowMs = System.currentTimeMillis()
            val lat = loc.latitude
            val lon = loc.longitude
            ioExecutor.execute {
                traceLogger.log(nowMs, lat, lon, speedMps, accuracyM, bearingDeg, details)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        traceLogger = TraceLogger(this)
        ensureChannel()
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            buildNotification("Loading road segments…"),
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            } else {
                0
            },
        )
        loadDataAsync()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startLocationUpdatesIfPermitted()
        return START_STICKY
    }

    override fun onDestroy() {
        if (activeInstance === this) activeInstance = null
        if (updatesStarted) {
            fusedClient.removeLocationUpdates(locationCallback)
            updatesStarted = false
        }
        ioExecutor.execute { traceLogger.close() }
        ioExecutor.shutdown()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun loadDataAsync() {
        ioExecutor.execute {
            traceLogger.open()
            try {
                val rulesText = assets.open("kerala_lmv.json").bufferedReader().use { it.readText() }
                val rules = RuleSet.parse(rulesText)
                val segments = assets.open("segments.jsonl").bufferedReader().use { SegmentLoader.parse(it) }
                val index = SegmentIndex(segments)
                matcher = Matcher(
                    index = index,
                    resolver = LimitResolver(rules),
                    assumeOutsideUrban = { DebugHooks.isAssumeOutsideUrban() },
                )
                SpeedLimitState.update(loaded = true, resolution = Resolution.Unknown("waiting for GPS"))
                updateNotification("—")
            } catch (_: Exception) {
                SpeedLimitState.update(loaded = false, resolution = Resolution.Unknown("failed to load data"))
                updateNotification("Data load error")
            }
        }
    }

    private fun startLocationUpdatesIfPermitted() {
        if (updatesStarted) return
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, UPDATE_INTERVAL_MS)
            .setMinUpdateIntervalMillis(UPDATE_INTERVAL_MS)
            .build()
        fusedClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
        updatesStarted = true
    }

    private fun ensureChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Speed Limit Active",
            NotificationManager.IMPORTANCE_LOW,
        )
        nm.createNotificationChannel(channel)
    }

    private fun updateNotification(resolution: Resolution) {
        val text = when (resolution) {
            is Resolution.Known -> "${resolution.limitKmh} km/h · ${SpeedLimitState.roadClassLabel(resolution.roadClass)}"
            is Resolution.Unknown -> "—"
        }
        updateNotification(text)
    }

    private fun updateNotification(content: String) {
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildNotification(content))
    }

    private fun buildNotification(content: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("Speed Limit")
            .setContentText(content)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "speedlimit_active"
        private const val NOTIFICATION_ID = 1001
        private const val UPDATE_INTERVAL_MS = 1000L

        @Volatile
        private var activeInstance: SpeedLimitService? = null

        fun recordSign(value: String): Boolean {
            val svc = activeInstance ?: return false
            val nowMs = System.currentTimeMillis()
            val fix = svc.latestFix
            svc.ioExecutor.execute {
                svc.traceLogger.logSign(nowMs, fix?.lat, fix?.lon, fix?.wayId ?: -1L, value)
            }
            return true
        }
    }
}
