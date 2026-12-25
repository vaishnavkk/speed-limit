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
    val osmMaxspeedPolicy: String = "conflict_unknown",
) {
    init {
        require(osmMaxspeedPolicy == "conflict_unknown" || osmMaxspeedPolicy == "ignore") {
            "Unsupported osmMaxspeedPolicy: $osmMaxspeedPolicy"
        }
    }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        fun parse(text: String): RuleSet = json.decodeFromString(serializer(), text)
    }
}
