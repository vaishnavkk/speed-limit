package com.speedhud.app.data.model

import kotlinx.serialization.Serializable

enum class StateCode(val displayName: String) {
    KL("Kerala"),
    TN("Tamil Nadu"),
}

enum class RegionPreference(val label: String) {
    AUTO("Auto (GPS)"),
    KL("Kerala"),
    TN("Tamil Nadu"),
}

enum class VehicleClass(val displayName: String, val shortLabel: String) {
    M1_CAR("Car / LMV (M1)", "Car M1"),
    M2_M3_BUS("Bus / Heavy Passenger (M2/M3)", "Bus"),
    N_GOODS("Goods / Truck (N)", "Goods"),
    TWO_WHEELER("Two-Wheeler", "2-Wheeler"),
    THREE_WHEELER("Three-Wheeler", "3-Wheeler"),
}

enum class RoadType {
    NH,
    SH,
    MDR,
    OTHER,
    UNKNOWN,
}

enum class RoadCategory(val displayName: String) {
    NH_SIX_LANE_DIVIDED("NH (6+ Lane Divided)"),
    NH_FOUR_LANE_DIVIDED("NH (4-Lane Divided)"),
    NH_OTHER("NH (Other / Undivided)"),
    SH_FOUR_LANE_DIVIDED("SH (4-Lane Divided)"),
    SH_OTHER_OR_MDR("SH / MDR (Undivided)"),
    CITY_LIMIT("City / Municipal Limit"),
    OTHER_ROAD("Other Road"),
    SCHOOL_ZONE("School Zone"),
    HOSPITAL_ZONE("Hospital Zone"),
    UNKNOWN("Unknown Road"),
}

@Serializable
data class SpecialZonesConfig(
    val schoolZoneKmh: Int = 25,
    val hospitalZoneKmh: Int = 25,
    val fallbackKmh: Int = 50,
)

@Serializable
data class VehicleSpeedTable(
    val nhSixLaneDivided: Int,
    val nhFourLaneDivided: Int,
    val nhOther: Int,
    val shFourLaneDivided: Int,
    val shOtherOrMdr: Int,
    val cityLimit: Int,
    val otherRoad: Int,
    val statewideCap: Int,
)

@Serializable
data class StateRules(
    val name: String,
    val citation: String,
    val tolerancePercent: Int = 5,
    val limits: Map<String, VehicleSpeedTable>,
)

@Serializable
data class CityOverrideRules(
    val M1_CAR: Int,
    val M2_M3_BUS: Int,
    val N_GOODS: Int,
    val TWO_WHEELER: Int,
    val THREE_WHEELER: Int,
    val residentialKmh: Int = 30,
) {
    fun limitFor(vehicleClass: VehicleClass): Int = when (vehicleClass) {
        VehicleClass.M1_CAR -> M1_CAR
        VehicleClass.M2_M3_BUS -> M2_M3_BUS
        VehicleClass.N_GOODS -> N_GOODS
        VehicleClass.TWO_WHEELER -> TWO_WHEELER
        VehicleClass.THREE_WHEELER -> THREE_WHEELER
    }
}

@Serializable
data class SpeedRulesConfig(
    val specialZones: SpecialZonesConfig,
    val states: Map<String, StateRules>,
    val cityOverrides: Map<String, CityOverrideRules> = emptyMap(),
)

data class OsmRoadContext(
    val roadName: String? = null,
    val roadRef: String? = null,
    val highwayTag: String? = null,
    val roadType: RoadType = RoadType.UNKNOWN,
    val totalLanes: Int? = null,
    val isDivided: Boolean = false,
    val isResidential: Boolean = false,
    val isMunicipalLimit: Boolean = false,
    val nearSchool: Boolean = false,
    val nearHospital: Boolean = false,
    val postedMaxSpeedKmh: Int? = null,
    val stateCode: StateCode? = null,
    val cityName: String? = null,
    val sourceLabel: String = "OSM Overpass",
)

data class SpeedLimitResult(
    val limitKmh: Int?,
    val alertThresholdKmh: Int?,
    val isSpecialZone: Boolean = false,
    val state: StateCode,
    val vehicleClass: VehicleClass,
    val roadCategory: RoadCategory,
    val roadName: String,
    val roadRef: String?,
    val reason: String,
    val isPostedOverride: Boolean = false,
    val isConfirmedGeometry: Boolean = false,
)

data class DrivingHudState(
    val isTracking: Boolean = false,
    val currentSpeedKmh: Int = 0,
    val speedLimitKmh: Int? = null,
    val alertThresholdKmh: Int? = null,
    val isSpecialZone: Boolean = false,
    val isOverspeeding: Boolean = false,
    val roadName: String = "Waiting for GPS...",
    val roadRef: String? = null,
    val roadCategory: RoadCategory = RoadCategory.UNKNOWN,
    val activeState: StateCode = StateCode.KL,
    val regionPreference: RegionPreference = RegionPreference.AUTO,
    val vehicleClass: VehicleClass = VehicleClass.M1_CAR,
    val useToleranceBuffer: Boolean = true,
    val hudMirrorMode: Boolean = false,
    val voiceAlerts: Boolean = true,
    val statusMessage: String = "Ready to start HUD",
    val gpsAccuracyMeters: Float? = null,
    val lastLookupError: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)
