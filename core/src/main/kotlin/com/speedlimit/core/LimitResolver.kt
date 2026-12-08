package com.speedlimit.core

enum class RoadType { NH, SH, MDR, OTHER, UNKNOWN }

enum class RoadClass { NH_4_PLUS_LANE, NH_OTHER, SH_4_LANE, SH_OTHER, MDR, OTHER, URBAN }

/** null means "not known". The resolver never guesses a null. */
data class RoadFacts(
    val type: RoadType,
    val totalLanes: Int?,        // both directions combined
    val divided: Boolean?,       // median/divider present
    val inUrbanLimits: Boolean?, // inside corporation/municipality
)

sealed interface Resolution {
    data class Known(val limitKmh: Int, val roadClass: RoadClass) : Resolution
    data class Unknown(val reason: String) : Resolution
}

class LimitResolver(
    private val rules: RuleSet,
    private val allowUnverified: Boolean = false, // debug only
) {
    fun resolve(f: RoadFacts): Resolution {
        if (!rules.verified && !allowUnverified)
            return Resolution.Unknown("rules not verified against official source")

        when (f.inUrbanLimits) {
            null -> return Resolution.Unknown("urban status unknown")
            true -> return if (f.type == RoadType.NH || f.type == RoadType.SH)
                Resolution.Unknown("order does not say whether NH/SH inside city limits is 50")
            else known(RoadClass.URBAN)
            false -> Unit
        }

        val cls = when (f.type) {
            RoadType.NH -> laneClass(f, RoadClass.NH_4_PLUS_LANE, RoadClass.NH_OTHER)
            RoadType.SH -> laneClass(f, RoadClass.SH_4_LANE, RoadClass.SH_OTHER)
            RoadType.MDR -> RoadClass.MDR
            RoadType.OTHER -> RoadClass.OTHER
            RoadType.UNKNOWN -> null
        } ?: return Resolution.Unknown("road class could not be determined")

        return known(cls)
    }

    // 4+ lanes AND divided -> multi-lane class; 2 lanes or fewer -> other; anything else -> unknown
    private fun laneClass(f: RoadFacts, multi: RoadClass, other: RoadClass): RoadClass? = when {
        f.totalLanes == null || f.divided == null -> null
        f.totalLanes >= 4 && f.divided -> multi
        f.totalLanes <= 2 -> other
        else -> null
    }

    private fun known(cls: RoadClass): Resolution {
        val v = rules.limits[cls.name] ?: return Resolution.Unknown("no limit defined for ${cls.name}")
        return Resolution.Known(v, cls)
    }
}
