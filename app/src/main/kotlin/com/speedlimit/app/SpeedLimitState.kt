package com.speedlimit.app

import com.speedlimit.core.MatchDetails
import com.speedlimit.core.Resolution
import com.speedlimit.core.RoadClass
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class HudState(
    val loaded: Boolean = false,
    val resolution: Resolution = Resolution.Unknown("loading segments"),
    val classLimitKmh: Int? = null,
    val osmMaxspeed: Int? = null,
    val roadClass: RoadClass? = null,
)

object SpeedLimitState {
    private val _state = MutableStateFlow(HudState())
    val state: StateFlow<HudState> = _state.asStateFlow()

    fun update(loaded: Boolean, resolution: Resolution) {
        _state.update { HudState(loaded = loaded, resolution = resolution) }
    }

    fun update(loaded: Boolean, details: MatchDetails) {
        val rc = details.roadClass ?: (details.displayed as? Resolution.Known)?.roadClass
        _state.update {
            HudState(
                loaded = loaded,
                resolution = details.displayed,
                classLimitKmh = details.classLimitKmh,
                osmMaxspeed = details.matchedSegment?.maxspeed,
                roadClass = rc,
            )
        }
    }

    fun roadClassLabel(roadClass: RoadClass): String = when (roadClass) {
        RoadClass.NH_4_PLUS_LANE -> "NH 4+ · max"
        RoadClass.NH_OTHER -> "NH · max"
        RoadClass.SH_4_LANE -> "SH 4+ · max"
        RoadClass.SH_OTHER -> "SH · max"
        RoadClass.MDR -> "MDR · max"
        RoadClass.OTHER -> "OTHER · max"
        RoadClass.URBAN -> "URBAN · max"
    }
}
