package com.speedhud.app.domain

import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.RoadCategory
import com.speedhud.app.data.model.RoadInfo
import com.speedhud.app.data.model.RoadType
import com.speedhud.app.data.model.SpeedLimitResult
import com.speedhud.app.data.model.SpeedRulesConfig
import com.speedhud.app.data.model.StateCode
import com.speedhud.app.data.model.VehicleClass

class SpeedLimitEngine(
    private val rulesConfig: SpeedRulesConfig,
) {

    fun detectState(
        latitude: Double,
        longitude: Double,
        hintState: StateCode? = null,
        preference: RegionPreference = RegionPreference.AUTO,
    ): StateCode {
        return when (preference) {
            RegionPreference.KERALA -> StateCode.KERALA
            RegionPreference.TAMIL_NADU -> StateCode.TAMIL_NADU
            RegionPreference.AUTO -> hintState ?: inferStateFromCoordinates(latitude, longitude)
        }
    }

    fun resolve(
        road: RoadInfo?,
        state: StateCode,
        vehicleClass: VehicleClass,
    ): SpeedLimitResult {
        if (road == null || road.roadType == RoadType.UNKNOWN) {
            return SpeedLimitResult(
                limitKmh = null,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = RoadCategory.UNKNOWN,
                roadName = road?.roadName ?: "Unknown Road",
                roadRef = road?.roadRef,
                reason = "Road class unavailable",
                isPostedOverride = false,
                isConfirmedGeometry = false,
            )
        }

        val (category, confirmedGeometry) = classifyRoadCategory(road)
        val stateRules = rulesConfig.states[state.name]
        val statutoryLimit = stateRules
            ?.limitsByVehicle
            ?.get(vehicleClass.name)
            ?.get(category.name)

        val posted = road.postedMaxSpeedKmh?.takeIf { it in 10..140 }
        val usePostedOverride = posted != null && statutoryLimit != null && posted < statutoryLimit
        val effectiveLimit = if (usePostedOverride) posted else statutoryLimit

        val reason = when {
            effectiveLimit == null -> "No rule for ${state.displayName} / ${category.displayName}"
            usePostedOverride -> "Local posted limit (${posted} km/h) overrides ${category.displayName}"
            category == RoadCategory.SH_4_LANE -> "${state.displayName}: 4-lane divided SH"
            category == RoadCategory.SH_OTHER -> "${state.displayName}: Undivided / <4-lane SH"
            category == RoadCategory.NH_4_PLUS_LANE -> "${state.displayName}: 4+ lane divided NH"
            category == RoadCategory.NH_OTHER -> "${state.displayName}: Other / undivided NH"
            else -> "${state.displayName}: ${category.displayName}"
        }

        return SpeedLimitResult(
            limitKmh = effectiveLimit,
            state = state,
            vehicleClass = vehicleClass,
            roadCategory = category,
            roadName = road.roadName ?: road.roadRef ?: category.displayName,
            roadRef = road.roadRef,
            reason = reason,
            isPostedOverride = usePostedOverride,
            isConfirmedGeometry = confirmedGeometry,
        )
    }

    fun isOverspeeding(
        currentSpeedKmh: Int,
        limitKmh: Int?,
        bufferKmh: Int,
    ): Boolean {
        if (limitKmh == null) return false
        return currentSpeedKmh > (limitKmh + bufferKmh.coerceAtLeast(0))
    }

    /**
     * Maps OSM road metadata into statutory categories.
     * Note: Kerala G.O.(P) No. 15/2023/Tran strictly requires a 4-lane divided carriageway
     * for 90 km/h on State Highways (SH_4_LANE) and 100 km/h on National Highways (NH_4_PLUS_LANE).
     * SH 1 (MC Road) or any other SH without confirmed >=4 lanes AND divider resolves to SH_OTHER (80 km/h).
     */
    private fun classifyRoadCategory(road: RoadInfo): Pair<RoadCategory, Boolean> {
        if (road.isUrban) {
            return RoadCategory.URBAN to true
        }
        val lanesKnown = road.totalLanes != null
        val isFourPlusDivided = (road.totalLanes ?: 0) >= 4 && road.isDivided

        return when (road.roadType) {
            RoadType.NH -> {
                if (isFourPlusDivided) {
                    RoadCategory.NH_4_PLUS_LANE to true
                } else {
                    RoadCategory.NH_OTHER to lanesKnown
                }
            }
            RoadType.SH -> {
                if (isFourPlusDivided) {
                    RoadCategory.SH_4_LANE to true
                } else {
                    RoadCategory.SH_OTHER to lanesKnown
                }
            }
            RoadType.MDR -> RoadCategory.MDR to true
            RoadType.OTHER -> RoadCategory.OTHER to true
            RoadType.UNKNOWN -> RoadCategory.UNKNOWN to false
        }
    }

    companion object {
        /**
         * Piecewise Western Ghats border heuristic separating Kerala (west) from Tamil Nadu (east).
         */
        fun inferStateFromCoordinates(latitude: Double, longitude: Double): StateCode {
            if (latitude > 12.80 || longitude > 77.45) {
                return StateCode.TAMIL_NADU
            }
            val borderLon = when {
                latitude < 8.45 -> 77.15
                latitude < 9.50 -> 77.28
                latitude < 10.35 -> 77.22
                latitude < 11.05 -> 76.82
                latitude < 11.65 -> 76.48
                else -> 76.35
            }
            return if (longitude > borderLon) StateCode.TAMIL_NADU else StateCode.KERALA
        }
    }
}
