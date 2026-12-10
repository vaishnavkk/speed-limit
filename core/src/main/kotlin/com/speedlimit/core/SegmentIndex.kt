package com.speedlimit.core

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

data class SegmentMatch(
    val segment: Segment,
    val distanceM: Double,
    val bearingDeg: Double,
)

/**
 * Spatial grid index over road segments using 0.01-degree cells and local equirectangular
 * projection in metres for polyline distance and bearing calculations.
 */
class SegmentIndex(segments: List<Segment>) {
    private val validSegments: List<Segment> = segments.filter { it.coords.size >= 2 }
    private val cells = HashMap<Long, MutableList<Int>>()

    init {
        for ((segIdx, seg) in validSegments.withIndex()) {
            val coords = seg.coords
            val seenCells = HashSet<Long>()
            for (i in 0 until coords.size - 1) {
                val p0 = coords[i]
                val p1 = coords[i + 1]
                val minLatCell = cellCoord(min(p0[0], p1[0]))
                val maxLatCell = cellCoord(max(p0[0], p1[0]))
                val minLonCell = cellCoord(min(p0[1], p1[1]))
                val maxLonCell = cellCoord(max(p0[1], p1[1]))
                for (lc in minLatCell..maxLatCell) {
                    for (nc in minLonCell..maxLonCell) {
                        val key = packCell(lc, nc)
                        if (seenCells.add(key)) {
                            cells.getOrPut(key) { ArrayList(4) }.add(segIdx)
                        }
                    }
                }
            }
        }
    }

    /** Returns all segments whose closest point is within [maxDistanceM], sorted closest-first. */
    fun findWithin(lat: Double, lon: Double, maxDistanceM: Double): List<SegmentMatch> {
        if (validSegments.isEmpty() || maxDistanceM < 0.0) return emptyList()
        val cosLat = cos(lat * DEG_TO_RAD).coerceAtLeast(0.1)
        val latRadius = ceil((maxDistanceM / (EARTH_RADIUS_M * DEG_TO_RAD)) / CELL_DEG).toInt() + 1
        val lonRadius = ceil((maxDistanceM / (EARTH_RADIUS_M * cosLat * DEG_TO_RAD)) / CELL_DEG).toInt() + 1

        val centerLat = cellCoord(lat)
        val centerLon = cellCoord(lon)
        val candidateIds = HashSet<Int>()
        for (lc in (centerLat - latRadius)..(centerLat + latRadius)) {
            for (nc in (centerLon - lonRadius)..(centerLon + lonRadius)) {
                cells[packCell(lc, nc)]?.let { candidateIds.addAll(it) }
            }
        }

        val matches = ArrayList<SegmentMatch>()
        for (segIdx in candidateIds) {
            val seg = validSegments[segIdx]
            val match = closestOnPolyline(seg, lat, lon, cosLat)
            if (match != null && match.distanceM <= maxDistanceM) {
                matches.add(match)
            }
        }
        matches.sortBy { it.distanceM }
        return matches
    }

    /** Returns the closest segment within [maxDistanceM], or null if none. */
    fun nearest(lat: Double, lon: Double, maxDistanceM: Double): SegmentMatch? =
        findWithin(lat, lon, maxDistanceM).firstOrNull()

    private fun closestOnPolyline(seg: Segment, lat0: Double, lon0: Double, cosLat0: Double): SegmentMatch? {
        val coords = seg.coords
        var bestDist = Double.POSITIVE_INFINITY
        var bestBearing = 0.0

        var ax = (coords[0][1] - lon0) * DEG_TO_RAD * cosLat0 * EARTH_RADIUS_M
        var ay = (coords[0][0] - lat0) * DEG_TO_RAD * EARTH_RADIUS_M

        for (i in 0 until coords.size - 1) {
            val next = coords[i + 1]
            val bx = (next[1] - lon0) * DEG_TO_RAD * cosLat0 * EARTH_RADIUS_M
            val by = (next[0] - lat0) * DEG_TO_RAD * EARTH_RADIUS_M

            val dx = bx - ax
            val dy = by - ay
            val lenSq = dx * dx + dy * dy
            val dist: Double
            val bearing: Double
            if (lenSq <= 1e-12) {
                dist = hypot(ax, ay)
                bearing = bestBearing
            } else {
                val t = (-(ax * dx + ay * dy) / lenSq).coerceIn(0.0, 1.0)
                dist = hypot(ax + t * dx, ay + t * dy)
                bearing = ((atan2(dx, dy) * 180.0 / PI) + 360.0) % 360.0
            }

            if (dist < bestDist) {
                bestDist = dist
                bestBearing = bearing
            }
            ax = bx
            ay = by
        }

        return if (bestDist.isFinite()) SegmentMatch(seg, bestDist, bestBearing) else null
    }

    companion object {
        const val CELL_DEG = 0.01
        private const val EARTH_RADIUS_M = 6_371_000.0
        private const val DEG_TO_RAD = PI / 180.0

        private fun cellCoord(deg: Double): Int = floor(deg / CELL_DEG).toInt()

        private fun packCell(latCell: Int, lonCell: Int): Long =
            (latCell.toLong() shl 32) or (lonCell.toLong() and 0xFFFF_FFFFL)
    }
}
