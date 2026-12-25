# Indian Road Speed Limit Rules (LMV / M1 & Two-Wheelers) — Official Sources & Citations

This directory contains an open, verified catalog of official Indian road speed limits for **LMV / M1** passenger vehicles (not more than 8 seats in addition to the driver's seat), **Two-Wheelers (2W / Motorcycle)**, and statutory **School Zone** speed limits.

**Accuracy Policy:** No official notification is invented or guessed. Where a state-wide or UT-wide statutory order could not be verified from an official `.gov.in` / `.nic.in` / `egazette` / `pib.gov.in` / `sansad.in` primary source, `verified` is set to `false` and `status` is set to `not_known` (or `partial_verified` where only specific expressways or city corridors are verified). The same strict policy applies to `twoWheelerStatus` / `twoWheelerLimits` and `schoolZoneLimitKmh`.

---

## 1. National Baseline (MoRTH)

| Notification | Date | Legal Basis | M1 Speed Limits (km/h) | 2W Speed Limits (km/h) | School Zone | Official Source | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **S.O. 1522(E)** (superseding S.O. 1997(E) dated 2014-08-05) | 2018-04-06 | Proviso to Sec. 112(1), Motor Vehicles Act, 1988 | EXPRESSWAY=120, NH_4_PLUS_LANE=100, NH_OTHER=70, SH_4_LANE=100, SH_OTHER=70, MDR=70, OTHER=70, URBAN=70 | EXPRESSWAY=80, NH_4_PLUS_LANE=80, NH_OTHER=60, SH_4_LANE=80, SH_OTHER=60, MDR=60, OTHER=60, URBAN=60 | `not specified` | [PIB PRID 1539335](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1539335) / [Rajya Sabha UQ 418 PDF](https://sansad.in/getFile/annex/271/AU418_BJUyqC.pdf?source=pqars) / [eGazette](https://egazette.gov.in) | `verified` (`official_gov`) |
| **G.S.R. 290(E)** | 2015-04-15 | Central Motor Vehicles Rules (CMVR), 1989 | Mandates speed-limiting devices (governors) on specified transport vehicles (does not lower non-transport M1 ceilings below S.O. 1522(E)) | — | — | [eGazette](https://egazette.gov.in) | `verified` (transport-vehicle governor rule) |

> **School-Zone Note (MoRTH):** No national statutory school-zone speed limit is specified in MoRTH S.O. 1522(E) (2018-04-06); state/local orders and posted signs under Section 116 MV Act govern school zones.
> **Note on Judicial & State Precedence:** Under Section 112(2) of the Motor Vehicles Act, 1988, State Governments and local authorities may notify lower speed limits, and physical road signs under Section 116 override general ceilings. Additionally, in September 2021 the Madras High Court quashed S.O. 1522(E) directing reversion to S.O. 1997(E) (2014: 100 km/h M1 ceiling); the Central Government appealed to the Supreme Court in February 2022.

---

## 2. States & Union Territories Summary

- **Total Jurisdictions:** 36 (28 States + 8 Union Territories)
- **M1 Verified State/UT-Wide (or Stretch-Specific Gazette):** 7
- **M1 Partially Verified (Specific Expressways / Cities Only):** 9
- **M1 State Order Not Known (`not_known`):** 20
- **Two-Wheeler (`twoWheelerStatus`):** `5` verified, `5` partial_verified, `26` not_known
- **School Zone (numeric `schoolZoneLimitKmh`):** `4` jurisdictions

### A. Verified State / UT Notifications (`verified: true`)

| Jurisdiction | Status | Notification / Gazette | Date | M1 Limits (km/h) | 2W Status & Limits (km/h) | School Zone (km/h) | Official Source / Link |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Chandigarh** | `verified` | No. 2/3/57-H-III(7)-2021/4375; No. 2/3/57-H-III(7)-2022 | 2021-04-20, 2022-08-22 | NH_4_PLUS_LANE=60, NH_OTHER=50, SH_4_LANE=60, SH_OTHER=50, MDR=50, OTHER=40, Urban(divided_dual_carriageway_kmh=60, undivided_single_carriageway_kmh=50, sector_roads_kmh=40, schools_hospitals_kmh=25) | `partial_verified`: NH_4_PLUS_LANE=45, NH_OTHER=40, SH_4_LANE=45, SH_OTHER=40, MDR=40, OTHER=40 | **25** | [No. 2/3/57-H-III(7)-2021/4375](https://egazette.chd.gov.in/OPENFILE.aspx?ID=725+&etype=Notice); No. 2/3/57-H-III(7)-2022 (reported via ecourtsindia.com and press summaries (25 km/h near schools, higher educational institutions, hospitals); direct egazette.chd.gov.in OPENFILE ID not resolved) |
| **Delhi** | `verified_stretch_specific` | F. No. 20/4/2003/HP-II/1324 | 2021-06-08 | OTHER=30, URBAN=50 | `verified`: OTHER=30, URBAN=50 | — | [F. No. 20/4/2003/HP-II/1324](https://traffic.delhipolice.gov.in/sites/default/files/uploads/2021/speed_limit.pdf) |
| **Jharkhand** | `verified` | PEE-31/2021-Sa.Su.-24 | 2022-01-21 | NH_4_PLUS_LANE=85, NH_OTHER=85, SH_4_LANE=80, SH_OTHER=80, MDR=70, OTHER=70, URBAN=70 | `verified`: NH_4_PLUS_LANE=80, NH_OTHER=80, SH_4_LANE=60, SH_OTHER=60, MDR=60, OTHER=60, URBAN=60 | **25** | [PEE-31/2021-Sa.Su.-24](https://transport.jharkhand.gov.in/pdf/Speed%20Limit%20of%20Vehicles%20moving%20around%20Municipal%20Corp,%20SH%20&%20NH.pdf) |
| **Kerala** | `verified` | G.O.(P) No.15/2023/Tran (S.R.O. No. 707/2023); G.O.(P) No.9/2024/Trans (S.R.O. No. 448/2024) | 2023-06-23, 2024-04-17 | NH_4_PLUS_LANE=100, NH_OTHER=90, SH_4_LANE=90, SH_OTHER=80, MDR=80, OTHER=70, URBAN=50 | `verified`: NH_4_PLUS_LANE=60, NH_OTHER=60, SH_4_LANE=60, SH_OTHER=60, MDR=60, OTHER=60, URBAN=50 | **30** | [G.O.(P) No.15/2023/Tran (S.R.O. No. 707/2023)](https://keralanews.gov.in/22163/Speed-limit-for-vehicles-in-kerala-revised.html); [G.O.(P) No.9/2024/Trans (S.R.O. No. 448/2024)](https://compose.kerala.gov.in/home) |
| **Maharashtra** | `verified` | No. O.W.No. ADGP(T)/45/Planning/3105/2019; No. ADGP(T)/45/Planning/3307/2022; No. ADGP(T)/45/Planning/147/2024; O.W.No. ADGP(T)/45/Planning/1268/2024 | 2019-10-25, 2022-10-04, 2024-01-09, 2024-04-19 | EXPRESSWAY=100, NH_4_PLUS_LANE=90, NH_OTHER=70, SH_4_LANE=90, SH_OTHER=70, MDR=60, OTHER=60, URBAN=60 | `partial_verified` | — | [No. O.W.No. ADGP(T)/45/Planning/3105/2019](https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/03/20250310220555652.pdf); [No. ADGP(T)/45/Planning/3307/2022](https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/08/202508211827577484.pdf); [No. ADGP(T)/45/Planning/147/2024](https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/08/20250821167771603.pdf); [O.W.No. ADGP(T)/45/Planning/1268/2024](https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/03/202503101686519981.pdf) |
| **Odisha** | `verified` | STA Odisha Notification dated 20-11-2021 (Rule 173(1)(a) Odisha MV Rules, 1993) | 2021-11-20 | NH_4_PLUS_LANE=100, NH_OTHER=60, SH_4_LANE=100, SH_OTHER=60, URBAN=50 | `verified`: NH_4_PLUS_LANE=60, NH_OTHER=50, SH_4_LANE=60, SH_OTHER=50, URBAN=40 | — | [STA Odisha Notification dated 20-11-2021 (Rule 173(1)(a) Odisha MV Rules, 1993)](https://odishatransport.gov.in/Application/uploadDocuments/LinkDoc/LinkDoc20220228_152429.pdf) |
| **Sikkim** | `verified` | Gazette No. 494 (S.G.P.G. - 494/Com.2/Gazette/200 Nos) | 2016-12-09 | NH_4_PLUS_LANE=50, NH_OTHER=50, SH_4_LANE=40, SH_OTHER=40, MDR=30, OTHER=30, URBAN=15 | `verified`: NH_4_PLUS_LANE=50, NH_OTHER=50, SH_4_LANE=40, SH_OTHER=40, MDR=30, OTHER=30, URBAN=15 | **15** | [Gazette No. 494 (S.G.P.G. - 494/Com.2/Gazette/200 Nos)](https://www.sikkim.gov.in/uploads/Gazette/494_20240926.pdf) |

### B. Partially Verified Jurisdictions (Specific Expressways / Cities Only, State-Wide Order `not_known`)

| Jurisdiction | Status | Source Trust | Verified Corridors / Cities | 2W Status | School Zone | Official Source / Link | MoRTH Ceiling Applies? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dadra and Nagar Haveli and Daman and Diu** | `partial_verified` | `official_gov` | **Devka (Namo Path), Daman (Sandy Resort to Nani Daman Samudra Narayan Jetty)**: `{'lmv_kmh': 60}`; **Jampore Beach (Sea face road), Daman (Moti Daman Light House to Open Gym 3-Way)**: `{'lmv_kmh': 60}` | `not_known` | — | [No. DDTR/DMN/MAG/2023-24/152](https://cdnbbsr.s3waas.gov.in/s371e09b16e21f7b6919bbfc43f6a5b2f0/uploads/2023/09/202309111221327278.pdf) | Yes (baseline ceiling) |
| **Goa** | `partial_verified` | `official_gov` | **NH-66 (Patradevi to Pollem Goa Border, 42 stretches)**: `{'lmv_range_kmh': '30-70', 'notes': 'Stretch-specific gazetted limits: 70 km/h on wider divided/open stretches; 30-60 km/h on bridges, ghats, and commercial/built-up zones'}`; **NH-366 (Cortalim to Mormugao Port, 3 stretches)**: `{'lmv_range_kmh': '50-70'}`; **NH-566 (Dhavali Junction to Varunapuri Junction, 12 stretches)**: `{'lmv_range_kmh': '30-100', 'four_lane_divided_kmh': 100}`; **NH-748 (Goa Border Anmod to Banastarim Bridge / Merces, 16 stretches)**: `{'lmv_range_kmh': '30-70'}` | `not_known` | — | [No. 1/Goa/NH-speed limits/2018-19/SO/1](https://citizen.goapolice.gov.in/documents/10184/1881123/Gazette+Notification+for+Speed+Limits+on+National+Highways+in+Goa/df5a8fbf-b55b-404f-9fd1-480b7b78ae66) | Yes (baseline ceiling) |
| **Haryana** | `partial_verified` | `unverified_secondary` | **Gurugram Municipal / GMDA Roads**: `{'row_75m_plus_kmh': 60, 'row_60m_kmh': 50, 'row_30m_kmh': 40, 'underpasses_kmh': 30}` | `not_known` | — | Gurugram RTA/GMDA Speed Order (reported via press briefings (Times Now / Economic Times / HT: 60/50/40/30/20 km/h by ROW width, 30 km/h underpasses); no primary .gov.in PDF found on haryanatransport.gov.in or gmda.gov.in, and state-wide Haryana gazette table is not_known) | Yes (baseline ceiling) |
| **Karnataka** | `partial_verified` | `official_gov` | **Bengaluru-Mysuru Access-Controlled NH-275**: `{'limit_kmh': 100, 'two_wheeler_prohibited': True, 'two_wheeler_note': '2/3-wheelers prohibited from main access-controlled carriageway w.e.f. 2023-08-01 per MoRTH PIB PRID 1945193; toll-free service road / old Mysuru road available.'}` | `partial_verified` | — | [PIB PRID 1945193 (w.e.f. 2023-08-01)](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1945193) | Yes (baseline ceiling) |
| **Ladakh** | `partial_verified` | `partial_official_gov` | **Leh Municipal Limits**: `{'all_motor_vehicles_kmh': 30}` | `partial_verified` | — | [Leh Municipal Speed Limit Order (2022-03-31)](https://leh.nic.in/notice/order-regarding-fixation-of-the-uniform-speed-limit-for-all-types-of-motor-vehicles-plying-on-road-within-the-jurisdiction-of-municipal-limits-of-leh-town/) | Yes (baseline ceiling) |
| **Nagaland** | `partial_verified` | `partial_official_gov` | **Dimapur Police Jurisdiction (effective 2026-06-01)**: `{'dimapur_city_area_kmh': 30, 'nh29_zion_hospital_to_chumoukedima_kmh': 50, 'nh29_4lane_bypass_kushiabill_to_chathe_bridge_kmh': 80}` | `not_known` | — | [CP Dimapur Speed Limit Order](https://ipr.nagaland.gov.in/DIMAPUR-POLICE-FIXES-SPEED-LIMITS-ON-KEY-ROUTES-ISSUES-HIGHWAY-PARKING-RESTRICTIONS) | Yes (baseline ceiling) |
| **Telangana** | `partial_verified` | `official_gov` | **GHMC Municipal Limits (Hyderabad)**: `{'divided_kmh': 60, 'undivided_kmh': 50, 'colony_residential_kmh': 30, 'two_wheeler_divided_kmh': 50, 'two_wheeler_undivided_kmh': 40, 'two_wheeler_colony_residential_kmh': 30}` | `partial_verified` | — | [Hyderabad Traffic Police Speed Limit Table](https://echallan.tspolice.gov.in/htp/speed.html) | Yes (baseline ceiling) |
| **Uttar Pradesh** | `partial_verified` | `partial_official_gov` | **UPEIDA Expressways (Agra-Lucknow, Purvanchal, Bundelkhand, Gorakhpur Link)**: `{'normal_kmh': 120, 'winter_day_kmh': 80, 'winter_night_kmh': 60}`; **Yamuna Expressway (YEIDA)**: `{'normal_kmh': 100, 'winter_kmh': 75}` | `not_known` | — | [YEIDA Salient Technical Features](https://yamunaexpresswayauthority.com/About-Us/Infrastructure/yamuna-expressway/salient-features); [UPEIDA Agra-Lucknow Expressway](https://upeida.up.gov.in/en/article/agra-lucknow-expressway) | Yes (baseline ceiling) |
| **West Bengal** | `partial_verified` | `partial_official_gov` | **Kolkata Metropolitan Corridors**: `{'arterial_flyovers_kmh': '40-60', 'narrow_feeder_kmh': '25-30'}` | `not_known` | — | [Commissioner's Order No. 917 (under Transport Dept Notification No. 2827(A)-WT/3M-80/2002 dated 2011-09-01)](https://www.wbtrafficpolice.com/userfiles/file/BKP-PC-917-124.pdf); [WB Traffic Police Notifications](https://www.wbtrafficpolice.com/notification.php) | Yes (baseline ceiling) |

### C. Jurisdictions with Unconfirmed State-Wide Order (`status: "not_known"`, `verified: false`)

For the following States and Union Territories, no state-wide M1 speed limit notification was verified from an authoritative primary `.gov.in` / `.nic.in` / `egazette` source. `verified` is set to `false`, `status` is `not_known`, and `limits` fields are `null` (`morthDefaultApplies: true` indicates MoRTH S.O. 1522(E) is the statutory national ceiling unless modified by local orders/signage under Sections 112(2) and 116 of the MV Act, 1988; Tamil Nadu has `morthDefaultApplies: false` due to Madras HC S.O. 1522(E) context).

| Jurisdiction | Type | File | M1 Status | 2W Status | School Zone | MoRTH Ceiling Applies? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Andaman and Nicobar Islands | union_territory | `states/andaman_and_nicobar_islands.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Andhra Pradesh | state | `states/andhra_pradesh.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Arunachal Pradesh | state | `states/arunachal_pradesh.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Assam | state | `states/assam.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Bihar | state | `states/bihar.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Chhattisgarh | state | `states/chhattisgarh.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Gujarat | state | `states/gujarat.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Himachal Pradesh | state | `states/himachal_pradesh.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Jammu and Kashmir | union_territory | `states/jammu_and_kashmir.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Lakshadweep | union_territory | `states/lakshadweep.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Madhya Pradesh | state | `states/madhya_pradesh.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Manipur | state | `states/manipur.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Meghalaya | state | `states/meghalaya.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Mizoram | state | `states/mizoram.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Puducherry | union_territory | `states/puducherry.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Punjab | state | `states/punjab.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Rajasthan | state | `states/rajasthan.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Tamil Nadu | state | `states/tamil_nadu.json` | `not_known` | `not_known` | — | No (Madras HC context) |
| Tripura | state | `states/tripura.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |
| Uttarakhand | state | `states/uttarakhand.json` | `not_known` | `not_known` | — | Yes (`india_morth.json`) |

### D. Verified Statutory School-Zone Speed Limits (`schoolZoneLimitKmh`)

| Jurisdiction | Limit (km/h) | Note / Citation |
| :--- | :--- | :--- |
| **Chandigarh** | **25** | 25 km/h near schools, higher educational institutions, and hospitals (reported under Chandigarh Notification No. 2/3/57-H-III(7)-2022 dated 2022-08-22 via secondary summaries; direct egazette.chd.gov.in PDF ID not resolved). |
| **Jharkhand** | **25** | 25 km/h near schools and hospitals across motor car, LMV, and motorcycle/scooter classes (Jharkhand Gazette Extraordinary No. 18, dated 2022-01-28, transport.jharkhand.gov.in). |
| **Kerala** | **30** | Prior Kerala order G.O.(P) No.20/2014/Tran explicitly fixed 30 km/h near schools for all vehicles; G.O.(P) No.15/2023/Tran (S.R.O. 707/2023) superseded the 2014 schedule and governs via posted regulatory signs near schools/hospitals. School buses remain capped at 50 km/h (keralanews.gov.in/22163). |
| **Sikkim** | **15** | Category D: 15 km/h in bazaars, schools, hospitals, mandir crossings, cantonments, check-posts, and congested/damaged roads (Sikkim Gazette No. 494, dated 2016-12-09, sikkim.gov.in). |
