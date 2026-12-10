package com.speedlimit.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.speedlimit.core.Resolution

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            KeepScreenOn()
            SpeedLimitScreen()
        }
    }

    @Composable
    private fun KeepScreenOn() {
        DisposableEffect(Unit) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            onDispose {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }
}

@Composable
private fun SpeedLimitScreen() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    var accepted by remember { mutableStateOf(prefs.getBoolean(KEY_DISCLAIMER_ACCEPTED, false)) }
    var hasLocationPermission by remember { mutableStateOf(hasFineLocation(context)) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) {
        hasLocationPermission = hasFineLocation(context)
    }

    LaunchedEffect(accepted, hasLocationPermission) {
        if (accepted) {
            if (!hasLocationPermission) {
                permissionLauncher.launch(requiredPermissions())
            } else {
                ContextCompat.startForegroundService(
                    context,
                    Intent(context, SpeedLimitService::class.java),
                )
            }
        }
    }

    val hudState by SpeedLimitState.state.collectAsState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .safeDrawingPadding(),
    ) {
        DebugHooks.TestBadge(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(16.dp),
        )

        Column(
            modifier = Modifier.align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            val res = hudState.resolution
            val isKnown = hudState.loaded && res is Resolution.Known
            val mainText = if (isKnown && res is Resolution.Known) {
                res.limitKmh.toString()
            } else {
                "—"
            }
            val subText = when {
                !hudState.loaded -> "Loading…"
                !hasLocationPermission -> "Location permission required"
                res is Resolution.Known -> SpeedLimitState.roadClassLabel(res.roadClass)
                else -> "Speed limit unknown"
            }

            Text(
                text = mainText,
                color = if (isKnown) Color.White else Color(0xFF555555),
                fontSize = 140.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = subText,
                color = Color(0xFF777777),
                fontSize = 18.sp,
                textAlign = TextAlign.Center,
            )

            if (accepted && !hasLocationPermission) {
                Spacer(modifier = Modifier.height(20.dp))
                Button(onClick = { permissionLauncher.launch(requiredPermissions()) }) {
                    Text("Grant Location Permission")
                }
            }
        }

        DebugHooks.DebugControls(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 12.dp),
        )
    }

    if (!accepted) {
        AlertDialog(
            onDismissRequest = {},
            title = { Text("Legal Notice") },
            text = {
                Text(
                    "Shows the legal maximum for cars on this road class. " +
                        "Posted signs always override. Not a navigation aid.",
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        prefs.edit().putBoolean(KEY_DISCLAIMER_ACCEPTED, true).apply()
                        accepted = true
                    },
                ) {
                    Text("Accept")
                }
            },
        )
    }
}

private fun hasFineLocation(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED

private fun requiredPermissions(): Array<String> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        arrayOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.POST_NOTIFICATIONS,
        )
    } else {
        arrayOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
    }

private const val PREFS_NAME = "speedlimit_prefs"
private const val KEY_DISCLAIMER_ACCEPTED = "disclaimer_accepted"
