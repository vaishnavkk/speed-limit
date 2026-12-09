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
import com.speedhud.app.data.model.VehicleSpeedTable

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

        val stateRules = rulesConfig.states[state.name]
        val table = stateRules?.limits?.get(vehicleClass.name)
        val (category, confirmedGeometry) = classifyRoadCategory(road)
        val matchedCityEntry = findCityOverride(cityOverrideName)

        val zoneOrTableLimit = when {
            category == RoadCategory.SCHOOL_ZONE -> rulesConfig.specialZones.schoolZoneKmh
            category == RoadCategory.HOSPITAL_ZONE -> rulesConfig.specialZones.hospitalZoneKmh
            matchedCityEntry != null -> {
                val override = matchedCityEntry.second
                if (road.isResidential) override.residentialKmh else override.limitFor(vehicleClass)
            }
            else -> table?.let { lookupCategoryLimit(it, category) }
                ?: rulesConfig.specialZones.fallbackKmh
        }

        val cappedLimit = if (table != null) {
            minOf(zoneOrTableLimit, table.statewideCap)
        } else {
            zoneOrTableLimit
        }

        val posted = road.postedMaxSpeedKmh?.takeIf { it in 10..140 }
        val usePostedOverride = posted != null && posted < cappedLimit
        val effectiveLimit = if (usePostedOverride) posted else cappedLimit

        val reason = when {
            usePostedOverride -> "Local posted limit ($posted km/h) overrides ${category.displayName}"
            category == RoadCategory.SCHOOL_ZONE -> "School zone limit (${effectiveLimit} km/h)"
            category == RoadCategory.HOSPITAL_ZONE -> "Hospital zone limit (${effectiveLimit} km/h)"
            matchedCityEntry != null -> if (road.isResidential) {
                "${matchedCityEntry.first} residential zone (${effectiveLimit} km/h)"
            } else {
                "${matchedCityEntry.first} city order (${effectiveLimit} km/h)"
            }
            category == RoadCategory.SH_FOUR_LANE_DIVIDED -> "${state.displayName}: 4-lane divided SH"
            category == RoadCategory.SH_OTHER_OR_MDR -> "${state.displayName}: Undivided SH / MDR"
            category == RoadCategory.NH_SIX_LANE_DIVIDED -> "${state.displayName}: 6+ lane divided NH"
            category == RoadCategory.NH_FOUR_LANE_DIVIDED -> "${state.displayName}: 4-lane divided NH"
            category == RoadCategory.NH_OTHER -> "${state.displayName}: Other / undivided NH"
            else -> "${state.displayName}: ${category.displayName}"
        }

        return SpeedLimitResult(
            limitKmh = effectiveLimit,
            state = state,
            vehicleClass = vehicleClass,
            roadCategory = if (matchedCityEntry != null &&
                category != RoadCategory.SCHOOL_ZONE &&
                category != RoadCategory.HOSPITAL_ZONE
            ) {
                RoadCategory.CITY_LIMIT
            } else {
                category
            },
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

    private fun findCityOverride(cityName: String?): Pair<String, CityOverrideRules>? {
        if (cityName.isNullOrBlank()) return null
        val key = rulesConfig.cityOverrides.keys.firstOrNull {
            cityName.trim().contains(it, ignoreCase = true)
        } ?: return null
        return rulesConfig.cityOverrides[key]?.let { key to it }
    }

    private fun lookupCategoryLimit(table: VehicleSpeedTable, category: RoadCategory): Int = when (category) {
        RoadCategory.NH_SIX_LANE_DIVIDED -> table.nhSixLaneDivided
        RoadCategory.NH_FOUR_LANE_DIVIDED -> table.nhFourLaneDivided
        RoadCategory.NH_OTHER -> table.nhOther
        RoadCategory.SH_FOUR_LANE_DIVIDED -> table.shFourLaneDivided
        RoadCategory.SH_OTHER_OR_MDR -> table.shOtherOrMdr
        RoadCategory.CITY_LIMIT -> table.cityLimit
        RoadCategory.OTHER_ROAD -> table.otherRoad
        RoadCategory.SCHOOL_ZONE -> rulesConfig.specialZones.schoolZoneKmh
        RoadCategory.HOSPITAL_ZONE -> rulesConfig.specialZones.hospitalZoneKmh
        RoadCategory.UNKNOWN -> rulesConfig.specialZones.fallbackKmh
    }

    /**
     * Maps OSM road metadata into statutory categories.
     * Under Kerala G.O.(P) No. 15/2023/Tran, 90 km/h on a State Highway strictly requires
     * a 4-lane divided carriageway; undivided SH 1 (MC Road) resolves to SH_OTHER_OR_MDR (80 km/h).
     */
    private fun classifyRoadCategory(road: OsmRoadContext): Pair<RoadCategory, Boolean> {
        if (road.nearSchool) return RoadCategory.SCHOOL_ZONE to true
        if (road.nearHospital) return RoadCategory.HOSPITAL_ZONE to true
        if (road.isMunicipalLimit || road.isResidential) return RoadCategory.CITY_LIMIT to true

        val lanesKnown = road.totalLanes != null
        val lanes = road.totalLanes ?: 0

        return when (road.roadType) {
            RoadType.NH -> when {
                lanes >= 6 && road.isDivided -> RoadCategory.NH_SIX_LANE_DIVIDED to true
                lanes >= 4 && road.isDivided -> RoadCategory.NH_FOUR_LANE_DIVIDED to true
                else -> RoadCategory.NH_OTHER to lanesKnown
            }
            RoadType.SH -> when {
                lanes >= 4 && road.isDivided -> RoadCategory.SH_FOUR_LANE_DIVIDED to true
                else -> RoadCategory.SH_OTHER_OR_MDR to lanesKnown
            }
            RoadType.MDR -> RoadCategory.SH_OTHER_OR_MDR to true
            RoadType.OTHER -> RoadCategory.OTHER_ROAD to true
            RoadType.UNKNOWN -> RoadCategory.UNKNOWN to false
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
