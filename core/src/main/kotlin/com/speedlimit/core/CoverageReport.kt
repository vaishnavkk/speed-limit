package com.speedlimit.core

import java.io.File
import java.util.Locale
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class CoverageSummary(
    val totalKm: Double,
    val knownKm: Map<Resolution.Known, Double>,
    val unknownKm: Map<String, Double>,
)

object CoverageReport {
    private const val EARTH_RADIUS_KM = 6371.0088

    fun geodesicKm(coords: List<List<Double>>): Double {
        if (coords.size < 2) return 0.0
        var sum = 0.0
        for (i in 0 until coords.size - 1) {
            sum += haversineKm(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
        }
        return sum
    }

    fun haversineKm(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val dLat = (lat2 - lat1) * PI / 180.0
        val dLon = (lon2 - lon1) * PI / 180.0
        val rLat1 = lat1 * PI / 180.0
        val rLat2 = lat2 * PI / 180.0
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(rLat1) * cos(rLat2) * sin(dLon / 2) * sin(dLon / 2)
        val c = 2.0 * atan2(sqrt(a), sqrt(1.0 - a))
        return EARTH_RADIUS_KM * c
    }

    fun compute(segments: List<Segment>, rules: RuleSet): CoverageSummary {
        val resolver = LimitResolver(rules)
        val knownTotals = LinkedHashMap<Resolution.Known, Double>()
        val unknownTotals = LinkedHashMap<String, Double>()
        var totalKm = 0.0

        for (seg in segments) {
            val km = geodesicKm(seg.coords)
            totalKm += km
            when (val res = resolver.resolve(seg.toRoadFacts())) {
                is Resolution.Known -> knownTotals[res] = (knownTotals[res] ?: 0.0) + km
                is Resolution.Unknown -> unknownTotals[res.reason] = (unknownTotals[res.reason] ?: 0.0) + km
            }
        }

        val sortedKnown = knownTotals.entries
            .sortedByDescending { it.value }
            .associate { it.key to it.value }
        val sortedUnknown = unknownTotals.entries
            .sortedByDescending { it.value }
            .associate { it.key to it.value }

        return CoverageSummary(totalKm = totalKm, knownKm = sortedKnown, unknownKm = sortedUnknown)
    }

    fun format(summary: CoverageSummary): String {
        val sb = StringBuilder()
        sb.appendLine(String.format(Locale.US, "total_km: %.2f", summary.totalKm))
        sb.appendLine("known:")
        for ((res, km) in summary.knownKm) {
            sb.appendLine(String.format(Locale.US, "  %d km/h (%s): %.2f km", res.limitKmh, res.roadClass.name, km))
        }
        sb.appendLine("unknown:")
        for ((reason, km) in summary.unknownKm) {
            sb.appendLine(String.format(Locale.US, "  %s: %.2f km", reason, km))
        }
        return sb.toString()
    }
}

object CoverageMain {
    @JvmStatic
    fun main(args: Array<String>) {
        val segmentsFile = File(args.getOrElse(0) { "data/build/segments.jsonl" })
        val rulesFile = File(args.getOrElse(1) { "data/rules/kerala_lmv.json" })
        val outFile = File(args.getOrElse(2) { "data/build/limit_coverage.txt" })

        val segments = SegmentLoader.load(
            primary = segmentsFile,
            fallback = File("data/fixtures/segments_sample.jsonl"),
        )
        val rules = RuleSet.parse(rulesFile.readText())
        val text = CoverageReport.format(CoverageReport.compute(segments, rules))
        outFile.parentFile?.mkdirs()
        outFile.writeText(text)
        print(text)
    }
}
