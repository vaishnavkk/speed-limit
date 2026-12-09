package com.speedhud.app.data

import com.speedhud.app.data.model.RoadInfo
import com.speedhud.app.data.model.RoadType
import com.speedhud.app.data.model.StateCode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Abstraction for road metadata lookup at a GPS coordinate.
 * Kept as an interface so an offline SQLite/spatial repository can replace Overpass later
 * without modifying SpeedLimitEngine or UI code.
 */
interface RoadLookupRepository {
    suspend fun lookupRoad(latitude: Double, longitude: Double): Result<RoadInfo?>
}

class OverpassRoadLookupRepository(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .writeTimeout(5, TimeUnit.SECONDS)
        .build(),
    private val endpointUrl: String = DEFAULT_OVERPASS_URL,
) : RoadLookupRepository {

    override suspend fun lookupRoad(latitude: Double, longitude: Double): Result<RoadInfo?> =
        withContext(Dispatchers.IO) {
            runCatching {
                val query = buildOverpassQuery(latitude, longitude)
                val body = FormBody.Builder()
                    .add("data", query)
                    .build()
                val request = Request.Builder()
                    .url(endpointUrl)
                    .header("User-Agent", "SpeedLimitHUD-Android/1.0")
                    .post(body)
                    .build()

                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        error("Overpass HTTP ${response.code}")
                    }
                    val payload = response.body?.string().orEmpty()
                    if (payload.isBlank()) return@runCatching null
                    parseOverpassResponse(payload, latitude, longitude)
                }
            }
        }

    companion object {
        const val DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter"

        private val REF_REGEX = Regex("""^(NH|SH)[\s-]*(\d+[A-Z]?)$""")
        private val MAXSPEED_REGEX = Regex("""^(\d{2,3})(?:\s*km/?h)?$""", RegexOption.IGNORE_CASE)
        private val json = Json { ignoreUnknownKeys = true }

        fun buildOverpassQuery(latitude: Double, longitude: Double): String {
            val latStr = String.format(Locale.US, "%.6f", latitude)
            val lonStr = String.format(Locale.US, "%.6f", longitude)
            return """
                [out:json][timeout:6];
                way(around:45,$latStr,$lonStr)["highway"]["highway"!~"^(footway|path|cycleway|steps|pedestrian|track|corridor|platform)$"];
                out tags geom;
            """.trimIndent()
        }

        fun parseOverpassResponse(
            jsonBody: String,
            queryLat: Double,
            queryLon: Double,
        ): RoadInfo? {
            val root = json.parseToJsonElement(jsonBody).jsonObject
            val elements = root["elements"]?.jsonArray ?: return null

            var bestTags: Map<String, String>? = null
            var bestScore = Double.MAX_VALUE

            for (element in elements) {
                val obj = element as? JsonObject ?: continue
                if (obj["type"]?.jsonPrimitive?.content != "way") continue
                val tagsObj = obj["tags"]?.jsonObject ?: continue
                val tags = tagsObj.mapValues { (_, v) -> v.jsonPrimitive.content }

                val geomPoints = obj["geometry"]?.jsonArray?.mapNotNull { pt ->
                    val ptObj = pt as? JsonObject ?: return@mapNotNull null
                    val lat = ptObj["lat"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
                    val lon = ptObj["lon"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
                    lat to lon
                }.orEmpty()

                val distanceMeters = if (geomPoints.size >= 2) {
                    minDistanceToPolylineMeters(queryLat, queryLon, geomPoints)
                } else {
                    25.0
                }
                val penalty = highwayPenaltyMeters(tags["highway"])
                val score = distanceMeters + penalty
                if (score < bestScore) {
                    bestScore = score
                    bestTags = tags
                }
            }

            return bestTags?.let { classifyOsmTags(it) }
        }

        fun classifyOsmTags(tags: Map<String, String>): RoadInfo {
            val highway = tags["highway"]?.lowercase(Locale.US)
            val rawRef = tags["ref"]?.trim()?.takeIf { it.isNotEmpty() }
            val parsedRefs = parseHighwayRefs(rawRef)
            val refKinds = parsedRefs.map { it.substringBefore(' ') }.toSet()
            val network = tags["network"]?.uppercase(Locale.US).orEmpty()

            val roadType = when {
                refKinds == setOf("NH") -> RoadType.NH
                refKinds == setOf("SH") -> RoadType.SH
                "IN:NH" in network -> RoadType.NH
                "IN:SH" in network -> RoadType.SH
                highway == "motorway" || highway == "trunk" -> RoadType.NH
                highway == "primary" -> RoadType.SH
                highway == "secondary" || highway == "tertiary" -> RoadType.MDR
                highway != null -> RoadType.OTHER
                else -> RoadType.UNKNOWN
            }

            val wayLanes = tags["lanes"]?.trim()?.toIntOrNull()?.takeIf { it in 1..12 }
            val oneway = tags["oneway"]?.trim()?.lowercase(Locale.US) in setOf("yes", "true", "1", "-1")
            val dividerTag = tags["divider"]?.trim()?.lowercase(Locale.US) in
                setOf("yes", "true", "median", "jersey_barrier") ||
                tags["dual_carriageway"]?.trim()?.lowercase(Locale.US) == "yes"

            val isDivided = oneway || dividerTag
            val totalLanes = when {
                oneway && wayLanes != null -> wayLanes * 2
                else -> wayLanes
            }

            val zone = tags["zone:traffic"]?.lowercase(Locale.US).orEmpty()
            val maxspeedType = (tags["maxspeed:type"] ?: tags["source:maxspeed"] ?: "").lowercase(Locale.US)
            val urbanTag = tags["urban"]?.lowercase(Locale.US)
            val isResidential = highway in setOf("residential", "living_street")
            val isUrban = "urban" in zone ||
                "urban" in maxspeedType ||
                urbanTag == "yes" ||
                isResidential

            val cityName = (tags["addr:city"] ?: tags["is_in:city"])?.trim()?.takeIf { it.isNotEmpty() }

            val postedMaxSpeed = tags["maxspeed"]?.trim()?.let { raw ->
                MAXSPEED_REGEX.matchEntire(raw)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 10..140 }
            }

            val stateHintRaw = (tags["addr:state"] ?: tags["is_in:state"] ?: "").lowercase(Locale.US)
            val detectedState = when {
                "tamil" in stateHintRaw || stateHintRaw == "tn" -> StateCode.TN
                "kerala" in stateHintRaw || stateHintRaw == "kl" -> StateCode.KL
                else -> null
            }

            val hazard = tags["hazard"]?.lowercase(Locale.US).orEmpty()
            val schoolTag = tags["school"]?.lowercase(Locale.US)
            val isSchoolZone = "school" in zone || "school" in hazard || schoolTag == "yes"
            val isHospitalZone = "hospital" in zone || "hospital" in hazard

            val roadName = tags["name"]?.trim()?.takeIf { it.isNotEmpty() }
                ?: parsedRefs.firstOrNull()
                ?: rawRef
                ?: highway?.replace('_', ' ')?.replaceFirstChar { it.uppercaseChar() }

            return RoadInfo(
                roadName = roadName,
                roadRef = parsedRefs.firstOrNull() ?: rawRef,
                roadType = roadType,
                highwayTag = highway,
                totalLanes = totalLanes,
                isDivided = isDivided,
                isUrban = isUrban,
                isResidential = isResidential,
                isSchoolZone = isSchoolZone,
                isHospitalZone = isHospitalZone,
                cityName = cityName,
                postedMaxSpeedKmh = postedMaxSpeed,
                detectedState = detectedState,
                sourceLabel = "OSM Overpass",
            )
        }

        private fun parseHighwayRefs(rawRef: String?): List<String> {
            if (rawRef.isNullOrBlank()) return emptyList()
            return rawRef.split(";")
                .mapNotNull { part ->
                    val match = REF_REGEX.matchEntire(part.trim().uppercase(Locale.US)) ?: return@mapNotNull null
                    "${match.groupValues[1]} ${match.groupValues[2]}"
                }
                .distinct()
        }

        private fun highwayPenaltyMeters(highway: String?): Double = when (highway?.lowercase(Locale.US)) {
            "motorway", "trunk", "primary" -> 0.0
            "secondary", "tertiary" -> 2.0
            "unclassified", "residential" -> 5.0
            "service", "living_street" -> 12.0
            else -> 15.0
        }

        private fun minDistanceToPolylineMeters(
            lat: Double,
            lon: Double,
            points: List<Pair<Double, Double>>,
        ): Double {
            val metersPerDegLat = 111_320.0
            val metersPerDegLon = 111_320.0 * cos(Math.toRadians(lat))
            var minDist = Double.MAX_VALUE
            for (i in 0 until points.lastIndex) {
                val (lat1, lon1) = points[i]
                val (lat2, lon2) = points[i + 1]
                val ax = (lon1 - lon) * metersPerDegLon
                val ay = (lat1 - lat) * metersPerDegLat
                val bx = (lon2 - lon) * metersPerDegLon
                val by = (lat2 - lat) * metersPerDegLat
                val dist = pointToSegmentDistance(ax, ay, bx, by)
                if (dist < minDist) minDist = dist
            }
            return minDist
        }

        private fun pointToSegmentDistance(ax: Double, ay: Double, bx: Double, by: Double): Double {
            val dx = bx - ax
            val dy = by - ay
            val lenSq = dx * dx + dy * dy
            if (lenSq == 0.0) return hypot(ax, ay)
            val t = max(0.0, min(1.0, -(ax * dx + ay * dy) / lenSq))
            val projX = ax + t * dx
            val projY = ay + t * dy
            return hypot(projX, projY)
        }
    }
}
