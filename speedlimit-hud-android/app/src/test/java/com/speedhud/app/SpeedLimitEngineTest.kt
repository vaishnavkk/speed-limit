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
    fun keralaDividedFourPlusLaneNhCarIs100() {
        val road = RoadInfo(
            roadName = "NH 66",
            roadRef = "NH 66",
            roadType = RoadType.NH,
            totalLanes = 4,
            isDivided = true,
            isUrban = false,
        )
        val result = engine.resolve(road, StateCode.KERALA, VehicleClass.LMV_CAR)
        assertEquals(100, result.limitKmh)
        assertEquals(RoadCategory.NH_4_PLUS_LANE, result.roadCategory)
        assertTrue(result.isConfirmedGeometry)
    }

    @Test
    fun keralaUndividedNhCarIs90() {
        val road = RoadInfo(
            roadName = "NH 183",
            roadRef = "NH 183",
            roadType = RoadType.NH,
            totalLanes = 2,
            isDivided = false,
            isUrban = false,
        )
        val result = engine.resolve(road, StateCode.KERALA, VehicleClass.LMV_CAR)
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
            isUrban = false,
        )
        val result = engine.resolve(road, StateCode.KERALA, VehicleClass.LMV_CAR)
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
            isUrban = false,
        )
        val result = engine.resolve(mcRoad, StateCode.KERALA, VehicleClass.LMV_CAR)
        assertEquals(80, result.limitKmh)
        assertEquals(RoadCategory.SH_OTHER, result.roadCategory)
    }

    @Test
    fun keralaDividedFourLaneShCarIs90() {
        val dividedSh = RoadInfo(
            roadName = "SH 1 (Four-Lane Divided Stretch)",
            roadRef = "SH 1",
            roadType = RoadType.SH,
            totalLanes = 4,
            isDivided = true,
            isUrban = false,
        )
        val result = engine.resolve(dividedSh, StateCode.KERALA, VehicleClass.LMV_CAR)
        assertEquals(90, result.limitKmh)
        assertEquals(RoadCategory.SH_4_LANE, result.roadCategory)
    }

    @Test
    fun keralaTwoWheelerCappedAt60OnHighwaysAnd50InUrban() {
        val nh = RoadInfo(roadType = RoadType.NH, totalLanes = 6, isDivided = true, postedMaxSpeedKmh = 100)
        val nhRes = engine.resolve(nh, StateCode.KERALA, VehicleClass.TWO_WHEELER)
        assertEquals(60, nhRes.limitKmh)
        assertFalse(nhRes.isPostedOverride)

        val urban = RoadInfo(roadType = RoadType.OTHER, isUrban = true)
        val urbanRes = engine.resolve(urban, StateCode.KERALA, VehicleClass.TWO_WHEELER)
        assertEquals(50, urbanRes.limitKmh)
        assertEquals(RoadCategory.URBAN, urbanRes.roadCategory)
    }

    @Test
    fun keralaMdrOtherAndUrbanCarLimits() {
        assertEquals(80, engine.resolve(RoadInfo(roadType = RoadType.MDR), StateCode.KERALA, VehicleClass.LMV_CAR).limitKmh)
        assertEquals(70, engine.resolve(RoadInfo(roadType = RoadType.OTHER), StateCode.KERALA, VehicleClass.LMV_CAR).limitKmh)
        assertEquals(50, engine.resolve(RoadInfo(roadType = RoadType.OTHER, isUrban = true), StateCode.KERALA, VehicleClass.LMV_CAR).limitKmh)
    }

    @Test
    fun tamilNaduCarAndTwoWheelerLimits() {
        val nh4Lane = RoadInfo(roadType = RoadType.NH, totalLanes = 4, isDivided = true)
        val nh2Lane = RoadInfo(roadType = RoadType.NH, totalLanes = 2, isDivided = false)
        val urbanRoad = RoadInfo(roadType = RoadType.OTHER, isUrban = true)

        assertEquals(100, engine.resolve(nh4Lane, StateCode.TAMIL_NADU, VehicleClass.LMV_CAR).limitKmh)
        assertEquals(80, engine.resolve(nh2Lane, StateCode.TAMIL_NADU, VehicleClass.LMV_CAR).limitKmh)
        assertEquals(60, engine.resolve(urbanRoad, StateCode.TAMIL_NADU, VehicleClass.LMV_CAR).limitKmh)
        assertEquals(50, engine.resolve(urbanRoad, StateCode.TAMIL_NADU, VehicleClass.TWO_WHEELER).limitKmh)
    }

    @Test
    fun lowerPostedMaxSpeedOverridesStatutoryLimit() {
        val schoolZone = RoadInfo(
            roadName = "School Zone",
            roadRef = "SH 1",
            roadType = RoadType.SH,
            totalLanes = 2,
            isDivided = false,
            postedMaxSpeedKmh = 30,
        )
        val result = engine.resolve(schoolZone, StateCode.KERALA, VehicleClass.LMV_CAR)
        assertEquals(30, result.limitKmh)
        assertTrue(result.isPostedOverride)
    }

    @Test
    fun unknownRoadReturnsNullLimitAndNeverOverspeeds() {
        val result = engine.resolve(null, StateCode.KERALA, VehicleClass.LMV_CAR)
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
        // Kochi & Palakkad -> Kerala
        assertEquals(StateCode.KERALA, engine.detectState(9.9312, 76.2673))
        assertEquals(StateCode.KERALA, engine.detectState(10.7867, 76.6548))
        // Coimbatore, Chennai, Madurai -> Tamil Nadu
        assertEquals(StateCode.TAMIL_NADU, engine.detectState(11.0168, 76.9558))
        assertEquals(StateCode.TAMIL_NADU, engine.detectState(13.0827, 80.2707))
        assertEquals(StateCode.TAMIL_NADU, engine.detectState(9.9252, 78.1198))
        // Manual override
        assertEquals(
            StateCode.TAMIL_NADU,
            engine.detectState(9.9312, 76.2673, preference = RegionPreference.TAMIL_NADU),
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
        assertEquals(80, engine.resolve(mcInfo, StateCode.KERALA, VehicleClass.LMV_CAR).limitKmh)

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
        assertEquals(100, engine.resolve(nhInfo, StateCode.KERALA, VehicleClass.LMV_CAR).limitKmh)
    }
}
