package com.speedhud.app.data.model

import kotlinx.serialization.Serializable

enum class StateCode(val displayName: String) {
    KERALA("Kerala"),
    TAMIL_NADU("Tamil Nadu"),
}

enum class RegionPreference(val label: String) {
    AUTO("Auto (GPS)"),
    KERALA("Kerala"),
    TAMIL_NADU("Tamil Nadu"),
}

enum class VehicleClass(val displayName: String, val shortLabel: String) {
    LMV_CAR("Car / LMV (M1)", "Car M1"),
    TWO_WHEELER("Two-Wheeler", "2-Wheeler"),
    HEAVY_PASSENGER("Bus / M2-M3", "Bus"),
    HEAVY_GOODS("Truck / Goods (N)", "Truck"),
}

enum class RoadType {
    NH,
    SH,
    MDR,
    OTHER,
    UNKNOWN,
}

enum class RoadCategory(val displayName: String) {
    NH_4_PLUS_LANE("NH (4+ Lane Divided)"),
    NH_OTHER("NH (Other / Undivided)"),
    SH_4_LANE("SH (4-Lane Divided)"),
    SH_OTHER("SH (Other / Undivided)"),
    MDR("Major District Road"),
    OTHER("Other / Rural Road"),
    URBAN("Urban / City Limits"),
    UNKNOWN("Unknown Road"),
}

@Serializable
data class StateRules(
    val stateName: String,
    val authorityNote: String,
    val limitsByVehicle: Map<String, Map<String, Int>>,
)

@Serializable
data class SpeedRulesConfig(
    val version: Int,
    val states: Map<String, StateRules>,
)

data class RoadInfo(
    val roadName: String? = null,
    val roadRef: String? = null,
    val roadType: RoadType = RoadType.UNKNOWN,
    val highwayTag: String? = null,
    val totalLanes: Int? = null,
    val isDivided: Boolean = false,
    val isUrban: Boolean = false,
    val postedMaxSpeedKmh: Int? = null,
    val detectedState: StateCode? = null,
    val sourceLabel: String = "OSM Overpass",
)

data class SpeedLimitResult(
    val limitKmh: Int?,
    val state: StateCode,
    val vehicleClass: VehicleClass,
    val roadCategory: RoadCategory,
    val roadName: String,
    val roadRef: String?,
    val reason: String,
    val isPostedOverride: Boolean = false,
    val isConfirmedGeometry: Boolean = false,
)

data class HudState(
    val isTracking: Boolean = false,
    val currentSpeedKmh: Int = 0,
    val speedLimitKmh: Int? = null,
    val isOverspeeding: Boolean = false,
    val roadName: String = "Waiting for GPS...",
    val roadRef: String? = null,
    val roadCategory: RoadCategory = RoadCategory.UNKNOWN,
    val activeState: StateCode = StateCode.KERALA,
    val regionPreference: RegionPreference = RegionPreference.AUTO,
    val vehicleClass: VehicleClass = VehicleClass.LMV_CAR,
    val alertBufferKmh: Int = 5,
    val hudMirrorMode: Boolean = false,
    val audioAlertEnabled: Boolean = true,
    val statusMessage: String = "Ready to start HUD",
    val gpsAccuracyMeters: Float? = null,
    val lastLookupError: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)
