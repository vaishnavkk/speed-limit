package com.speedhud.app.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.speedhud.app.data.model.HudState
import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.VehicleClass

private val HudBgDark = Color(0xFF0A0D12)
private val HudBgAlert = Color(0xFF2B0909)
private val CardBg = Color(0xFF141922)
private val AccentBlue = Color(0xFF3B82F6)
private val AccentGreen = Color(0xFF22C55E)
private val AlertRed = Color(0xFFEF4444)
private val SignRed = Color(0xFFD92D20)
private val TextMuted = Color(0xFF94A3B8)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HudScreen(
    state: HudState,
    hasLocationPermission: Boolean,
    onStartClick: () -> Unit,
    onStopClick: () -> Unit,
    onVehicleClassChange: (VehicleClass) -> Unit,
    onRegionPreferenceChange: (RegionPreference) -> Unit,
    onAlertBufferChange: (Boolean) -> Unit,
    onMirrorToggle: (Boolean) -> Unit,
    onAudioToggle: (Boolean) -> Unit,
) {
    val view = LocalView.current
    DisposableEffect(state.isTracking) {
        view.keepScreenOn = state.isTracking
        onDispose { view.keepScreenOn = false }
    }

    val backgroundColor by animateColorAsState(
        targetValue = if (state.isOverspeeding) HudBgAlert else HudBgDark,
        label = "hudBg",
    )

    val speedColor by animateColorAsState(
        targetValue = when {
            state.isOverspeeding -> AlertRed
            state.isTracking -> Color.White
            else -> TextMuted
        },
        label = "speedColor",
    )

    Surface(
        modifier = Modifier
            .fillMaxSize()
            .graphicsLayer {
                if (state.hudMirrorMode) {
                    scaleY = -1f
                }
            },
        color = backgroundColor,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Top bar
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text(
                        text = "SpeedLimit HUD",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                    )
                    val regionBadge = if (state.regionPreference == RegionPreference.AUTO) {
                        "${state.activeState.displayName} (Auto)"
                    } else {
                        state.activeState.displayName
                    }
                    val gpsText = state.gpsAccuracyMeters?.let { " • GPS ±${it.toInt()}m" } ?: ""
                    Text(
                        text = "$regionBadge$gpsText",
                        style = MaterialTheme.typography.bodySmall,
                        color = AccentBlue,
                        fontWeight = FontWeight.Medium,
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CompactToggleChip(
                        label = if (state.audioAlertEnabled) "Beep ON" else "Muted",
                        selected = state.audioAlertEnabled,
                        onClick = { onAudioToggle(!state.audioAlertEnabled) },
                    )
                    CompactToggleChip(
                        label = if (state.hudMirrorMode) "Mirror ON" else "Mirror",
                        selected = state.hudMirrorMode,
                        onClick = { onMirrorToggle(!state.hudMirrorMode) },
                    )
                }
            }

            // Overspeed warning banner
            if (state.isOverspeeding && state.speedLimitKmh != null) {
                Surface(
                    color = AlertRed,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "OVER SPEED LIMIT — SLOW DOWN (${state.currentSpeedKmh} / ${state.speedLimitKmh} km/h)",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                        style = MaterialTheme.typography.labelLarge,
                        modifier = Modifier.padding(vertical = 8.dp, horizontal = 12.dp),
                    )
                }
            }

            // Main Speedometer + Speed Limit Sign Card
            Card(
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(20.dp),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (state.isOverspeeding) AlertRed else Color(0xFF232B38),
                ),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 22.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(horizontalAlignment = Alignment.Start) {
                        Text(
                            text = "CURRENT SPEED",
                            style = MaterialTheme.typography.labelMedium,
                            color = TextMuted,
                            letterSpacing = 1.2.sp,
                        )
                        Row(verticalAlignment = Alignment.Bottom) {
                            Text(
                                text = state.currentSpeedKmh.toString(),
                                fontSize = 72.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = speedColor,
                                lineHeight = 74.sp,
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "km/h",
                                style = MaterialTheme.typography.titleMedium,
                                color = TextMuted,
                                modifier = Modifier.padding(bottom = 12.dp),
                            )
                        }
                    }

                    SpeedLimitSign(limitKmh = state.speedLimitKmh)
                }
            }

            // Road Info Card
            Card(
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = state.roadName,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        if (!state.roadRef.isNullOrBlank()) {
                            Spacer(modifier = Modifier.width(8.dp))
                            Surface(
                                color = Color(0xFF1E293B),
                                shape = RoundedCornerShape(6.dp),
                            ) {
                                Text(
                                    text = state.roadRef,
                                    color = AccentGreen,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }
                    }

                    Text(
                        text = "Class: ${state.roadCategory.displayName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color(0xFFCBD5E1),
                    )
                    Text(
                        text = state.statusMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = TextMuted,
                    )
                    if (!state.lastLookupError.isNullOrBlank()) {
                        Text(
                            text = state.lastLookupError,
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFF59E0B),
                        )
                    }
                }
            }

            // Vehicle Class Selector
            Card(
                colors = CardDefaults.cardColors(containerColor = CardBg),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "VEHICLE CLASS",
                        style = MaterialTheme.typography.labelSmall,
                        color = TextMuted,
                        letterSpacing = 1.sp,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        VehicleClass.entries.forEach { vc ->
                            FilterChip(
                                selected = state.vehicleClass == vc,
                                onClick = { onVehicleClassChange(vc) },
                                label = { Text(vc.shortLabel) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AccentBlue,
                                    selectedLabelColor = Color.White,
                                    containerColor = Color(0xFF1E2532),
                                    labelColor = Color(0xFFCBD5E1),
                                ),
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "STATE RULES & TOLERANCE BUFFER",
                        style = MaterialTheme.typography.labelSmall,
                        color = TextMuted,
                        letterSpacing = 1.sp,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        RegionPreference.entries.forEach { region ->
                            FilterChip(
                                selected = state.regionPreference == region,
                                onClick = { onRegionPreferenceChange(region) },
                                label = { Text(region.label) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AccentBlue,
                                    selectedLabelColor = Color.White,
                                    containerColor = Color(0xFF1E2532),
                                    labelColor = Color(0xFFCBD5E1),
                                ),
                            )
                        }
                        FilterChip(
                            selected = state.useToleranceBuffer,
                            onClick = { onAlertBufferChange(!state.useToleranceBuffer) },
                            label = {
                                Text(
                                    if (state.useToleranceBuffer) {
                                        val pct = if (state.activeState == com.speedhud.app.data.model.StateCode.KL) "5%" else "0%"
                                        "Tolerance ($pct) ON"
                                    } else {
                                        "Tolerance OFF"
                                    },
                                )
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = Color(0xFF0F766E),
                                selectedLabelColor = Color.White,
                                containerColor = Color(0xFF1E2532),
                                labelColor = Color(0xFFCBD5E1),
                            ),
                        )
                    }
                }
            }

            // Start / Stop Button
            if (state.isTracking) {
                Button(
                    onClick = onStopClick,
                    colors = ButtonDefaults.buttonColors(containerColor = AlertRed),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp),
                ) {
                    Text(
                        text = "Stop Driving HUD",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                    )
                }
            } else {
                Button(
                    onClick = onStartClick,
                    colors = ButtonDefaults.buttonColors(containerColor = AccentBlue),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp),
                ) {
                    Text(
                        text = if (hasLocationPermission) "Start Driving HUD" else "Grant Location & Start HUD",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                    )
                }
            }
        }
    }
}

@Composable
private fun SpeedLimitSign(limitKmh: Int?) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(116.dp)
            .clip(CircleShape)
            .background(Color.White)
            .border(width = 10.dp, color = SignRed, shape = CircleShape),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = limitKmh?.toString() ?: "--",
                fontSize = 36.sp,
                fontWeight = FontWeight.Black,
                color = Color(0xFF111827),
                lineHeight = 38.sp,
            )
            Text(
                text = "LIMIT",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF4B5563),
                letterSpacing = 0.8.sp,
            )
        }
    }
}

@Composable
private fun CompactToggleChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, if (selected) AccentBlue else Color(0xFF334155)),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (selected) Color(0xFF1E3A8A) else Color.Transparent,
            contentColor = Color.White,
        ),
        modifier = Modifier.height(34.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
