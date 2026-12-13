package com.speedlimit.core

import kotlin.math.abs

/**
 * Hysteresis state machine requiring 3 consecutive identical outcomes before changing the displayed
 * speed limit, except stale fixes which transition to Unknown immediately.
 */
class StableOutput(initial: Resolution = Resolution.Unknown("waiting for fix")) {
    var current: Resolution = initial
        private set

    private var pendingKey: Any? = null
    private var pendingCount: Int = 0

    fun forceUnknown(unknown: Resolution.Unknown): Resolution {
        current = unknown
        pendingKey = null
        pendingCount = 0
        return current
    }

    fun update(candidate: Resolution): Resolution {
        val candidateKey = candidate.stabilityKey()
        if (candidateKey == current.stabilityKey()) {
            if (candidate is Resolution.Unknown) {
                current = candidate
            }
            pendingKey = null
            pendingCount = 0
            return current
        }

        if (candidateKey == pendingKey) {
            pendingCount += 1
        } else {
            pendingKey = candidateKey
            pendingCount = 1
        }

        if (pendingCount >= REQUIRED_CONSECUTIVE) {
            current = candidate
            pendingKey = null
            pendingCount = 0
        }
        return current
    }

    private fun Resolution.stabilityKey(): Any = when (this) {
        is Resolution.Known -> limitKmh to roadClass
        is Resolution.Unknown -> UNKNOWN_KEY
    }

    companion object {
        const val REQUIRED_CONSECUTIVE = 3
        private const val UNKNOWN_KEY = "UNKNOWN"
    }
}

data class MatchDetails(
    val displayed: Resolution,
    val raw: Resolution,
    val matchedSegmentId: Long?,
    val heldSlowSpeed: Boolean,
    val matchedSegment: Segment? = null,
    val roadClass: RoadClass? = null,
    val classLimitKmh: Int? = null,
)

class Matcher(
    private val index: SegmentIndex,
    private val resolver: LimitResolver,
    private val clockMs: () -> Long = { System.currentTimeMillis() },
    private val assumeOutsideUrban: () -> Boolean = { false },
) {
    private val stable = StableOutput()
    private var lastActiveMs: Long? = null

    fun match(
        lat: Double,
        lon: Double,
        accuracyM: Double,
        speedMps: Double,
        bearingDeg: Double,
        ageMs: Long,
        nowMs: Long = clockMs(),
    ): Resolution = matchDetailed(lat, lon, accuracyM, speedMps, bearingDeg, ageMs, nowMs).displayed

    fun matchDetailed(
        lat: Double,
        lon: Double,
        accuracyM: Double,
        speedMps: Double,
        bearingDeg: Double,
        ageMs: Long,
        nowMs: Long = clockMs(),
    ): MatchDetails {
        if (ageMs > MAX_FIX_AGE_MS) {
            val unk = Resolution.Unknown("stale fix")
            lastActiveMs = null
            return MatchDetails(stable.forceUnknown(unk), unk, null, heldSlowSpeed = false)
        }

        if (speedMps < MIN_HEADING_SPEED_MPS) {
            val anchor = lastActiveMs
            if (anchor == null) {
                lastActiveMs = nowMs
                return MatchDetails(stable.current, stable.current, null, heldSlowSpeed = true)
            }
            if (nowMs - anchor > SLOW_HOLD_MAX_MS) {
                val unk = Resolution.Unknown("slow speed timeout")
                return MatchDetails(stable.forceUnknown(unk), unk, null, heldSlowSpeed = false)
            }
            return MatchDetails(stable.current, stable.current, null, heldSlowSpeed = true)
        }

        lastActiveMs = nowMs

        if (accuracyM > MAX_ACCURACY_M) {
            val unk = Resolution.Unknown("accuracy > 25 m")
            return MatchDetails(stable.update(unk), unk, null, heldSlowSpeed = false)
        }

        val nearby = index.findWithin(lat, lon, MAX_CANDIDATE_DISTANCE_M + AMBIGUITY_MARGIN_M)
        val compatible = nearby.filter { isHeadingCompatible(it, bearingDeg) }
        val best = compatible.firstOrNull()
        if (best == null || best.distanceM > MAX_CANDIDATE_DISTANCE_M) {
            val unk = Resolution.Unknown("no candidate within 20 m")
            return MatchDetails(stable.update(unk), unk, null, heldSlowSpeed = false)
        }

        val candidates = compatible.filter { it.distanceM <= best.distanceM + AMBIGUITY_MARGIN_M }
        val outsideUrban = assumeOutsideUrban()
        val detailed = candidates.map { resolver.resolveDetailed(it.segment.toRoadFacts(outsideUrban)) }

        val distinctOutcomes = detailed.map {
            when (val r = it.resolution) {
                is Resolution.Known -> r.limitKmh
                is Resolution.Unknown -> null
            }
        }.toSet()
        val raw: Resolution
        val matchedId: Long?
        val matchedSeg: Segment?
        val roadCls: RoadClass?
        val classLim: Int?
        if (distinctOutcomes.size > 1) {
            raw = Resolution.Unknown("ambiguous")
            matchedId = null
            matchedSeg = null
            roadCls = null
            classLim = null
        } else {
            val first = detailed.first()
            raw = first.resolution
            matchedId = best.segment.id
            matchedSeg = best.segment
            roadCls = first.roadClass
            classLim = first.classLimitKmh
        }

        return MatchDetails(
            displayed = stable.update(raw),
            raw = raw,
            matchedSegmentId = matchedId,
            heldSlowSpeed = false,
            matchedSegment = matchedSeg,
            roadClass = roadCls,
            classLimitKmh = classLim,
        )
    }

    private fun isHeadingCompatible(match: SegmentMatch, bearingDeg: Double): Boolean {
        if (bearingDeg.isNaN()) return false
        val diff = angleDiffDeg(bearingDeg, match.bearingDeg)
        return if (match.segment.divided == true) {
            diff <= HEADING_TOLERANCE_DEG
        } else {
            diff <= HEADING_TOLERANCE_DEG || diff >= (180.0 - HEADING_TOLERANCE_DEG)
        }
    }

    companion object {
        const val MAX_ACCURACY_M = 25.0
        const val MAX_FIX_AGE_MS = 5_000L
        const val MAX_CANDIDATE_DISTANCE_M = 20.0
        const val AMBIGUITY_MARGIN_M = 15.0
        const val HEADING_TOLERANCE_DEG = 45.0
        const val MIN_HEADING_SPEED_MPS = 5.0 / 3.6
        const val SLOW_HOLD_MAX_MS = 30_000L

        fun angleDiffDeg(a: Double, b: Double): Double {
            val d = ((a - b) % 360.0 + 540.0) % 360.0 - 180.0
            return abs(d)
        }
    }
}
