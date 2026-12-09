package com.speedhud.app.domain

import com.speedhud.app.data.model.CityOverrideRules
import com.speedhud.app.data.model.OsmRoadContext
import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.RoadCategory
import com.speedhud.app.data.model.RoadType
import com.speedhud.app.data.model.SpeedLimitResult
import com.speedhud.app.data.model.SpeedRulesConfig
import com.speedhud.app.data.model.StateCode
import com.speedhud.app.data.model.VehicleClass
import java.util.Locale
import kotlin.math.floor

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
            RegionPreference.KL -> StateCode.KL
            RegionPreference.TN -> StateCode.TN
            RegionPreference.AUTO -> hintState ?: inferStateFromCoordinates(latitude, longitude)
        }
    }

    fun detectCityOverride(
        latitude: Double,
        longitude: Double,
        hintCity: String? = null,
    ): String? {
        if (!hintCity.isNullOrBlank()) {
            val matched = rulesConfig.cityOverrides.keys.firstOrNull {
                hintCity.trim().contains(it, ignoreCase = true)
            }
            if (matched != null) return matched
        }
        return when {
            latitude in 12.85..13.25 && longitude in 80.05..80.35 -> "Chennai"
            latitude in 8.65..8.80 && longitude in 77.65..77.80 -> "Tirunelveli"
            else -> null
        }
    }

    fun resolve(
        road: OsmRoadContext?,
        state: StateCode,
        vehicleClass: VehicleClass,
        cityOverrideName: String? = road?.cityName,
        useToleranceBuffer: Boolean = true,
    ): SpeedLimitResult {
        if (road == null) {
            return SpeedLimitResult(
                limitKmh = null,
                alertThresholdKmh = null,
                isSpecialZone = false,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = RoadCategory.UNKNOWN,
                roadName = "Unknown Road",
                roadRef = null,
                reason = "Road context unavailable",
                isPostedOverride = false,
                isConfirmedGeometry = false,
            )
        }

        val roadLabel = road.roadName ?: road.roadRef ?: "Current Road"

        // 1. Special zones: school or hospital -> 25 km/h (alertThresholdKmh = 25, isSpecialZone = true)
        if (road.nearSchool || road.nearHospital) {
            val zoneLimit = if (road.nearSchool) {
                rulesConfig.specialZones.schoolZoneKmh
            } else {
                rulesConfig.specialZones.hospitalZoneKmh
            }
            val category = if (road.nearSchool) RoadCategory.SCHOOL_ZONE else RoadCategory.HOSPITAL_ZONE
            val zoneLabel = if (road.nearSchool) "School zone" else "Hospital zone"
            return SpeedLimitResult(
                limitKmh = zoneLimit,
                alertThresholdKmh = zoneLimit,
                isSpecialZone = true,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = category,
                roadName = roadLabel,
                roadRef = road.roadRef,
                reason = "$zoneLabel ($zoneLimit km/h)",
                isPostedOverride = false,
                isConfirmedGeometry = true,
            )
        }

        val stateRules = rulesConfig.states[state.name]
        val vehicleLimits = stateRules?.limits?.get(vehicleClass.name)
            ?: error("Missing speed limits for ${state.name} / ${vehicleClass.name}")
        val tolerancePercent = stateRules.tolerancePercent

        // 2. cityOverrides match (use residentialKmh if highwayTag == "residential")
        val matchedCity = findCityOverride(cityOverrideName)
        if (matchedCity != null) {
            val (cityKey, override) = matchedCity
            val isRes = road.highwayTag.equals("residential", ignoreCase = true) || road.isResidential
            val cityLimit = if (isRes) override.residentialKmh else override.limitFor(vehicleClass)
            return SpeedLimitResult(
                limitKmh = cityLimit,
                alertThresholdKmh = computeAlertThreshold(cityLimit, useToleranceBuffer, tolerancePercent),
                isSpecialZone = false,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = RoadCategory.CITY_LIMIT,
                roadName = roadLabel,
                roadRef = road.roadRef,
                reason = if (isRes) "$cityKey residential ($cityLimit km/h)" else "$cityKey city order ($cityLimit km/h)",
                isPostedOverride = false,
                isConfirmedGeometry = true,
            )
        }

        // 3. explicitMaxSpeedKmh (if 15..120) -> minOf(explicitMaxSpeedKmh, vehicleLimits.statewideCap)
        val explicitMax = road.postedMaxSpeedKmh?.takeIf { it in 15..120 }
        if (explicitMax != null) {
            val capped = minOf(explicitMax, vehicleLimits.statewideCap)
            return SpeedLimitResult(
                limitKmh = capped,
                alertThresholdKmh = computeAlertThreshold(capped, useToleranceBuffer, tolerancePercent),
                isSpecialZone = false,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = classifyMatrix(road).first,
                roadName = roadLabel,
                roadRef = road.roadRef,
                reason = "Posted maxspeed ($capped km/h)",
                isPostedOverride = true,
                isConfirmedGeometry = true,
            )
        }

        // 4. isMunicipalLimit == true -> vehicleLimits.cityLimit
        if (road.isMunicipalLimit) {
            val cityLimit = vehicleLimits.cityLimit
            return SpeedLimitResult(
                limitKmh = cityLimit,
                alertThresholdKmh = computeAlertThreshold(cityLimit, useToleranceBuffer, tolerancePercent),
                isSpecialZone = false,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = RoadCategory.CITY_LIMIT,
                roadName = roadLabel,
                roadRef = road.roadRef,
                reason = "${state.displayName}: Municipal / City limit",
                isPostedOverride = false,
                isConfirmedGeometry = true,
            )
        }

        // 5. Road classification matrix
        if (road.roadType == RoadType.UNKNOWN && road.highwayTag == null && road.roadRef == null) {
            return SpeedLimitResult(
                limitKmh = null,
                alertThresholdKmh = null,
                isSpecialZone = false,
                state = state,
                vehicleClass = vehicleClass,
                roadCategory = RoadCategory.UNKNOWN,
                roadName = roadLabel,
                roadRef = road.roadRef,
                reason = "Road class unavailable",
                isPostedOverride = false,
                isConfirmedGeometry = false,
            )
        }

        val (category, confirmedGeometry) = classifyMatrix(road)
        val matrixLimit = when (category) {
            RoadCategory.NH_SIX_LANE_DIVIDED -> vehicleLimits.nhSixLaneDivided
            RoadCategory.NH_FOUR_LANE_DIVIDED -> vehicleLimits.nhFourLaneDivided
            RoadCategory.NH_OTHER -> vehicleLimits.nhOther
            RoadCategory.SH_FOUR_LANE_DIVIDED -> vehicleLimits.shFourLaneDivided
            RoadCategory.SH_OTHER_OR_MDR -> vehicleLimits.shOtherOrMdr
            RoadCategory.OTHER_ROAD -> vehicleLimits.otherRoad
            else -> rulesConfig.specialZones.fallbackKmh
        }

        val reason = when (category) {
            RoadCategory.NH_SIX_LANE_DIVIDED -> "${state.displayName}: 6+ lane divided NH"
            RoadCategory.NH_FOUR_LANE_DIVIDED -> "${state.displayName}: 4-lane divided NH"
            RoadCategory.NH_OTHER -> "${state.displayName}: Other / undivided NH"
            RoadCategory.SH_FOUR_LANE_DIVIDED -> "${state.displayName}: 4-lane divided SH"
            RoadCategory.SH_OTHER_OR_MDR -> "${state.displayName}: Undivided SH / MDR"
            else -> "${state.displayName}: ${category.displayName}"
        }

        return SpeedLimitResult(
            limitKmh = matrixLimit,
            alertThresholdKmh = computeAlertThreshold(matrixLimit, useToleranceBuffer, tolerancePercent),
            isSpecialZone = false,
            state = state,
            vehicleClass = vehicleClass,
            roadCategory = category,
            roadName = roadLabel,
            roadRef = road.roadRef,
            reason = reason,
            isPostedOverride = false,
            isConfirmedGeometry = confirmedGeometry,
        )
    }

    fun computeAlertThreshold(
        limitKmh: Int,
        useToleranceBuffer: Boolean,
        tolerancePercent: Int,
    ): Int {
        return if (useToleranceBuffer && tolerancePercent > 0) {
            floor(limitKmh * (1.0 + tolerancePercent / 100.0)).toInt()
        } else {
            limitKmh
        }
    }

    fun isOverspeeding(
        currentSpeedKmh: Int,
        alertThresholdKmh: Int?,
    ): Boolean {
        if (alertThresholdKmh == null) return false
        return currentSpeedKmh > alertThresholdKmh
    }

    private fun findCityOverride(cityName: String?): Pair<String, CityOverrideRules>? {
        if (cityName.isNullOrBlank()) return null
        val key = rulesConfig.cityOverrides.keys.firstOrNull {
            cityName.trim().contains(it, ignoreCase = true)
        } ?: return null
        return rulesConfig.cityOverrides[key]?.let { key to it }
    }

    /**
     * Road classification matrix:
     * - isNH: roadRef starts with NH OR highwayTag in trunk|motorway (unless ref starts with SH)
     * - isSH: roadRef starts with SH OR highwayTag == "primary"
     * - isMDR: highwayTag == "secondary"
     */
    private fun classifyMatrix(road: OsmRoadContext): Pair<RoadCategory, Boolean> {
        val refUpper = road.roadRef?.trim()?.uppercase(Locale.US).orEmpty()
        val highway = road.highwayTag?.lowercase(Locale.US)
        val lanes = road.totalLanes ?: 0
        val lanesKnown = road.totalLanes != null

        val refIsSh = refUpper.startsWith("SH")
        val refIsNh = refUpper.startsWith("NH")

        val isNH = refIsNh || (!refIsSh && (highway == "trunk" || highway == "motorway" || road.roadType == RoadType.NH))
        val isSH = !isNH && (refIsSh || highway == "primary" || road.roadType == RoadType.SH)
        val isMDR = !isNH && !isSH && (highway == "secondary" || road.roadType == RoadType.MDR)

        return when {
            isNH && road.isDivided && lanes >= 6 -> RoadCategory.NH_SIX_LANE_DIVIDED to true
            isNH && road.isDivided && lanes >= 4 -> RoadCategory.NH_FOUR_LANE_DIVIDED to true
            isNH -> RoadCategory.NH_OTHER to lanesKnown
            isSH && road.isDivided && lanes >= 4 -> RoadCategory.SH_FOUR_LANE_DIVIDED to true
            isSH || isMDR -> RoadCategory.SH_OTHER_OR_MDR to (isMDR || lanesKnown)
            else -> RoadCategory.OTHER_ROAD to true
        }
    }

    companion object {
        fun inferStateFromCoordinates(latitude: Double, longitude: Double): StateCode {
            if (latitude > 12.80 || longitude > 77.45) {
                return StateCode.TN
            }
            val borderLon = when {
                latitude < 8.45 -> 77.15
                latitude < 9.50 -> 77.28
                latitude < 10.35 -> 77.22
                latitude < 11.05 -> 76.82
                latitude < 11.65 -> 76.48
                else -> 76.35
            }
            return if (longitude > borderLon) StateCode.TN else StateCode.KL
        }
    }
}
