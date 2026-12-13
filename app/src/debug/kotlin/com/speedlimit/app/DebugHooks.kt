package com.speedlimit.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.speedlimit.core.Resolution
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

object DebugHooks {
    private val _assumeOutsideUrban = MutableStateFlow(false)
    val assumeOutsideUrban: StateFlow<Boolean> = _assumeOutsideUrban.asStateFlow()

    private val signOptions = listOf("30", "40", "50", "60", "70", "80", "90", "100", "110", "NO SIGN")

    fun isAssumeOutsideUrban(): Boolean = _assumeOutsideUrban.value

    @Composable
    fun TestBadge(modifier: Modifier = Modifier) {
        val enabled by assumeOutsideUrban.collectAsState()
        if (enabled) {
            Box(
                modifier = modifier
                    .background(Color(0xFFD32F2F), RoundedCornerShape(4.dp))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            ) {
                Text(
                    text = "TEST",
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    }

    @Composable
    fun DebugInfoLine(hudState: HudState, modifier: Modifier = Modifier) {
        val clsStr = hudState.classLimitKmh?.toString() ?: "-"
        val osmStr = hudState.osmMaxspeed?.toString() ?: "-"
        val rcStr = hudState.roadClass?.name ?: "-"
        val reasonStr = (hudState.resolution as? Resolution.Unknown)?.reason ?: ""
        Text(
            text = "cls $clsStr | osm $osmStr | $rcStr | $reasonStr",
            color = Color(0xFF666666),
            fontSize = 12.sp,
            textAlign = TextAlign.Center,
            modifier = modifier,
        )
    }

    @OptIn(ExperimentalLayoutApi::class)
    @Composable
    fun DebugControls(modifier: Modifier = Modifier) {
        val enabled by assumeOutsideUrban.collectAsState()
        var lastSignLogged by remember { mutableStateOf<String?>(null) }

        Column(
            modifier = modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            lastSignLogged?.let { msg ->
                Text(
                    text = msg,
                    color = Color(0xFF888888),
                    fontSize = 12.sp,
                )
            }
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (opt in signOptions) {
                    Button(
                        onClick = {
                            val ok = SpeedLimitService.recordSign(opt)
                            lastSignLogged = if (ok) "Logged SIGN: $opt" else "Waiting for GPS service"
                        },
                        modifier = Modifier.heightIn(min = 48.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF262626),
                            contentColor = Color.White,
                        ),
                    ) {
                        Text(
                            text = opt,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
            Row(
                modifier = Modifier.padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = "Assume outside city limits (testing)",
                    color = Color(0xFF9E9E9E),
                    fontSize = 13.sp,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Switch(
                    checked = enabled,
                    onCheckedChange = { _assumeOutsideUrban.value = it },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = Color.White,
                        checkedTrackColor = Color(0xFFD32F2F),
                    ),
                )
            }
        }
    }
}
