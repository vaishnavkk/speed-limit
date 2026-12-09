package com.speedhud.app.data

import com.speedhud.app.data.model.OsmRoadContext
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
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Abstraction for road metadata lookup at a GPS coordinate.
 * Kept as an interface so an offline SQLite database can replace Overpass later
 * without changing SpeedLimitEngine or UI code.
 */
interface RoadLookupRepository {
    suspend fun lookupRoad(
        latitude: Double,
        longitude: Double,
        bearingDegrees: Float?,
    ): OsmRoadContext?
}

class OverpassRoadLookupRepository(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(5, TimeUnit.SECONDS)
        .build(),
    private val endpoints: List<String> = listOf(
        PRIMARY_OVERPASS_URL,
        FALLBACK_OVERPASS_URL,
    ),
) : RoadLookupRepository {

    override suspend fun lookupRoad(
        latitude: Double,
        longitude: Double,
        bearingDegrees: Float?,
    ): OsmRoadContext? = withContext(Dispatchers.IO) {
        val query = buildOverpassQuery(latitude, longitude)
        for (endpoint in endpoints) {
            val result = runCatching {
                val body = FormBody.Builder()
                    .add("data", query)
                    .build()
                val request = Request.Builder()
                    .url(endpoint)
                    .header("User-Agent", USER_AGENT)
                    .post(body)
                    .build()

                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        error("Overpass HTTP ${response.code}")
                    }
                    val payload = response.body?.string().orEmpty()
                    if (payload.isBlank()) return@use null
                    parseOverpassResponse(
                        jsonBody = payload,
                        queryLat = latitude,
                        queryLon = longitude,
                        bearingDegrees = bearingDegrees,
                        sourceLabel = endpoint,
                    )
                }
            }
            if (result.isSuccess) {
                return@withContext result.getOrNull()
            }
        }
        null
    }

    companion object {
        const val PRIMARY_OVERPASS_URL = "https://overpass-api.de/api/interpreter"
        const val FALLBACK_OVERPASS_URL = "https://overpass.kumi.systems/api/interpreter"
        const val USER_AGENT = "SpeedLimitHud-Android/0.1"

        private val REF_REGEX = Regex("""^(NH|SH)[\s-]*(\d+[A-Z]?)$""")
        private val MAXSPEED_REGEX = Regex("""^(\d{2,3})(?:\s*km/?h)?$""", RegexOption.IGNORE_CASE)
        private val MAJOR_DIVIDED_HIGHWAYS = setOf("motorway", "trunk", "primary")
        private val MUNICIPAL_KEYWORDS = listOf(
            "corporation",
            "municipality",
            "municipal",
            "town panchayat",
        )
        private val MAJOR_CITY_NAMES = listOf(
            "Chennai",
            "Tirunelveli",
            "Coimbatore",
            "Madurai",
            "Tiruchirappalli",
            "Trichy",
            "Salem",
            "Erode",
            "Tiruppur",
            "Vellore",
            "Thoothukudi",
            "Tuticorin",
            "Thanjavur",
            "Kochi",
            "Ernakulam",
            "Thiruvananthapuram",
            "Trivandrum",
            "Kozhikode",
            "Calicut",
            "Thrissur",
            "Kollam",
            "Kannur",
            "Alappuzha",
            "Kottayam",
            "Palakkad",
            "Malappuram",
        )
        private val json = Json { ignoreUnknownKeys = true }

        fun buildOverpassQuery(latitude: Double, longitude: Double): String {
            val lat = String.format(Locale.US, "%.6f", latitude)
            val lon = String.format(Locale.US, "%.6f", longitude)
            return """
                [out:json][timeout:10];
                way(around:28,$lat,$lon)["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"];
                out tags geom;
                nwr(around:90,$lat,$lon)["amenity"~"^(school|hospital)$"];
                out tags;
                is_in($lat,$lon)->.a;
                area.a["boundary"="administrative"]["admin_level"~"^(4|6|8)$"];
                out tags;
            """.trimIndent()
        }

        fun parseOverpassResponse(
            jsonBody: String,
            queryLat: Double,
            queryLon: Double,
            bearingDegrees: Float? = null,
            sourceLabel: String = PRIMARY_OVERPASS_URL,
        ): OsmRoadContext? {
            val root = json.parseToJsonElement(jsonBody).jsonObject
            val elements = root["elements"]?.jsonArray ?: return null

            var nearSchool = false
            var nearHospital = false
            var areaStateCode: StateCode? = null
            var isMunicipalLimit = false
            var areaCityName: String? = null

            val roadCandidates = mutableListOf<RoadWayCandidate>()

            for (element in elements) {
                val obj = element as? JsonObject ?: continue
                val type = obj["type"]?.jsonPrimitive?.content ?: continue
                val tagsObj = obj["tags"]?.jsonObject ?: continue
                val tags = tagsObj.mapValues { (_, v) -> v.jsonPrimitive.content }

                when {
                    type == "way" && tags.containsKey("highway") -> {
                        val geomPoints = obj["geometry"]?.jsonArray?.mapNotNull { pt ->
                            val ptObj = pt as? JsonObject ?: return@mapNotNull null
                            val lat = ptObj["lat"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
                            val lon = ptObj["lon"]?.jsonPrimitive?.doubleOrNull ?: return@mapNotNull null
                            lat to lon
                        }.orEmpty()

                        val nearest = if (geomPoints.size >= 2) {
                            nearestSegmentStats(queryLat, queryLon, geomPoints)
                        } else {
                            SegmentMatch(distanceMeters = 28.0, segmentBearingDeg = null)
                        }
                        roadCandidates += RoadWayCandidate(
                            tags = tags,
                            distanceMeters = nearest.distanceMeters,
                            segmentBearingDeg = nearest.segmentBearingDeg,
                        )
                    }
                    type in setOf("node", "way", "relation") -> {
                        when (tags["amenity"]?.lowercase(Locale.US)) {
                            "school" -> nearSchool = true
                            "hospital" -> nearHospital = true
                        }
                    }
                    type == "area" && tags["boundary"] == "administrative" -> {
                        val adminLevel = tags["admin_level"]
                        when (adminLevel) {
                            "4" -> {
                                areaStateCode = parseStateFromTags(tags) ?: areaStateCode
                            }
                            "6", "8" -> {
                                val (municipal, city) = parseMunicipalAndCity(adminLevel, tags)
                                if (municipal) isMunicipalLimit = true
                                if (city != null && (adminLevel == "8" || areaCityName == null)) {
                                    areaCityName = city
                                }
                            }
                        }
                    }
                }
            }

            if (roadCandidates.isEmpty()) return null

            val bestRoad = selectBestRoadCandidate(roadCandidates, bearingDegrees)
            return classifyOsmTags(
                tags = bestRoad.tags,
                nearSchool = nearSchool,
                nearHospital = nearHospital,
                areaStateCode = areaStateCode,
                areaMunicipalLimit = isMunicipalLimit,
                areaCityName = areaCityName,
                sourceLabel = sourceLabel,
            )
        }

        fun classifyOsmTags(
            tags: Map<String, String>,
            nearSchool: Boolean = false,
            nearHospital: Boolean = false,
            areaStateCode: StateCode? = null,
            areaMunicipalLimit: Boolean = false,
            areaCityName: String? = null,
            sourceLabel: String = "OSM Overpass",
        ): OsmRoadContext {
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
            val dualCarriageway = tags["dual_carriageway"]?.trim()?.equals("yes", ignoreCase = true) == true
            val hasDividerTag = tags.containsKey("divider") &&
                tags["divider"]?.trim()?.lowercase(Locale.US) !in setOf("no", "none", "false")

            val isDivided = dualCarriageway ||
                hasDividerTag ||
                (oneway && (wayLanes ?: 0) >= 2 && highway in MAJOR_DIVIDED_HIGHWAYS)

            val totalLanes = when {
                isDivided && oneway && (wayLanes == 2 || wayLanes == 3) -> wayLanes * 2
                else -> wayLanes
            }

            val zone = tags["zone:traffic"]?.lowercase(Locale.US).orEmpty()
            val maxspeedType = (tags["maxspeed:type"] ?: tags["source:maxspeed"] ?: "").lowercase(Locale.US)
            val urbanTag = tags["urban"]?.lowercase(Locale.US)
            val isResidential = highway == "residential" || highway == "living_street"
            val isMunicipalLimit = areaMunicipalLimit ||
                "urban" in zone ||
                "urban" in maxspeedType ||
                urbanTag == "yes"

            val hazard = tags["hazard"]?.lowercase(Locale.US).orEmpty()
            val schoolZone = nearSchool || "school" in zone || "school" in hazard ||
                tags["school"]?.equals("yes", ignoreCase = true) == true
            val hospitalZone = nearHospital || "hospital" in zone || "hospital" in hazard

            val postedMaxSpeed = tags["maxspeed"]?.trim()?.let { raw ->
                MAXSPEED_REGEX.matchEntire(raw)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 10..140 }
            }

            val stateCode = areaStateCode ?: parseStateFromTags(tags)
            val cityName = areaCityName
                ?: (tags["addr:city"] ?: tags["is_in:city"])?.trim()?.takeIf { it.isNotEmpty() }

            val roadName = tags["name"]?.trim()?.takeIf { it.isNotEmpty() }
                ?: parsedRefs.firstOrNull()
                ?: rawRef
                ?: highway?.replace('_', ' ')?.replaceFirstChar { it.uppercaseChar() }

            return OsmRoadContext(
                roadName = roadName,
                roadRef = parsedRefs.firstOrNull() ?: rawRef,
                highwayTag = highway,
                roadType = roadType,
                totalLanes = totalLanes,
                isDivided = isDivided,
                isResidential = isResidential,
                isMunicipalLimit = isMunicipalLimit,
                nearSchool = schoolZone,
                nearHospital = hospitalZone,
                postedMaxSpeedKmh = postedMaxSpeed,
                stateCode = stateCode,
                cityName = cityName,
                sourceLabel = sourceLabel,
            )
        }

        private fun selectBestRoadCandidate(
            candidates: List<RoadWayCandidate>,
            bearingDegrees: Float?,
        ): RoadWayCandidate {
            if (candidates.size == 1) return candidates.first()

            return candidates.minBy { candidate ->
                val bearingPenalty = if (bearingDegrees != null && candidate.segmentBearingDeg != null) {
                    val oneway = candidate.tags["oneway"]?.trim()?.lowercase(Locale.US)
                    val diffDeg = when (oneway) {
                        "yes", "true", "1" -> angularDifferenceDeg(
                            bearingDegrees.toDouble(),
                            candidate.segmentBearingDeg,
                        )
                        "-1" -> angularDifferenceDeg(
                            bearingDegrees.toDouble(),
                            (candidate.segmentBearingDeg + 180.0) % 360.0,
                        )
                        else -> minOf(
                            angularDifferenceDeg(bearingDegrees.toDouble(), candidate.segmentBearingDeg),
                            angularDifferenceDeg(
                                bearingDegrees.toDouble(),
                                (candidate.segmentBearingDeg + 180.0) % 360.0,
                            ),
                        )
                    }
                    // Strong preference for road aligned with vehicle heading
                    diffDeg * 0.75
                } else {
                    0.0
                }
                candidate.distanceMeters + bearingPenalty + highwayPenaltyMeters(candidate.tags["highway"])
            }
        }

        private fun parseStateFromTags(tags: Map<String, String>): StateCode? {
            val combined = listOfNotNull(
                tags["ISO3166-2"],
                tags["name:en"],
                tags["name"],
                tags["addr:state"],
                tags["is_in:state"],
                tags["short_name"],
            ).joinToString(" ").lowercase(Locale.US)

            return when {
                "in-tn" in combined || "tamil nadu" in combined || combined.trim() == "tn" -> StateCode.TN
                "in-kl" in combined || "kerala" in combined || combined.trim() == "kl" -> StateCode.KL
                else -> null
            }
        }

        private fun parseMunicipalAndCity(
            adminLevel: String,
            tags: Map<String, String>,
        ): Pair<Boolean, String?> {
            val rawName = (tags["name:en"] ?: tags["name"] ?: "").trim()
            val meta = listOfNotNull(
                rawName,
                tags["designation"],
                tags["local_authority"],
                tags["place"],
                tags["government"],
            ).joinToString(" ").lowercase(Locale.US)

            val matchedMajorCity = MAJOR_CITY_NAMES.firstOrNull { city ->
                rawName.contains(city, ignoreCase = true)
            }
            val hasMunicipalKeyword = MUNICIPAL_KEYWORDS.any { kw -> kw in meta }
            val isMunicipal = adminLevel == "8" || hasMunicipalKeyword || matchedMajorCity != null

            val cleanCityName = matchedMajorCity ?: rawName
                .replace(Regex("""\s+(Municipal\s+Corporation|Corporation|Municipality)$""", RegexOption.IGNORE_CASE), "")
                .trim()
                .takeIf { it.isNotEmpty() && isMunicipal }

            return isMunicipal to cleanCityName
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
            "secondary", "tertiary" -> 1.5
            "unclassified", "residential" -> 3.5
            else -> 8.0
        }

        private fun nearestSegmentStats(
            lat: Double,
            lon: Double,
            points: List<Pair<Double, Double>>,
        ): SegmentMatch {
            val metersPerDegLat = 111_320.0
            val metersPerDegLon = 111_320.0 * cos(Math.toRadians(lat))
            var minDist = Double.MAX_VALUE
            var bestBearing: Double? = null

            for (i in 0 until points.lastIndex) {
                val (lat1, lon1) = points[i]
                val (lat2, lon2) = points[i + 1]
                val ax = (lon1 - lon) * metersPerDegLon
                val ay = (lat1 - lat) * metersPerDegLat
                val bx = (lon2 - lon) * metersPerDegLon
                val by = (lat2 - lat) * metersPerDegLat
                val dist = pointToSegmentDistance(ax, ay, bx, by)
                if (dist < minDist) {
                    minDist = dist
                    bestBearing = initialBearingDegrees(lat1, lon1, lat2, lon2)
                }
            }
            return SegmentMatch(minDist, bestBearing)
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

        private fun initialBearingDegrees(
            lat1: Double,
            lon1: Double,
            lat2: Double,
            lon2: Double,
        ): Double {
            val phi1 = Math.toRadians(lat1)
            val phi2 = Math.toRadians(lat2)
            val dLon = Math.toRadians(lon2 - lon1)
            val y = sin(dLon) * cos(phi2)
            val x = cos(phi1) * sin(phi2) - sin(phi1) * cos(phi2) * cos(dLon)
            val theta = atan2(y, x)
            return (Math.toDegrees(theta) + 360.0) % 360.0
        }

        private fun angularDifferenceDeg(a: Double, b: Double): Double {
            val diff = abs((a - b + 540.0) % 360.0 - 180.0)
            return diff
        }

        private data class SegmentMatch(
            val distanceMeters: Double,
            val segmentBearingDeg: Double?,
        )

        private data class RoadWayCandidate(
            val tags: Map<String, String>,
            val distanceMeters: Double,
            val segmentBearingDeg: Double?,
        )
    }
}
