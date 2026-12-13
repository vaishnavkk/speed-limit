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
        posted: Int? = null,
    ) = RoadFacts(t, lanes, divided, urban, maxspeed, posted)

    @Test fun everyRoadClassHasALimit() {
        RoadClass.entries.forEach { assertNotNull(rules.limits[it.name], it.name) }
    }

    @Test fun divided4LaneNhWithPosted100Is100() {
        assertEquals(Known(100, RoadClass.NH_4_PLUS_LANE), r.resolve(facts(RoadType.NH, 4, true, posted = 100)))
    }
    @Test fun divided4LaneNhWithPosted80Is80() {
        assertEquals(Known(80, RoadClass.NH_4_PLUS_LANE), r.resolve(facts(RoadType.NH, 4, true, posted = 80)))
    }
    @Test fun divided4LaneNhWithoutPostedIsUnknownEvenWithOsmMaxspeed() {
        assertEquals(
            Unknown("no verified sign data"),
            r.resolve(facts(RoadType.NH, 4, true, maxspeed = null, posted = null)),
        )
        assertEquals(
            Unknown("no verified sign data"),
            r.resolve(facts(RoadType.NH, 4, true, maxspeed = 100, posted = null)),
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
        assertIs<Unknown>(LimitResolver(rules.copy(verified = false)).resolve(facts(RoadType.NH, 4, true, posted = 100)))
    }
    @Test fun unlistedClassWithoutPostedOrOsmReturnsGazetteLimit() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false)))
    }
    @Test fun postedLimitBelowGazetteLimitLowersLimit() {
        assertEquals(Known(70, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, posted = 70)))
    }
    @Test fun postedLimitEqualToGazetteLimitReturnsGazetteLimit() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, posted = 90)))
    }
    @Test fun postedLimitAboveGazetteLimitIsUnknownConflict() {
        assertEquals(
            Unknown("posted limit above gazette limit: data conflict"),
            r.resolve(facts(RoadType.NH, 2, false, posted = 100)),
        )
    }
    @Test fun postedOverridesConflictingOsmMaxspeed() {
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, maxspeed = 70, posted = 90)))
        assertEquals(
            Known(80, RoadClass.NH_4_PLUS_LANE),
            r.resolve(facts(RoadType.NH, 4, true, maxspeed = 70, posted = 80)),
        )
    }
    @Test fun conflictUnknownPolicyRejectsDisagreeingOsmMaxspeedAndAcceptsMatching() {
        assertEquals(
            Unknown("OSM speed tag disagrees with gazette class; unverified"),
            r.resolve(facts(RoadType.NH, 2, false, maxspeed = 70)),
        )
        assertEquals(
            Unknown("OSM speed tag disagrees with gazette class; unverified"),
            r.resolve(facts(RoadType.NH, 2, false, maxspeed = 110)),
        )
        assertEquals(Known(90, RoadClass.NH_OTHER), r.resolve(facts(RoadType.NH, 2, false, maxspeed = 90)))
    }
    @Test fun ignorePolicyIgnoresOsmMaxspeedButStillEnforcesRequireSignEvidence() {
        val ignoreResolver = LimitResolver(rules.copy(osmMaxspeedPolicy = "ignore"))
        assertEquals(Known(90, RoadClass.NH_OTHER), ignoreResolver.resolve(facts(RoadType.NH, 2, false, maxspeed = 70)))
        assertEquals(
            Unknown("no verified sign data"),
            ignoreResolver.resolve(facts(RoadType.NH, 4, true, maxspeed = 100)),
        )
    }
}
