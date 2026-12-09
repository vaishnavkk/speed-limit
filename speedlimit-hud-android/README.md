# SpeedLimit HUD (Android MVP)

Native Android HUD app displaying live GPS speed and statutory road speed limits for **Kerala** and **Tamil Nadu**.

## Features
- **Real-time GPS HUD**: Uses `FusedLocationProviderClient` inside an Android foreground location service (`ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION` on API 34+).
- **Kerala & Tamil Nadu Rules (`assets/rules.json`)**:
  - Kerala: G.O.(P) No. 15/2023/Tran & G.O.(P) No. 9/2024/Trans (`NH_4_PLUS_LANE` 100 km/h, `NH_OTHER` 90 km/h, `SH_4_LANE` divided 90 km/h, `SH_OTHER` including undivided SH 1 / MC Road 80 km/h, `MDR` 80 km/h, `OTHER` 70 km/h, `URBAN` 50 km/h for Car M1; plus Two-Wheeler, Bus, and Truck limits).
  - Tamil Nadu: MoRTH S.O. 1522(E) & Tamil Nadu / Greater Chennai Police caps.
  - Local posted `maxspeed` signboards lower than the statutory limit override cleanly without exceeding vehicle-class caps.
- **Swappable Road Lookup (`RoadLookupRepository`)**: Interface-backed repository with an OSM Overpass (`OkHttp` on `Dispatchers.IO` wrapped in `runCatching`) implementation ready to swap for an offline SQLite lookup later.
- **Driver HUD Controls**: Vehicle class selector, Auto/Manual state toggle, overspeed tolerance buffer (`+0`/`+5`/`+10 km/h`), audio beep toggle, and windshield mirror mode.

## Tech Stack
- Kotlin `2.0.21`, AGP `8.7.2`, Compose BOM `2024.10.01` (Material 3), JDK `17`
- `minSdk = 26`, `compileSdk = 35`, `targetSdk = 35`
- `play-services-location:21.3.0`, `datastore-preferences:1.1.1`, `okhttp:4.12.0`, `kotlinx-serialization-json:1.7.3`, `kotlinx-coroutines-android:1.9.0`, `junit:4.13.2`

## Build & Test
```bash
./gradlew testDebugUnitTest assembleDebug
```
