package com.speedhud.app.data

import android.content.Context
import com.speedhud.app.data.model.SpeedRulesConfig
import kotlinx.serialization.json.Json

class RulesRepository(private val context: Context) {

    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    private var cachedConfig: SpeedRulesConfig? = null

    fun loadRules(): SpeedRulesConfig {
        cachedConfig?.let { return it }
        val text = context.assets.open("rules.json").bufferedReader().use { it.readText() }
        return json.decodeFromString(SpeedRulesConfig.serializer(), text).also {
            cachedConfig = it
        }
    }

    companion object {
        fun parseRulesJson(rawJson: String): SpeedRulesConfig {
            val parser = Json { ignoreUnknownKeys = true }
            return parser.decodeFromString(SpeedRulesConfig.serializer(), rawJson)
        }
    }
}
