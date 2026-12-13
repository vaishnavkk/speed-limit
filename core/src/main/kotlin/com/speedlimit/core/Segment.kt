package com.speedlimit.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.Reader

@Serializable
data class Segment(
    val id: Long,
    val ref: String? = null,
    val type: RoadType = RoadType.UNKNOWN,
    @SerialName("total_lanes") val totalLanes: Int? = null,
    val divided: Boolean? = null,
    @SerialName("in_urban") val inUrban: Boolean? = null,
    val maxspeed: Int? = null,
    val posted: Int? = null,
    val part: Int = 0,
    val coords: List<List<Double>>,
) {
    /** Converts segment attributes to [RoadFacts], optionally treating null `inUrban` as outside city limits. */
    fun toRoadFacts(assumeOutsideUrban: Boolean = false): RoadFacts = RoadFacts(
        type = type,
        totalLanes = totalLanes,
        divided = divided,
        inUrbanLimits = inUrban ?: if (assumeOutsideUrban) false else null,
        maxspeed = maxspeed,
        posted = posted,
    )
}

object SegmentLoader {
    private val json = Json { ignoreUnknownKeys = true }

    fun parseLine(line: String): Segment = json.decodeFromString(Segment.serializer(), line)

    fun parse(reader: Reader): List<Segment> =
        reader.buffered().lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .map { parseLine(it) }
            .toList()

    fun parse(text: String): List<Segment> = parse(text.reader())

    fun load(
        primary: File = File("data/build/segments.jsonl"),
        fallback: File = File("data/fixtures/segments_sample.jsonl"),
    ): List<Segment> {
        val file = when {
            primary.exists() -> primary
            fallback.exists() -> fallback
            else -> error("Neither ${primary.path} nor ${fallback.path} exists")
        }
        return file.bufferedReader().use { parse(it) }
    }
}
