package com.speedlimit.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class Source(val title: String, val url: String? = null, val status: String)

@Serializable
data class RuleSet(
    val jurisdiction: String,
    val vehicleClass: String,
    val verified: Boolean,
    val sources: List<Source>,
    val limits: Map<String, Int>,
    val requireSignEvidence: List<String> = emptyList(),
) {
    companion object {
        fun parse(text: String): RuleSet = Json.decodeFromString(serializer(), text)
    }
}
