package com.speedlimit.core

import com.speedlimit.core.Resolution.Known
import com.speedlimit.core.Resolution.Unknown
import java.io.File
import kotlin.test.*

class ResolverTest {
    private val rules = RuleSet.parse(File("../data/rules/kerala_lmv.json").readText())
    private val r = LimitResolver(rules, allowUnverified = true)

    @Test fun everyRoadClassHasALimit() =
        RoadClass.entries.forEach { assertNotNull(rules.limits[it.name], it.name) }

    @Test fun divided4LaneNhIs100() =
        assertEquals(Known(100, RoadClass.NH_4_PLUS_LANE), r.resolve(RoadFacts(RoadType.NH, 4, true, false)))

    @Test fun twoLaneNhIs90() =
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(RoadFacts(RoadType.NH, 2, false, false)))

    @Test fun threeLaneTwoWayNhIs90() =
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(RoadFacts(RoadType.NH, 3, false, false)))

    @Test fun twoLaneShIs80() =
        assertEquals(Known(80, RoadClass.SH_OTHER), r.resolve(RoadFacts(RoadType.SH, 2, false, false)))

    @Test fun urbanOtherRoadIs50() =
        assertEquals(Known(50, RoadClass.URBAN), r.resolve(RoadFacts(RoadType.OTHER, 2, false, true)))

    @Test fun nhInsideCityLimitsIsUnknown() =
        assertIs<Unknown>(r.resolve(RoadFacts(RoadType.NH, 4, true, true)))

    @Test fun unknownLanesGivesUnknown() =
        assertIs<Unknown>(r.resolve(RoadFacts(RoadType.NH, null, true, false)))

    @Test fun undivided4LaneGivesUnknown() =
        assertIs<Unknown>(r.resolve(RoadFacts(RoadType.NH, 4, false, false)))

    @Test fun unknownUrbanGivesUnknown() =
        assertIs<Unknown>(r.resolve(RoadFacts(RoadType.SH, 2, false, null)))

    @Test fun unknownRoadTypeGivesUnknown() =
        assertIs<Unknown>(r.resolve(RoadFacts(RoadType.UNKNOWN, 2, false, false)))

    @Test fun unverifiedRulesNeverOutputALimit() =
        assertIs<Unknown>(LimitResolver(rules).resolve(RoadFacts(RoadType.NH, 4, true, false)))
}
