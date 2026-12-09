package com.speedhud.app

import com.speedhud.app.data.OverpassRoadLookupRepository
import com.speedhud.app.data.RulesRepository
import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.RoadCategory
import com.speedhud.app.data.model.RoadInfo
import com.speedhud.app.data.model.RoadType
import com.speedhud.app.data.model.StateCode
import com.speedhud.app.data.model.VehicleClass
import com.speedhud.app.domain.SpeedLimitEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File

class SpeedLimitEngineTest {

    private lateinit var engine: SpeedLimitEngine

    @Before
    fun setUp() {
        val candidatePaths = listOf(
            File("src/main/assets/rules.json"),
            File("app/src/main/assets/rules.json"),
        )
        val rulesFile = candidatePaths.firstOrNull { it.exists() }
            ?: error("Could not locate rules.json from ${File(".").absolutePath}")
        val config = RulesRepository.parseRulesJson(rulesFile.readText())
        engine = SpeedLimitEngine(config)
    }

    @Test
    fun keralaDividedSixAndFourLaneNhCarIs100() {
        val sixLane = RoadInfo(
            roadName = "NH 66",
            roadRef = "NH 66",
            roadType = RoadType.NH,
            totalLanes = 6,
            isDivided = true,
        )
        val sixRes = engine.resolve(sixLane, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(100, sixRes.limitKmh)
        assertEquals(RoadCategory.NH_SIX_LANE_DIVIDED, sixRes.roadCategory)

        val fourLane = sixLane.copy(totalLanes = 4)
        val fourRes = engine.resolve(fourLane, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(100, fourRes.limitKmh)
        assertEquals(RoadCategory.NH_FOUR_LANE_DIVIDED, fourRes.roadCategory)
        assertTrue(fourRes.isConfirmedGeometry)
    }

    @Test
    fun keralaUndividedNhCarIs90() {
        val road = RoadInfo(
            roadName = "NH 183",
            roadRef = "NH 183",
            roadType = RoadType.NH,
            totalLanes = 2,
            isDivided = false,
        )
        val result = engine.resolve(road, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(90, result.limitKmh)
        assertEquals(RoadCategory.NH_OTHER, result.roadCategory)
    }

    @Test
    fun keralaUndividedFourLaneNhNeverGets100() {
        val road = RoadInfo(
            roadName = "NH Bypass",
            roadRef = "NH 85",
            roadType = RoadType.NH,
            totalLanes = 4,
            isDivided = false,
        )
        val result = engine.resolve(road, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(90, result.limitKmh)
        assertEquals(RoadCategory.NH_OTHER, result.roadCategory)
    }

    @Test
    fun keralaMcRoadSh1UndividedMustResolveTo80Not90() {
        val mcRoad = RoadInfo(
            roadName = "MC Road",
            roadRef = "SH 1",
            roadType = RoadType.SH,
            totalLanes = 2,
            isDivided = false,
        )
        val result = engine.resolve(mcRoad, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(80, result.limitKmh)
        assertEquals(RoadCategory.SH_OTHER_OR_MDR, result.roadCategory)
    }

    @Test
    fun keralaDividedFourLaneShCarIs90() {
        val dividedSh = RoadInfo(
            roadName = "SH 1 (Four-Lane Divided Stretch)",
            roadRef = "SH 1",
            roadType = RoadType.SH,
            totalLanes = 4,
            isDivided = true,
        )
        val result = engine.resolve(dividedSh, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(90, result.limitKmh)
        assertEquals(RoadCategory.SH_FOUR_LANE_DIVIDED, result.roadCategory)
    }

    @Test
    fun keralaAllVehicleClassesMatchOfficialTable() {
        val nh6 = RoadInfo(roadType = RoadType.NH, totalLanes = 6, isDivided = true)
        val nh2 = RoadInfo(roadType = RoadType.NH, totalLanes = 2, isDivided = false)
        val sh4 = RoadInfo(roadType = RoadType.SH, totalLanes = 4, isDivided = true)
        val sh2 = RoadInfo(roadType = RoadType.SH, totalLanes = 2, isDivided = false)
        val other = RoadInfo(roadType = RoadType.OTHER)
        val city = RoadInfo(roadType = RoadType.OTHER, isUrban = true)

        assertEquals(90, engine.resolve(nh6, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(85, engine.resolve(nh2, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(80, engine.resolve(sh4, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(70, engine.resolve(sh2, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(60, engine.resolve(other, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(50, engine.resolve(city, StateCode.KL, VehicleClass.M2_M3_BUS).limitKmh)

        assertEquals(80, engine.resolve(nh6, StateCode.KL, VehicleClass.N_GOODS).limitKmh)
        assertEquals(70, engine.resolve(nh2, StateCode.KL, VehicleClass.N_GOODS).limitKmh)
        assertEquals(65, engine.resolve(sh2, StateCode.KL, VehicleClass.N_GOODS).limitKmh)
        assertEquals(60, engine.resolve(other, StateCode.KL, VehicleClass.N_GOODS).limitKmh)
        assertEquals(50, engine.resolve(city, StateCode.KL, VehicleClass.N_GOODS).limitKmh)

        assertEquals(60, engine.resolve(nh6, StateCode.KL, VehicleClass.TWO_WHEELER).limitKmh)
        assertEquals(50, engine.resolve(city, StateCode.KL, VehicleClass.TWO_WHEELER).limitKmh)

        assertEquals(50, engine.resolve(nh6, StateCode.KL, VehicleClass.THREE_WHEELER).limitKmh)
        assertEquals(50, engine.resolve(city, StateCode.KL, VehicleClass.THREE_WHEELER).limitKmh)
    }

    @Test
    fun schoolAndHospitalZonesAre25Kmh() {
        val schoolRoad = RoadInfo(roadType = RoadType.SH, totalLanes = 2, isSchoolZone = true)
        val hospitalRoad = RoadInfo(roadType = RoadType.NH, totalLanes = 4, isDivided = true, isHospitalZone = true)

        val schoolRes = engine.resolve(schoolRoad, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(25, schoolRes.limitKmh)
        assertEquals(RoadCategory.SCHOOL_ZONE, schoolRes.roadCategory)

        val hospitalRes = engine.resolve(hospitalRoad, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(25, hospitalRes.limitKmh)
        assertEquals(RoadCategory.HOSPITAL_ZONE, hospitalRes.roadCategory)
    }

    @Test
    fun tamilNaduRulesMatchMorthAndStateLimits() {
        val nh4 = RoadInfo(roadType = RoadType.NH, totalLanes = 4, isDivided = true)
        val nh2 = RoadInfo(roadType = RoadType.NH, totalLanes = 2, isDivided = false)
        val sh4 = RoadInfo(roadType = RoadType.SH, totalLanes = 4, isDivided = true)
        val sh2 = RoadInfo(roadType = RoadType.SH, totalLanes = 2, isDivided = false)
        val city = RoadInfo(roadType = RoadType.OTHER, isUrban = true)

        assertEquals(100, engine.resolve(nh4, StateCode.TN, VehicleClass.M1_CAR).limitKmh)
        assertEquals(70, engine.resolve(nh2, StateCode.TN, VehicleClass.M1_CAR).limitKmh)
        assertEquals(100, engine.resolve(sh4, StateCode.TN, VehicleClass.M1_CAR).limitKmh)
        assertEquals(70, engine.resolve(sh2, StateCode.TN, VehicleClass.M1_CAR).limitKmh)
        assertEquals(70, engine.resolve(city, StateCode.TN, VehicleClass.M1_CAR).limitKmh)

        assertEquals(80, engine.resolve(nh4, StateCode.TN, VehicleClass.TWO_WHEELER).limitKmh)
        assertEquals(60, engine.resolve(nh2, StateCode.TN, VehicleClass.TWO_WHEELER).limitKmh)

        assertEquals(90, engine.resolve(nh4, StateCode.TN, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(60, engine.resolve(city, StateCode.TN, VehicleClass.M2_M3_BUS).limitKmh)

        assertEquals(80, engine.resolve(nh4, StateCode.TN, VehicleClass.N_GOODS).limitKmh)
        assertEquals(60, engine.resolve(city, StateCode.TN, VehicleClass.N_GOODS).limitKmh)

        assertEquals(50, engine.resolve(nh4, StateCode.TN, VehicleClass.THREE_WHEELER).limitKmh)
    }

    @Test
    fun chennaiAndTirunelveliCityOverridesApplyCorrectly() {
        val arterial = RoadInfo(roadType = RoadType.OTHER, isUrban = true, cityName = "Chennai")
        assertEquals(60, engine.resolve(arterial, StateCode.TN, VehicleClass.M1_CAR).limitKmh)
        assertEquals(50, engine.resolve(arterial, StateCode.TN, VehicleClass.M2_M3_BUS).limitKmh)
        assertEquals(50, engine.resolve(arterial, StateCode.TN, VehicleClass.N_GOODS).limitKmh)
        assertEquals(50, engine.resolve(arterial, StateCode.TN, VehicleClass.TWO_WHEELER).limitKmh)
        assertEquals(40, engine.resolve(arterial, StateCode.TN, VehicleClass.THREE_WHEELER).limitKmh)

        val chennaiResidential = arterial.copy(isResidential = true)
        assertEquals(30, engine.resolve(chennaiResidential, StateCode.TN, VehicleClass.M1_CAR).limitKmh)

        val tirunelveliRoad = RoadInfo(roadType = RoadType.OTHER, isUrban = true, cityName = "Tirunelveli")
        VehicleClass.entries.forEach { vc ->
            assertEquals(30, engine.resolve(tirunelveliRoad, StateCode.TN, vc).limitKmh)
        }
        assertEquals("Chennai", engine.detectCityOverride(13.0827, 80.2707))
        assertEquals("Tirunelveli", engine.detectCityOverride(8.7139, 77.7567))
    }

    @Test
    fun lowerPostedMaxSpeedOverridesStatutoryLimit() {
        val narrowBridge = RoadInfo(
            roadName = "Narrow Bridge",
            roadRef = "SH 1",
            roadType = RoadType.SH,
            totalLanes = 2,
            isDivided = false,
            postedMaxSpeedKmh = 30,
        )
        val result = engine.resolve(narrowBridge, StateCode.KL, VehicleClass.M1_CAR)
        assertEquals(30, result.limitKmh)
        assertTrue(result.isPostedOverride)
    }

    @Test
    fun unknownRoadReturnsNullLimitAndNeverOverspeeds() {
        val result = engine.resolve(null, StateCode.KL, VehicleClass.M1_CAR)
        assertNull(result.limitKmh)
        assertEquals(RoadCategory.UNKNOWN, result.roadCategory)
        assertFalse(engine.isOverspeeding(currentSpeedKmh = 95, limitKmh = result.limitKmh, bufferKmh = 5))
    }

    @Test
    fun overspeedingRespectsBuffer() {
        assertFalse(engine.isOverspeeding(currentSpeedKmh = 85, limitKmh = 80, bufferKmh = 5))
        assertTrue(engine.isOverspeeding(currentSpeedKmh = 86, limitKmh = 80, bufferKmh = 5))
        assertTrue(engine.isOverspeeding(currentSpeedKmh = 81, limitKmh = 80, bufferKmh = 0))
    }

    @Test
    fun stateDetectionSeparatesKeralaAndTamilNaduAndRespectsManualOverride() {
        assertEquals(StateCode.KL, engine.detectState(9.9312, 76.2673))
        assertEquals(StateCode.KL, engine.detectState(10.7867, 76.6548))
        assertEquals(StateCode.TN, engine.detectState(11.0168, 76.9558))
        assertEquals(StateCode.TN, engine.detectState(13.0827, 80.2707))
        assertEquals(StateCode.TN, engine.detectState(9.9252, 78.1198))
        assertEquals(
            StateCode.TN,
            engine.detectState(9.9312, 76.2673, preference = RegionPreference.TN),
        )
    }

    @Test
    fun overpassParserClassifiesMcRoadUndividedAndNhOneWayDividedCorrectly() {
        val mcRoadTags = mapOf(
            "highway" to "primary",
            "ref" to "SH 1",
            "name" to "MC Road",
            "lanes" to "2",
        )
        val mcInfo = OverpassRoadLookupRepository.classifyOsmTags(mcRoadTags)
        assertEquals(RoadType.SH, mcInfo.roadType)
        assertEquals(2, mcInfo.totalLanes)
        assertFalse(mcInfo.isDivided)
        assertEquals(80, engine.resolve(mcInfo, StateCode.KL, VehicleClass.M1_CAR).limitKmh)

        val nhOnewayJson = """
            {
              "elements": [
                {
                  "type": "way",
                  "id": 123,
                  "tags": {
                    "highway": "trunk",
                    "ref": "NH 66",
                    "lanes": "2",
                    "oneway": "yes"
                  },
                  "geometry": [
                    {"lat": 10.0000, "lon": 76.3000},
                    {"lat": 10.0010, "lon": 76.3000}
                  ]
                }
              ]
            }
        """.trimIndent()
        val nhInfo = OverpassRoadLookupRepository.parseOverpassResponse(nhOnewayJson, 10.0005, 76.30005)
        assertEquals(RoadType.NH, nhInfo?.roadType)
        assertEquals(4, nhInfo?.totalLanes)
        assertTrue(nhInfo?.isDivided == true)
        assertEquals(100, engine.resolve(nhInfo, StateCode.KL, VehicleClass.M1_CAR).limitKmh)
    }
}
