package com.speedlimit.core

enum class RoadType { NH, SH, MDR, OTHER, UNKNOWN }

enum class RoadClass { NH_4_PLUS_LANE, NH_OTHER, SH_4_LANE, SH_OTHER, MDR, OTHER, URBAN }

/** null means "not known". The resolver never guesses a null. */
data class RoadFacts(
    val type: RoadType,
    val totalLanes: Int?,        // both directions combined
    val divided: Boolean?,       // median/divider present
    val inUrbanLimits: Boolean?, // inside corporation/municipality
    val maxspeed: Int? = null,   // untrusted OSM maxspeed tag in km/h, if present
    val posted: Int? = null,     // verified posted sign limit in km/h, if present
)

sealed interface Resolution {
    data class Known(val limitKmh: Int, val roadClass: RoadClass) : Resolution
    data class Unknown(val reason: String) : Resolution
}

data class ResolveDetail(
    val resolution: Resolution,
    val roadClass: RoadClass? = null,
    val classLimitKmh: Int? = null,
)

class LimitResolver(
    private val rules: RuleSet,
    private val allowUnverified: Boolean = false, // debug only
) {
    fun resolve(f: RoadFacts): Resolution = resolveDetailed(f).resolution

    fun resolveDetailed(f: RoadFacts): ResolveDetail {
        if (!rules.verified && !allowUnverified)
            return ResolveDetail(Resolution.Unknown("rules not verified against official source"))

        when (f.inUrbanLimits) {
            null -> return ResolveDetail(Resolution.Unknown("urban status unknown"))
            true -> return when (f.type) {
                RoadType.OTHER, RoadType.MDR -> knownDetail(RoadClass.URBAN, f.maxspeed, f.posted)
                RoadType.NH, RoadType.SH, RoadType.UNKNOWN -> ResolveDetail(
                    Resolution.Unknown("order does not say whether NH/SH inside city limits is 50, or road type unknown"),
                )
            }
            false -> Unit
        }

        val cls = when (f.type) {
            RoadType.NH -> laneClass(f, RoadClass.NH_4_PLUS_LANE, RoadClass.NH_OTHER)
            RoadType.SH -> laneClass(f, RoadClass.SH_4_LANE, RoadClass.SH_OTHER)
            RoadType.MDR -> RoadClass.MDR
            RoadType.OTHER -> RoadClass.OTHER
            RoadType.UNKNOWN -> null
        } ?: return ResolveDetail(Resolution.Unknown("road class could not be determined"))

        return knownDetail(cls, f.maxspeed, f.posted)
    }

    // 4+ lanes AND divided -> multi-lane class.
    // 3 lanes or fewer can never be a four-lane divided road, so it is the "other" class.
    // 4+ lanes without a confirmed divider stays unknown (OSM may draw a divided road as one way).
    private fun laneClass(f: RoadFacts, multi: RoadClass, other: RoadClass): RoadClass? = when {
        f.totalLanes == null || f.divided == null -> null
        f.totalLanes >= 4 && f.divided -> multi
        f.totalLanes < 4 -> other
        else -> null
    }

    private fun knownDetail(cls: RoadClass, maxspeed: Int?, posted: Int?): ResolveDetail {
        val l = rules.limits[cls.name] ?: return ResolveDetail(
            Resolution.Unknown("no limit defined for ${cls.name}"),
            roadClass = cls,
        )
        val res = when {
            posted != null -> when {
                posted < l -> Resolution.Known(posted, cls)
                posted == l -> Resolution.Known(l, cls)
                else -> Resolution.Unknown("posted limit above gazette limit: data conflict")
            }
            cls.name in rules.requireSignEvidence -> Resolution.Unknown("no verified sign data")
            rules.osmMaxspeedPolicy == "conflict_unknown" && maxspeed != null && maxspeed != l ->
                Resolution.Unknown("OSM speed tag disagrees with gazette class; unverified")
            else -> Resolution.Known(l, cls)
        }
        return ResolveDetail(res, roadClass = cls, classLimitKmh = l)
    }
}
