package com.speedlimit.core

import com.speedlimit.core.Resolution.Known
import com.speedlimit.core.Resolution.Unknown
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class MatcherTest {
    private val rules = RuleSet.parse(File("../data/rules/kerala_lmv.json").readText())
    private val resolver = LimitResolver(rules)

    private val nhDividedNorth = Segment(
        id = 1L,
        ref = "NH 66",
        type = RoadType.NH,
        totalLanes = 4,
        divided = true,
        inUrban = false,
        posted = 100,
        coords = listOf(listOf(10.0, 76.3), listOf(10.005, 76.3)),
    )

    private val shTwoWayEast = Segment(
        id = 2L,
        ref = "SH 1",
        type = RoadType.SH,
        totalLanes = 2,
        divided = false,
        inUrban = false,
        coords = listOf(listOf(10.005, 76.3), listOf(10.005, 76.305)),
    )

    private fun matcherFor(vararg segments: Segment): Matcher =
        Matcher(SegmentIndex(segments.toList()), resolver)

    @Test
    fun alignedFixGivesKnown() {
        val m = matcherFor(nhDividedNorth)
        var res: Resolution = Unknown("init")
        repeat(3) { i ->
            res = m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 5.0, ageMs = 100L, nowMs = i * 1000L)
        }
        assertEquals(Known(100, RoadClass.NH_4_PLUS_LANE), res)
    }

    @Test
    fun fiftyMetresAwayGivesUnknown() {
        val m = matcherFor(nhDividedNorth)
        // ~0.00045 deg lon at lat 10 deg is ~49.3 m; use 0.0005 deg (~54.8 m)
        var res: Resolution = Unknown("init")
        repeat(3) { i ->
            res = m.match(10.002, 76.3005, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
        }
        assertIs<Unknown>(res)
    }

    @Test
    fun onewayOppositeHeadingGivesUnknown() {
        val m = matcherFor(nhDividedNorth)
        // Establish Known first, then move 3 fixes in opposite direction (180 deg)
        repeat(3) { i ->
            m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
        }
        var res: Resolution = Unknown("init")
        repeat(3) { i ->
            res = m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 180.0, ageMs = 100L, nowMs = (i + 3) * 1000L)
        }
        assertIs<Unknown>(res)
    }

    @Test
    fun twoWayReverseHeadingGivesKnown() {
        val m = matcherFor(shTwoWayEast)
        var res: Resolution = Unknown("init")
        // Segment goes East (90 deg); drive West (270 deg)
        repeat(3) { i ->
            res = m.match(10.005, 76.302, accuracyM = 5.0, speedMps = 15.0, bearingDeg = 270.0, ageMs = 100L, nowMs = i * 1000L)
        }
        assertEquals(Known(80, RoadClass.SH_OTHER), res)
    }

    @Test
    fun overlappingCandidatesWithDifferentLimitsGivesUnknown() {
        // Two parallel north-bound roads 10 m apart: NH 4-lane (100) and SH 2-lane (80)
        val parallelSh = Segment(
            id = 99L,
            ref = "SH 99",
            type = RoadType.SH,
            totalLanes = 2,
            divided = false,
            inUrban = false,
            coords = listOf(listOf(10.0, 76.30009), listOf(10.005, 76.30009)),
        )
        val m = matcherFor(nhDividedNorth, parallelSh)
        repeat(3) { i ->
            val res = m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 15.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
            assertIs<Unknown>(res)
        }
        val details = m.matchDetailed(10.002, 76.3, accuracyM = 5.0, speedMps = 15.0, bearingDeg = 0.0, ageMs = 100L, nowMs = 3000L)
        assertEquals(Unknown("ambiguous"), details.raw)
    }

    @Test
    fun accuracyFortyMetresGivesUnknown() {
        val m = matcherFor(nhDividedNorth)
        repeat(3) { i ->
            val res = m.match(10.002, 76.3, accuracyM = 40.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
            assertIs<Unknown>(res)
        }
    }

    @Test
    fun stableOutputRequiresThreeConsecutiveFixes() {
        val s = StableOutput()
        val k100 = Known(100, RoadClass.NH_4_PLUS_LANE)
        val k80 = Known(80, RoadClass.SH_OTHER)
        val unk = Unknown("no road")

        assertIs<Unknown>(s.update(k100))
        assertIs<Unknown>(s.update(k100))
        assertEquals(k100, s.update(k100))

        // Transition Known -> Known requires 3 fixes
        assertEquals(k100, s.update(k80))
        assertEquals(k100, s.update(k80))
        assertEquals(k80, s.update(k80))

        // Interrupted sequence resets counter
        assertEquals(k80, s.update(k100))
        assertEquals(k80, s.update(k100))
        assertEquals(k80, s.update(unk))
        assertEquals(k80, s.update(unk))
        assertEquals(unk, s.update(unk))
    }

    @Test
    fun staleFixGoesToUnknownImmediately() {
        val m = matcherFor(nhDividedNorth)
        repeat(3) { i ->
            m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
        }
        val stale = m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 6000L, nowMs = 3000L)
        assertIs<Unknown>(stale)
    }

    @Test
    fun slowSpeedHoldsThenExpires() {
        val m = matcherFor(nhDividedNorth)
        val nh100 = Known(100, RoadClass.NH_4_PLUS_LANE)
        repeat(3) { i ->
            m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 20.0, bearingDeg = 0.0, ageMs = 100L, nowMs = i * 1000L)
        }
        // Last active fix was at nowMs = 2000L. Speed 0.5 m/s (< 5 km/h = 1.389 m/s) holds up to +30_000 ms
        assertEquals(nh100, m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 0.5, bearingDeg = 200.0, ageMs = 100L, nowMs = 12_000L))
        assertEquals(nh100, m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 0.5, bearingDeg = 200.0, ageMs = 100L, nowMs = 32_000L))
        // After 30s elapsed (32_001 - 2_000 = 30_001 > 30_000), expires to Unknown
        assertIs<Unknown>(m.match(10.002, 76.3, accuracyM = 5.0, speedMps = 0.5, bearingDeg = 200.0, ageMs = 100L, nowMs = 32_001L))
    }

    @Test
    fun syntheticRouteAcrossThreeSegmentsYieldsExpectedSequence() {
        val nhTwoWayNorth = Segment(
            id = 3L,
            ref = "NH 544",
            type = RoadType.NH,
            totalLanes = 2,
            divided = false,
            inUrban = false,
            coords = listOf(listOf(10.005, 76.305), listOf(10.010, 76.305)),
        )
        val m = matcherFor(nhDividedNorth, shTwoWayEast, nhTwoWayNorth)
        val fixes = listOf(
            // 3 fixes on segment 1 (NH 4-lane -> 100)
            Triple(10.001, 76.3, 0.0),
            Triple(10.002, 76.3, 0.0),
            Triple(10.003, 76.3, 0.0),
            // 3 fixes on segment 2 (SH 2-lane -> 80)
            Triple(10.005, 76.301, 90.0),
            Triple(10.005, 76.302, 90.0),
            Triple(10.005, 76.303, 90.0),
            // 3 fixes on segment 3 (NH 2-lane -> 90)
            Triple(10.006, 76.305, 0.0),
            Triple(10.007, 76.305, 0.0),
            Triple(10.008, 76.305, 0.0),
        )
        val displayed = fixes.mapIndexed { idx, (lat, lon, brg) ->
            when (val r = m.match(lat, lon, accuracyM = 5.0, speedMps = 15.0, bearingDeg = brg, ageMs = 100L, nowMs = idx * 1000L)) {
                is Known -> r.limitKmh.toString()
                is Unknown -> "—"
            }
        }
        assertEquals(listOf("—", "—", "100", "100", "100", "80", "80", "80", "90"), displayed)
    }

    @Test
    fun segmentLoaderFallsBackToFixture() {
        val segments = SegmentLoader.load(
            primary = File("../data/build/nonexistent_segments.jsonl"),
            fallback = File("../data/fixtures/segments_sample.jsonl"),
        )
        assertEquals(3, segments.size)
        assertEquals(RoadType.NH, segments[0].type)
        assertEquals(true, segments[0].divided)
        assertEquals(80, segments[0].maxspeed)
        assertEquals(100, segments[0].posted)
        assertEquals(0, segments[0].part)
        assertEquals(RoadType.SH, segments[1].type)
        assertEquals(false, segments[1].divided)
        assertEquals(null, segments[1].maxspeed)
        assertEquals(null, segments[1].posted)
        assertEquals(0, segments[2].part) // omitted part defaults to 0

        val parsedPart = SegmentLoader.parseLine(
            """{"id":10,"ref":"NH 66","type":"NH","total_lanes":4,"divided":true,"maxspeed":70,"posted":80,"in_urban":true,"part":2,"coords":[[10.0,76.3],[10.001,76.3]]}""",
        )
        assertEquals(2, parsedPart.part)
        assertEquals(70, parsedPart.maxspeed)
        assertEquals(80, parsedPart.posted)
    }

    @Test
    fun coverageReportOnFixtureHasExpectedTotalsAndSorting() {
        val segments = SegmentLoader.load(
            primary = File("../data/build/nonexistent_segments.jsonl"),
            fallback = File("../data/fixtures/segments_sample.jsonl"),
        )
        val summary = CoverageReport.compute(segments, rules)
        val expectedTotal = segments.sumOf { CoverageReport.geodesicKm(it.coords) }
        assertEquals(expectedTotal, summary.totalKm, 1e-6)
        assertEquals(2, summary.knownKm.size)
        assertEquals(1, summary.unknownKm.size)
        val formatted = CoverageReport.format(summary)
        assertEquals(true, formatted.contains("100 km/h (NH_4_PLUS_LANE)"))
        assertEquals(true, formatted.contains("80 km/h (SH_OTHER)"))
        assertEquals(true, formatted.contains("urban status unknown"))
    }
}
