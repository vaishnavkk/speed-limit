package com.speedhud.app.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.speedhud.app.data.model.RegionPreference
import com.speedhud.app.data.model.VehicleClass
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.hudDataStore: DataStore<Preferences> by preferencesDataStore(name = "hud_preferences")

data class UserHudPreferences(
    val vehicleClass: VehicleClass = VehicleClass.LMV_CAR,
    val regionPreference: RegionPreference = RegionPreference.AUTO,
    val alertBufferKmh: Int = 5,
    val hudMirrorMode: Boolean = false,
    val audioAlertEnabled: Boolean = true,
)

class PreferencesRepository(private val context: Context) {

    private object Keys {
        val VEHICLE_CLASS = stringPreferencesKey("vehicle_class")
        val REGION_PREF = stringPreferencesKey("region_preference")
        val ALERT_BUFFER_KMH = intPreferencesKey("alert_buffer_kmh")
        val HUD_MIRROR_MODE = booleanPreferencesKey("hud_mirror_mode")
        val AUDIO_ALERT_ENABLED = booleanPreferencesKey("audio_alert_enabled")
    }

    val preferencesFlow: Flow<UserHudPreferences> = context.hudDataStore.data.map { prefs ->
        val vehicle = prefs[Keys.VEHICLE_CLASS]
            ?.let { raw -> VehicleClass.entries.firstOrNull { it.name == raw } }
            ?: VehicleClass.LMV_CAR
        val region = prefs[Keys.REGION_PREF]
            ?.let { raw -> RegionPreference.entries.firstOrNull { it.name == raw } }
            ?: RegionPreference.AUTO
        val buffer = (prefs[Keys.ALERT_BUFFER_KMH] ?: 5).coerceIn(0, 15)
        val mirror = prefs[Keys.HUD_MIRROR_MODE] ?: false
        val audio = prefs[Keys.AUDIO_ALERT_ENABLED] ?: true
        UserHudPreferences(
            vehicleClass = vehicle,
            regionPreference = region,
            alertBufferKmh = buffer,
            hudMirrorMode = mirror,
            audioAlertEnabled = audio,
        )
    }

    suspend fun setVehicleClass(vehicleClass: VehicleClass) {
        context.hudDataStore.edit { it[Keys.VEHICLE_CLASS] = vehicleClass.name }
    }

    suspend fun setRegionPreference(regionPreference: RegionPreference) {
        context.hudDataStore.edit { it[Keys.REGION_PREF] = regionPreference.name }
    }

    suspend fun setAlertBufferKmh(bufferKmh: Int) {
        context.hudDataStore.edit { it[Keys.ALERT_BUFFER_KMH] = bufferKmh.coerceIn(0, 15) }
    }

    suspend fun setHudMirrorMode(enabled: Boolean) {
        context.hudDataStore.edit { it[Keys.HUD_MIRROR_MODE] = enabled }
    }

    suspend fun setAudioAlertEnabled(enabled: Boolean) {
        context.hudDataStore.edit { it[Keys.AUDIO_ALERT_ENABLED] = enabled }
    }
}
