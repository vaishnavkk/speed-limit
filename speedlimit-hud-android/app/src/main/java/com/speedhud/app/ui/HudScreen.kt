package com.speedhud.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.speedhud.app.data.model.DrivingHudState
import com.speedhud.app.data.model.VehicleClass
import kotlinx.coroutines.delay

private val PureBlack = Color(0xFF000000)
private val CircleNormalRed = Color(0xFFD32F2F)
private val CircleOverspeedRed = Color(0xFFFF3B30)
private val CircleSpecialYellow = Color(0xFFFFD60A)
private val DimGray = Color(0xFF8E8E93)
private val SubtleGray = Color(0xFF636366)
private val ControlBarBg = Color(0xFF121214)

@Composable
fun HudScreen(
    state: DrivingHudState,
    hasLocationPermission: Boolean,
    onStartClick: () -> Unit,
    onStopClick: () -> Unit,
    onVehicleClassChange: (VehicleClass) -> Unit,
    onMirrorToggle: (Boolean) -> Unit,
    onVoiceToggle: (Boolean) -> Unit,
) {
    var controlsVisible by remember { mutableStateOf(true) }
    var interactionTick by remember { mutableIntStateOf(0) }

    // AMOLED burn-in protection: shift center column by 6 px every 60 s in a 4-corner cycle
    var burnInCorner by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(60_000L)
            burnInCorner = (burnInCorner + 1) % 4
        }
    }
    val burnInOffset = when (burnInCorner) {
        0 -> IntOffset(0, 0)
        1 -> IntOffset(6, 0)
        2 -> IntOffset(6, 6)
        else -> IntOffset(0, 6)
    }

    // Auto-hide bottom control bar after 6 s while tracking
    LaunchedEffect(controlsVisible, state.isTracking, interactionTick) {
        if (controlsVisible && state.isTracking) {
            delay(6_000L)
            controlsVisible = false
        }
    }

    val ringColor by animateColorAsState(
        targetValue = when {
            state.isSpecialZone -> CircleSpecialYellow
            state.isOverspeeding -> CircleOverspeedRed
            else -> CircleNormalRed
        },
        label = "ringColor",
    )

    val limitNumberColor by animateColorAsState(
        targetValue = when {
            state.isOverspeeding -> CircleOverspeedRed
            state.isSpecialZone -> CircleSpecialYellow
            else -> Color.White
        },
        label = "limitNumberColor",
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PureBlack)
            .graphicsLayer {
                if (state.hudMirrorMode) {
                    scaleX = -1f
                }
            }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) {
                controlsVisible = !controlsVisible
                interactionTick++
            },
    ) {
        // Center Speed Limit Circle + Dim Speed & Road Label
        Column(
            modifier = Modifier
                .align(Alignment.Center)
                .offset { burnInOffset }
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(230.dp)
                    .clip(CircleShape)
                    .background(PureBlack)
                    .border(width = 12.dp, color = ringColor, shape = CircleShape),
            ) {
                Text(
                    text = state.speedLimitKmh?.toString() ?: "--",
                    fontSize = 96.sp,
                    fontWeight = FontWeight.Bold,
                    color = limitNumberColor,
                    textAlign = TextAlign.Center,
                    lineHeight = 100.sp,
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            val gpsSpeedText = if (state.isTracking) {
                "${state.currentSpeedKmh} km/h"
            } else {
                "-- km/h"
            }
            Text(
                text = gpsSpeedText,
                fontSize = 28.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (state.isOverspeeding) CircleOverspeedRed else DimGray,
            )

            Spacer(modifier = Modifier.height(8.dp))

            val primaryRoad = state.roadRef?.takeIf { it.isNotBlank() } ?: state.roadName
            val roadStateLabel = if (state.isTracking) {
                "$primaryRoad · ${state.activeState.name} · ${state.roadCategory.displayName}"
            } else {
                "${state.activeState.name} · ${state.statusMessage}"
            }
            Text(
                text = roadStateLabel,
                fontSize = 14.sp,
                color = SubtleGray,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }

        // Tap-revealed dark bottom control bar
        AnimatedVisibility(
            visible = controlsVisible,
            enter = fadeIn() + slideInVertically { it / 2 },
            exit = fadeOut() + slideOutVertically { it / 2 },
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 14.dp),
        ) {
            Surface(
                color = ControlBarBg,
                shape = RoundedCornerShape(18.dp),
                border = BorderStroke(1.dp, Color(0xFF262629)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    // Vehicle selector: CAR, BIKE, BUS
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val quickVehicles = listOf(
                            VehicleClass.M1_CAR to "CAR",
                            VehicleClass.TWO_WHEELER to "BIKE",
                            VehicleClass.M2_M3_BUS to "BUS",
                        )
                        quickVehicles.forEach { (vc, label) ->
                            val selected = state.vehicleClass == vc
                            OutlinedButton(
                                onClick = {
                                    interactionTick++
                                    onVehicleClassChange(vc)
                                },
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(
                                    1.dp,
                                    if (selected) Color.White else Color(0xFF3A3A3C),
                                ),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = if (selected) Color(0xFF2C2C2E) else PureBlack,
                                    contentColor = if (selected) Color.White else DimGray,
                                ),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(40.dp),
                            ) {
                                Text(
                                    text = label,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }

                    // Start/Stop, Mirror, Voice controls
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Button(
                            onClick = {
                                interactionTick++
                                if (state.isTracking) onStopClick() else onStartClick()
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (state.isTracking) CircleOverspeedRed else CircleNormalRed,
                                contentColor = Color.White,
                            ),
                            modifier = Modifier
                                .weight(1.3f)
                                .height(44.dp),
                        ) {
                            Text(
                                text = when {
                                    state.isTracking -> "Stop"
                                    hasLocationPermission -> "Start HUD"
                                    else -> "Start HUD"
                                },
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }

                        OutlinedButton(
                            onClick = {
                                interactionTick++
                                onMirrorToggle(!state.hudMirrorMode)
                            },
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(
                                1.dp,
                                if (state.hudMirrorMode) Color.White else Color(0xFF3A3A3C),
                            ),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (state.hudMirrorMode) Color(0xFF2C2C2E) else PureBlack,
                                contentColor = if (state.hudMirrorMode) Color.White else DimGray,
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .height(44.dp),
                        ) {
                            Text(
                                text = "Mirror",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }

                        OutlinedButton(
                            onClick = {
                                interactionTick++
                                onVoiceToggle(!state.voiceAlerts)
                            },
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(
                                1.dp,
                                if (state.voiceAlerts) Color.White else Color(0xFF3A3A3C),
                            ),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (state.voiceAlerts) Color(0xFF2C2C2E) else PureBlack,
                                contentColor = if (state.voiceAlerts) Color.White else DimGray,
                            ),
                            modifier = Modifier
                                .weight(1.1f)
                                .height(44.dp),
                        ) {
                            Text(
                                text = if (state.voiceAlerts) "Voice On" else "Muted",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            }
        }
    }
}
