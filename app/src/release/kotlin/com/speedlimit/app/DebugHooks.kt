package com.speedlimit.app

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

object DebugHooks {
    fun isAssumeOutsideUrban(): Boolean = false

    @Composable
    fun TestBadge(modifier: Modifier = Modifier) = Unit

    @Composable
    fun DebugInfoLine(hudState: HudState, modifier: Modifier = Modifier) = Unit

    @Composable
    fun DebugControls(modifier: Modifier = Modifier) = Unit
}
