# Indian Road Speed Limit Rules (LMV / M1) — Official Sources & Citations

This directory contains an open, verified catalog of official Indian road speed limits for **LMV / M1** passenger vehicles (motor vehicles for carriage of passengers comprising not more than 8 seats in addition to the driver's seat).

**Accuracy Policy:** No official notification is invented or guessed. Where a state-wide or UT-wide statutory order could not be verified from an official/gazette/government primary source, `verified` is set to `false` and `status` is set to `not_known` (or `partial_verified` where only specific expressways or city corridors are verified).

---

## 1. National Baseline (MoRTH)

| Notification | Date | Legal Basis | M1 Speed Limits (km/h) | Official Source | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **S.O. 1522(E)** (superseding S.O. 1997(E) dated 2014-08-05) | 2018-04-06 | Proviso to Sec. 112(1), Motor Vehicles Act, 1988 | Expressway: **120**; 4+ lane divided: **100**; Municipal limits: **70**; Other roads: **70** (5% tolerance under Sec. 183) | [PIB PRID 1539260](https://pib.gov.in/PressReleasePage.aspx?PRID=1539260) / [eGazette](https://egazette.gov.in) | `verified` |
| **G.S.R. 290(E)** | 2015-04-15 | Central Motor Vehicles Rules (CMVR), 1989 | Mandates speed-limiting devices (governors) on specified transport vehicles (does not lower non-transport M1 ceilings below S.O. 1522(E)) | [eGazette](https://egazette.gov.in) | `verified` (transport-vehicle governor rule) |

> **Note on Judicial & State Precedence:** Under Section 112(2) of the Motor Vehicles Act, 1988, State Governments and local authorities may notify lower speed limits, and physical road signs under Section 116 override general ceilings. Additionally, in September 2021 the Madras High Court quashed S.O. 1522(E) directing reversion to S.O. 1997(E) (2014: 100 km/h M1 ceiling); the Central Government appealed to the Supreme Court in February 2022.

---

## 2. States & Union Territories Summary

- **Total Jurisdictions:** 36 (28 States + 8 Union Territories)
- **Verified State/UT-Wide (or Stretch-Specific Gazette):** 6
- **Partially Verified (Specific Expressways / Cities Only):** 7
- **State Order Not Known (`not_known`):** 23

### A. Verified State / UT Notifications (`verified: true`)

| Jurisdiction | Status | Notification / Gazette | Date | M1 Limits (km/h) | Source / Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Assam** | `verified` | TMV.47/2021/Vol.-IV/136 | 2022-06-02 | NH_4_PLUS_LANE=100, NH_OTHER=80, SH_4_LANE=100, SH_OTHER=80, MDR=80, OTHER=80, URBAN=60 | verified from regulatory compliance reproductions (Simpliance / TeamLease RegTech) under Section 112(2) MV Act and Rule 95 Assam MV Rules, 2003 |
| **Chandigarh** | `verified` | No. 2/3/57-H-III(7)-2021/4375; No. 2/3/57-H-III(7)-2022 | 2021-04-20, 2022-08-01 | NH_4_PLUS_LANE=60, NH_OTHER=50, SH_4_LANE=60, SH_OTHER=50, MDR=50, OTHER=40 (Urban: 60 dual-carriageway divided / 50 single-carriageway / 40 sector / 25 school-hospital) | [Link](https://egazette.chd.gov.in); [Link](https://egazette.chd.gov.in) |
| **Delhi** | `verified_stretch_specific` | F. No. 20/4/2003/HP-II/1324 | 2021-06-08 | Corridors: 70 / 60 / 50; Flyover loops: 40; Minor/residential/service: 30 | [Link](https://traffic.delhipolice.gov.in/) |
| **Kerala** | `verified` | G.O.(P) No.15/2023/Tran (S.R.O. 707/2023); G.O.(P) No.9/2024/Trans (S.R.O. 448/2024) | 2023-06-23, 2024-04-17 | NH_4_PLUS_LANE=100, NH_OTHER=90, SH_4_LANE=90, SH_OTHER=80, MDR=80, OTHER=70, URBAN=50 | [Link](https://www.scribd.com/document/736032199/Speed-Limit); [Link](https://www.scribd.com/document/943356401/1577) |
| **Odisha** | `verified` | STA Odisha Notification dated 20-11-2021 (Rule 173(1)(a) Odisha MV Rules, 1993) | 2021-11-20 | NH_4_PLUS_LANE=100, NH_OTHER=60, SH_4_LANE=100, SH_OTHER=60, URBAN=50 | [Link](https://odishatransport.gov.in/) |
| **Sikkim** | `verified` | Gazette No. 494 (S.G.P.G. - 494/Com.2/Gazette/200 Nos) | 2016-12-09 | NH_4_PLUS_LANE=50, NH_OTHER=50, SH_4_LANE=40, SH_OTHER=40, MDR=30, OTHER=30, URBAN=15 | [Link](https://www.sikkim.gov.in/) |

### B. Partially Verified Jurisdictions (Specific Expressways / Cities Only, State-Wide Order `not_known`)

| Jurisdiction | Status | Verified Corridors / Cities | Notification / Source | MoRTH Ceiling Applies? |
| :--- | :--- | :--- | :--- | :--- |
| **Haryana** | `partial_verified` | Gurugram Municipal / GMDA Roads: {'row_75m_plus_kmh': 60, 'row_60m_kmh': 50, 'row_30m_kmh': 40, 'underpasses_kmh': 30} | GMDA / RTA Gurugram Speed Limit Notification by Road Right-of-Way (ROW) Width | Yes (baseline ceiling) |
| **Karnataka** | `partial_verified` | Bengaluru-Mysuru Access-Controlled NH-275: {'limit_kmh': 100, 'fir_threshold_kmh': 130} | NHAI / Karnataka Traffic Police Speed Limit Classification for Bengaluru-Mysuru Access-Controlled Highway (NH-275) | Yes (baseline ceiling) |
| **Maharashtra** | `partial_verified` | Samruddhi Mahamarg (Nagpur-Mumbai Expressway): {'plain_kmh': 120, 'ghat_tunnel_kmh': 100}; Mumbai-Pune Expressway (Yashwantrao Chavan Expressway): {'plain_kmh': 100, 'ghat_kmh': 60}; Atal Setu (Mumbai Trans Harbour Link - MTHL): {'main_kmh': 100, 'ramps_kmh': 40} | ADGP (Traffic), Maharashtra Notification for Samruddhi Mahamarg dated 2022-10-04 ([Link](https://www.maharashtra.gov.in/)); ADGP (Traffic), Maharashtra Revised Order for Mumbai-Pune Expressway (2024) ([Link](https://www.maharashtra.gov.in/)); Mumbai Police / Traffic Department Notification for Atal Setu (MTHL) dated January 2024 ([Link](https://www.maharashtra.gov.in/)) | Yes (baseline ceiling) |
| **Tamil Nadu** | `partial_verified` | Greater Chennai Traffic Police City Limits: {'lmv_city_kmh': 60, 'residential_interior_kmh': 30} | Greater Chennai Traffic Police (GCTP) Speed Limit Revision effective 2023-11-04; Madras High Court Judgment (Sept 2021) & Tamil Nadu Transport Policy (2023) | No (rejected / Madras HC context) |
| **Telangana** | `partial_verified` | Nehru Outer Ring Road (Hyderabad ORR): {'lanes_1_2_max_kmh': 120, 'lanes_1_2_min_kmh': 80, 'lanes_3_4_max_kmh': 80, 'lanes_3_4_min_kmh': 40}; PVNR Expressway (Hyderabad): {'limit_kmh': 80}; GHMC Municipal Limits (Hyderabad): {'divided_kmh': 60, 'undivided_kmh': 50, 'colony_residential_kmh': 30} | Hyderabad Outer Ring Road (Nehru ORR) Lane-Wise Speed Limit Revision (HMDA / Cyberabad & Rachakonda Traffic Police); Government of Telangana / Telangana Police GHMC Urban Speed Limits & PVNR Expressway Notification ([Link](https://tspolice.gov.in/)) | Yes (baseline ceiling) |
| **Uttar Pradesh** | `partial_verified` | UPEIDA Expressways (Agra-Lucknow, Purvanchal, Bundelkhand, Gorakhpur Link): {'normal_kmh': 120, 'winter_day_kmh': 80, 'winter_night_kmh': 60}; Yamuna Expressway (YEIDA): {'normal_kmh': 100, 'winter_kmh': 75} | UPEIDA Expressway Speed Limit Guidelines & Winter Fog Orders (Agra-Lucknow, Purvanchal, Bundelkhand); YEIDA Yamuna Expressway Speed Limit Orders | Yes (baseline ceiling) |
| **West Bengal** | `partial_verified` | Kolkata Metropolitan Corridors: {'arterial_flyovers_kmh': '40-60', 'narrow_feeder_kmh': '25-30'} | Kolkata Traffic Police & West Bengal Traffic Police Corridor Speed Notifications ([Link](https://wbtrafficpolice.com/)) | Yes (baseline ceiling) |

### C. Jurisdictions with Unconfirmed State-Wide Order (`status: "not_known"`, `verified: false`)

For the following 23 States and Union Territories, no state-wide M1 speed limit notification was verified from a primary official/gazette source during this research. `verified` is set to `false`, `status` is `not_known`, and `limits` fields are `null` (`morthDefaultApplies: true` indicates MoRTH S.O. 1522(E) is the statutory national ceiling unless modified by local orders/signage under Sections 112(2) and 116 of the MV Act, 1988):

| Jurisdiction | Type | File | Status | MoRTH Ceiling Applies? |
| :--- | :--- | :--- | :--- | :--- |
| Andaman and Nicobar Islands | union_territory | `states/andaman_and_nicobar_islands.json` | `not_known` | Yes (`india_morth.json`) |
| Andhra Pradesh | state | `states/andhra_pradesh.json` | `not_known` | Yes (`india_morth.json`) |
| Arunachal Pradesh | state | `states/arunachal_pradesh.json` | `not_known` | Yes (`india_morth.json`) |
| Bihar | state | `states/bihar.json` | `not_known` | Yes (`india_morth.json`) |
| Chhattisgarh | state | `states/chhattisgarh.json` | `not_known` | Yes (`india_morth.json`) |
| Dadra and Nagar Haveli and Daman and Diu | union_territory | `states/dadra_and_nagar_haveli_and_daman_and_diu.json` | `not_known` | Yes (`india_morth.json`) |
| Goa | state | `states/goa.json` | `not_known` | Yes (`india_morth.json`) |
| Gujarat | state | `states/gujarat.json` | `not_known` (PT/2019/11/MVD/102014/165/KH primary PDF unconfirmed) | Yes (`india_morth.json`) |
| Himachal Pradesh | state | `states/himachal_pradesh.json` | `not_known` | Yes (`india_morth.json`) |
| Jammu and Kashmir | union_territory | `states/jammu_and_kashmir.json` | `not_known` | Yes (`india_morth.json`) |
| Jharkhand | state | `states/jharkhand.json` | `not_known` | Yes (`india_morth.json`) |
| Ladakh | union_territory | `states/ladakh.json` | `not_known` | Yes (`india_morth.json`) |
| Lakshadweep | union_territory | `states/lakshadweep.json` | `not_known` | Yes (`india_morth.json`) |
| Madhya Pradesh | state | `states/madhya_pradesh.json` | `not_known` | Yes (`india_morth.json`) |
| Manipur | state | `states/manipur.json` | `not_known` | Yes (`india_morth.json`) |
| Meghalaya | state | `states/meghalaya.json` | `not_known` | Yes (`india_morth.json`) |
| Mizoram | state | `states/mizoram.json` | `not_known` | Yes (`india_morth.json`) |
| Nagaland | state | `states/nagaland.json` | `not_known` | Yes (`india_morth.json`) |
| Puducherry | union_territory | `states/puducherry.json` | `not_known` | Yes (`india_morth.json`) |
| Punjab | state | `states/punjab.json` | `not_known` | Yes (`india_morth.json`) |
| Rajasthan | state | `states/rajasthan.json` | `not_known` | Yes (`india_morth.json`) |
| Tripura | state | `states/tripura.json` | `not_known` | Yes (`india_morth.json`) |
| Uttarakhand | state | `states/uttarakhand.json` | `not_known` | Yes (`india_morth.json`) |
