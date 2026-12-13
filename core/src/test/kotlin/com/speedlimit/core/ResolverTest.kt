package com.speedlimit.core

import com.speedlimit.core.Resolution.Known
import com.speedlimit.core.Resolution.Unknown
import java.io.File
import kotlin.test.*

class ResolverTest {
    private val rules = RuleSet.parse(File("../data/rules/kerala_lmv.json").readText())
    private val r = LimitResolver(rules)

    private fun facts(
        t: RoadType,
        lanes: Int?,
        divided: Boolean?,
        urban: Boolean? = false,
        maxspeed: Int? = null,
    ) = RoadFacts(t, lanes, divided, urban, maxspeed)

    @Test fun everyRoadClassHasALimit() {
        RoadClass.entries.forEach { assertNotNull(rules.limits[it.name], it.name) }
    }

    @Test fun divided4LaneNhWithMaxspeed100Is100() {
        assertEquals(Known(100, RoadClass.NH_4_PLUS_LANE), r.resolve(facts(RoadType.NH, 4, true, maxspeed = 100)))
    }
    @Test fun divided4LaneNhWithMaxspeed80Is80() {
        assertEquals(Known(80, RoadClass.NH_4_PLUS_LANE), r.resolve(facts(RoadType.NH, 4, true, maxspeed = 80)))
    }
    @Test fun divided4LaneNhWithoutMaxspeedIsUnknown() {
        assertEquals(
            Unknown("posted limit may be lower; no sign data"),
            r.resolve(facts(RoadType.NH, 4, true, maxspeed = null)),
        )
    }
    @Test fun twoLaneNhIs90() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false)))
    }
    @Test fun threeLaneTwoWayNhIs90() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 3, false)))
    }
    @Test fun twoLaneShIs80() {
        assertEquals(Known(80, RoadClass.SH_OTHER), r.resolve(facts(RoadType.SH, 2, false)))
    }
    @Test fun urbanOtherRoadIs50() {
        assertEquals(Known(50, RoadClass.URBAN), r.resolve(facts(RoadType.OTHER, 2, false, true)))
    }

    @Test fun nhInsideCityLimitsIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.NH, 4, true, true))) }
    @Test fun urbanUnknownTypeIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.UNKNOWN, 2, false, true))) }
    @Test fun unknownLanesIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.NH, null, true))) }
    @Test fun undivided4LaneIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.NH, 4, false))) }
    @Test fun unknownUrbanIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.SH, 2, false, null))) }
    @Test fun unknownRoadTypeIsUnknown() { assertIs<Unknown>(r.resolve(facts(RoadType.UNKNOWN, 2, false))) }
    @Test fun unverifiedRulesNeverOutputALimit() {
        assertIs<Unknown>(LimitResolver(rules.copy(verified = false)).resolve(facts(RoadType.NH, 4, true, maxspeed = 100)))
    }
    @Test fun unlistedClassWithoutMaxspeedReturnsGazetteLimit() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, maxspeed = null)))
    }
    @Test fun postedLimitBelowGazetteLimitLowersLimit() {
        assertEquals(Known(70, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, maxspeed = 70)))
    }
    @Test fun postedLimitEqualToGazetteLimitReturnsGazetteLimit() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, maxspeed = 90)))
    }
    @Test fun postedLimitAboveGazetteLimitIsUnknownConflict() {
        assertEquals(
            Unknown("posted limit above gazette limit: data conflict"),
            r.resolve(facts(RoadType.NH, 2, false, maxspeed = 100)),
        )
    }
}
