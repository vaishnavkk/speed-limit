package com.speedhud.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.speedhud.app.data.PreferencesRepository
import com.speedhud.app.data.RulesRepository
import com.speedhud.app.domain.SpeedLimitEngine
import com.speedhud.app.service.DrivingLocationService
import com.speedhud.app.ui.HudScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var preferencesRepository: PreferencesRepository
    private lateinit var engine: SpeedLimitEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        preferencesRepository = PreferencesRepository(applicationContext)
        val rules = RulesRepository(applicationContext).loadRules()
        engine = SpeedLimitEngine(rules)

        setContent {
            val hudState by DrivingLocationService.hudState.collectAsState()
            val prefs by preferencesRepository.preferencesFlow.collectAsState(initial = null)
            val scope = rememberCoroutineScope()

            var hasLocationPermission by remember {
                mutableStateOf(checkLocationPermission())
            }

            LaunchedEffect(prefs) {
                prefs?.let { DrivingLocationService.syncPreferencesPreview(it, engine) }
            }

            val permissionLauncher = rememberLauncherForActivityResult(
                contract = ActivityResultContracts.RequestMultiplePermissions(),
            ) { results ->
                val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true
                val coarseGranted = results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
                hasLocationPermission = fineGranted || coarseGranted || checkLocationPermission()
                if (hasLocationPermission) {
                    DrivingLocationService.start(this@MainActivity)
                }
            }

            MaterialTheme(colorScheme = darkColorScheme()) {
                HudScreen(
                    state = hudState,
                    hasLocationPermission = hasLocationPermission,
                    onStartClick = {
                        hasLocationPermission = checkLocationPermission()
                        if (hasLocationPermission) {
                            DrivingLocationService.start(this@MainActivity)
                        } else {
                            permissionLauncher.launch(requiredPermissions())
                        }
                    },
                    onStopClick = {
                        DrivingLocationService.stop(this@MainActivity)
                    },
                    onVehicleClassChange = { vc ->
                        scope.launch { preferencesRepository.setVehicleClass(vc) }
                    },
                    onRegionPreferenceChange = { region ->
                        scope.launch { preferencesRepository.setRegionPreference(region) }
                    },
                    onAlertBufferChange = { enabled ->
                        scope.launch { preferencesRepository.setUseToleranceBuffer(enabled) }
                    },
                    onMirrorToggle = { enabled ->
                        scope.launch { preferencesRepository.setHudMirrorMode(enabled) }
                    },
                    onAudioToggle = { enabled ->
                        scope.launch { preferencesRepository.setAudioAlertEnabled(enabled) }
                    },
                )
            }
        }
    }

    private fun checkLocationPermission(): Boolean {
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

    private fun requiredPermissions(): Array<String> {
        val perms = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms += Manifest.permission.POST_NOTIFICATIONS
        }
        return perms.toTypedArray()
    }
}
