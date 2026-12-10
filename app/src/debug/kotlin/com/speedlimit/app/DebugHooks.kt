package com.speedlimit.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

object DebugHooks {
    private val _assumeOutsideUrban = MutableStateFlow(false)
    val assumeOutsideUrban: StateFlow<Boolean> = _assumeOutsideUrban.asStateFlow()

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
    fun DebugControls(modifier: Modifier = Modifier) {
        val enabled by assumeOutsideUrban.collectAsState()
        Row(
            modifier = modifier.padding(horizontal = 16.dp, vertical = 8.dp),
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
