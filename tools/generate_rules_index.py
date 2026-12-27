"""Regenerate database/rules/index.json and database/rules/SOURCES.md from rule JSON files."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RULES_DIR = REPO_ROOT / "database" / "rules"


def _format_limits(limits: dict[str, Any] | None) -> str:
    if not limits:
        return "—"
    parts = [f"{k}={v}" for k, v in limits.items() if v is not None]
    return ", ".join(parts) if parts else "—"


def _format_sources_links(sources: list[dict[str, Any]]) -> str:
    if not sources:
        return "—"
    items = []
    for s in sources:
        label = s.get("notificationNumber") or s.get("title") or "Source"
        url = s.get("url")
        if url:
            items.append(f"[{label}]({url})")
        else:
            status = s.get("status")
            items.append(f"{label} ({status})" if status else str(label))
    return "; ".join(items)


def build_rules_index(rules_dir: Path = DEFAULT_RULES_DIR) -> tuple[dict[str, Any], str]:
    """Read india_morth.json + states/*.json and build (index_dict, sources_markdown)."""
    morth_path = rules_dir / "india_morth.json"
    morth = json.loads(morth_path.read_text(encoding="utf-8"))

    state_files = sorted((rules_dir / "states").glob("*.json"))
    states = [json.loads(p.read_text(encoding="utf-8")) for p in state_files]
    states.sort(key=lambda d: d.get("jurisdiction", ""))

    verified_count = sum(1 for s in states if s.get("verified") is True)
    partial_count = sum(1 for s in states if not s.get("verified") and s.get("status") == "partial_verified")
    morth_default_count = sum(1 for s in states if not s.get("verified") and s.get("status") == "morth_default")
    not_known_count = sum(
        1
        for s in states
        if not s.get("verified") and s.get("status") not in ("partial_verified", "morth_default")
    )

    tw_counter = Counter(s.get("twoWheelerStatus") or "not_known" for s in states)
    two_wheeler_counts = {
        "verified": int(tw_counter.get("verified", 0)),
        "partial_verified": int(tw_counter.get("partial_verified", 0)),
        "morth_default": int(tw_counter.get("morth_default", 0)),
        "not_known": int(tw_counter.get("not_known", 0)),
    }
    school_zone_numeric_count = sum(1 for s in states if s.get("schoolZoneLimitKmh") is not None)

    jurisdictions = []
    for s in states:
        slug = s.get("slug")
        jurisdictions.append(
            {
                "jurisdiction": s.get("jurisdiction"),
                "slug": slug,
                "type": s.get("type"),
                "file": f"states/{slug}.json",
                "vehicleClass": s.get("vehicleClass", "LMV_M1"),
                "verified": bool(s.get("verified", False)),
                "status": s.get("status", "not_known"),
                "morthDefaultApplies": bool(s.get("morthDefaultApplies", True)),
                "sourceTrust": s.get("sourceTrust"),
                "limits": s.get("limits") or {},
                "twoWheelerStatus": s.get("twoWheelerStatus", "not_known"),
                "twoWheelerLimits": s.get("twoWheelerLimits") or {},
                "schoolZoneLimitKmh": s.get("schoolZoneLimitKmh"),
                "schoolZoneNote": s.get("schoolZoneNote"),
                "specialCorridors": s.get("specialCorridors"),
                "sources": s.get("sources") or [],
            }
        )

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    index_data = {
        "schemaVersion": "1.1.0",
        "vehicleClass": "LMV_M1",
        "vehicleClassDefinition": "M1 category: motor vehicles used for carriage of passengers comprising not more than 8 seats in addition to driver's seat (cars, SUVs, jeeps, taxis).",
        "generatedDate": today,
        "nationalBaseline": {
            "file": "india_morth.json",
            "jurisdiction": morth.get("jurisdiction"),
            "verified": bool(morth.get("verified", False)),
            "status": morth.get("status", "verified"),
            "sourceTrust": morth.get("sourceTrust"),
            "limits": morth.get("limits") or {},
            "twoWheelerStatus": morth.get("twoWheelerStatus", "not_known"),
            "twoWheelerLimits": morth.get("twoWheelerLimits") or {},
            "schoolZoneLimitKmh": morth.get("schoolZoneLimitKmh"),
            "schoolZoneNote": morth.get("schoolZoneNote"),
            "sources": morth.get("sources") or [],
        },
        "summary": {
            "totalStatesAndUTs": len(states),
            "verifiedStateWideOrCityWide": verified_count,
            "partialVerifiedCorridorsOnly": partial_count,
            "morthNationalDefault": morth_default_count,
            "notKnownStateOrder": not_known_count,
            "twoWheelerCounts": two_wheeler_counts,
            "schoolZoneNumericCount": school_zone_numeric_count,
        },
        "jurisdictions": jurisdictions,
    }

    lines = [
        "# Indian Road Speed Limit Rules (LMV / M1 & Two-Wheelers) — Official Sources & Citations",
        "",
        "This directory contains an open, verified catalog of official Indian road speed limits for **LMV / M1** passenger vehicles (not more than 8 seats in addition to the driver's seat), **Two-Wheelers (2W / Motorcycle)**, and statutory **School Zone** speed limits.",
        "",
        "**Accuracy Policy:** No official notification is invented or guessed. Where a state-wide or UT-wide statutory order could not be verified from an official `.gov.in` / `.nic.in` / `egazette` / `pib.gov.in` / `sansad.in` primary source, `verified` is set to `false` and `status` is set to `not_known` (or `partial_verified` where only specific expressways or city corridors are verified). The same strict policy applies to `twoWheelerStatus` / `twoWheelerLimits` and `schoolZoneLimitKmh`.",
        "",
        "---",
        "",
        "## 1. National Baseline (MoRTH)",
        "",
        "| Notification | Date | Legal Basis | M1 Speed Limits (km/h) | 2W Speed Limits (km/h) | School Zone | Official Source | Status |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
        f"| **S.O. 1522(E)** (superseding S.O. 1997(E) dated 2014-08-05) | 2018-04-06 | Proviso to Sec. 112(1), Motor Vehicles Act, 1988 | {_format_limits(morth.get('limits'))} | {_format_limits(morth.get('twoWheelerLimits'))} | `{morth.get('schoolZoneLimitKmh') if morth.get('schoolZoneLimitKmh') is not None else 'not specified'}` | [PIB PRID 1539335](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1539335) / [Rajya Sabha UQ 418 PDF](https://sansad.in/getFile/annex/271/AU418_BJUyqC.pdf?source=pqars) / [eGazette](https://egazette.gov.in) | `{morth.get('status')}` (`{morth.get('sourceTrust')}`) |",
        "| **G.S.R. 290(E)** | 2015-04-15 | Central Motor Vehicles Rules (CMVR), 1989 | Mandates speed-limiting devices (governors) on specified transport vehicles (does not lower non-transport M1 ceilings below S.O. 1522(E)) | — | — | [eGazette](https://egazette.gov.in) | `verified` (transport-vehicle governor rule) |",
        "",
        f"> **School-Zone Note (MoRTH):** {morth.get('schoolZoneNote') or 'No national statutory school-zone limit specified.'}",
        "> **Note on Judicial & State Precedence:** Under Section 112(2) of the Motor Vehicles Act, 1988, State Governments and local authorities may notify lower speed limits, and physical road signs under Section 116 override general ceilings. Additionally, in September 2021 the Madras High Court quashed S.O. 1522(E) directing reversion to S.O. 1997(E) (2014: 100 km/h M1 ceiling); the Central Government appealed to the Supreme Court in February 2022.",
        "",
        "---",
        "",
        "## 2. States & Union Territories Summary",
        "",
        f"- **Total Jurisdictions:** {len(states)} (28 States + 8 Union Territories)",
        f"- **M1 Verified State/UT-Wide (or Stretch-Specific Gazette):** {verified_count}",
        f"- **M1 Partially Verified (Corridors + MoRTH):** {partial_count}",
        f"- **M1 MoRTH National Default (`morth_default`):** {morth_default_count}",
        f"- **M1 State Order Not Known (`not_known`):** {not_known_count}",
        f"- **Two-Wheeler (`twoWheelerStatus`):** `{two_wheeler_counts['verified']}` verified, `{two_wheeler_counts['partial_verified']}` partial_verified, `{two_wheeler_counts['morth_default']}` morth_default, `{two_wheeler_counts['not_known']}` not_known",
        f"- **School Zone (numeric `schoolZoneLimitKmh`):** `{school_zone_numeric_count}` jurisdictions",
        "",
        "### A. Verified State / UT Notifications (`verified: true`)",
        "",
        "| Jurisdiction | Status | Notification / Gazette | Date | M1 Limits (km/h) | 2W Status & Limits (km/h) | School Zone (km/h) | Official Source / Link |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ]

    for s in states:
        if not s.get("verified"):
            continue
        sources = s.get("sources") or []
        notif = "; ".join(str(src.get("notificationNumber") or src.get("title") or "") for src in sources) or "—"
        dates = ", ".join(str(src.get("date")) for src in sources if src.get("date")) or "—"
        m1_str = _format_limits(s.get("limits"))
        if s.get("urbanLimitsByDivided"):
            ubd = s["urbanLimitsByDivided"]
            m1_str += f", Urban({', '.join(f'{k}={v}' for k, v in ubd.items())})"
        tw_status = s.get("twoWheelerStatus", "not_known")
        tw_str = f"`{tw_status}`"
        tw_lim = _format_limits(s.get("twoWheelerLimits"))
        if tw_lim != "—":
            tw_str += f": {tw_lim}"
        sz = s.get("schoolZoneLimitKmh")
        sz_str = f"**{sz}**" if sz is not None else "—"
        lines.append(
            f"| **{s['jurisdiction']}** | `{s.get('status')}` | {notif} | {dates} | {m1_str} | {tw_str} | {sz_str} | {_format_sources_links(sources)} |"
        )

    lines.extend([
        "",
        "### B. Partially Verified Jurisdictions (Specific Expressways / Cities Only, State-Wide Order `not_known`)",
        "",
        "| Jurisdiction | Status | Source Trust | Verified Corridors / Cities | 2W Status | School Zone | Official Source / Link | MoRTH Ceiling Applies? |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ])

    for s in states:
        if s.get("verified") or s.get("status") != "partial_verified":
            continue
        sc = s.get("specialCorridors") or {}
        corridors = "; ".join(f"**{k}**: `{v}`" for k, v in sc.items()) if sc else "—"
        tw_status = s.get("twoWheelerStatus", "not_known")
        sz = s.get("schoolZoneLimitKmh")
        sz_str = f"**{sz}**" if sz is not None else "—"
        morth_str = "Yes (baseline ceiling)" if s.get("morthDefaultApplies", True) else "No"
        lines.append(
            f"| **{s['jurisdiction']}** | `{s.get('status')}` | `{s.get('sourceTrust')}` | {corridors} | `{tw_status}` | {sz_str} | {_format_sources_links(s.get('sources') or [])} | {morth_str} |"
        )

    lines.extend([
        "",
        "### C. Jurisdictions Under MoRTH National Default (`status: \"morth_default\"`, `verified: false`)",
        "",
        "For the following States and Union Territories, no separate state-wide Section 112(2) Gazette override was found; Central **MoRTH S.O. 1522(E)** (M1: `120/100/70`, 2W: `80/60`) and **MV Driving Regulations, 2017 Reg. 16(5)** (School Zone: `25 km/h`) legally govern unless lower Section 116 signs are posted.",
        "",
        "| Jurisdiction | Type | File | M1 Status | 2W Status | School Zone | MoRTH Ceiling Applies? |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ])

    for s in states:
        if s.get("verified") or s.get("status") == "partial_verified":
            continue
        slug = s.get("slug")
        st_status = s.get("status", "morth_default")
        tw_status = s.get("twoWheelerStatus", "morth_default")
        sz = s.get("schoolZoneLimitKmh")
        sz_str = f"**{sz}**" if sz is not None else "—"
        morth_str = "Yes (`india_morth.json`)" if s.get("morthDefaultApplies", True) else "No"
        lines.append(
            f"| {s['jurisdiction']} | {s.get('type')} | `states/{slug}.json` | `{st_status}` | `{tw_status}` | {sz_str} | {morth_str} |"
        )

    lines.extend([
        "",
        "### D. Verified Statutory School-Zone Speed Limits (`schoolZoneLimitKmh`)",
        "",
        "| Jurisdiction | Limit (km/h) | Note / Citation |",
        "| :--- | :--- | :--- |",
    ])
    for s in states:
        sz = s.get("schoolZoneLimitKmh")
        if sz is None:
            continue
        note = (s.get("schoolZoneNote") or "").replace("\n", " ").strip()
        lines.append(f"| **{s['jurisdiction']}** | **{sz}** | {note} |")

    markdown = "\n".join(lines) + "\n"
    return index_data, markdown


def main() -> None:
    index_data, sources_md = build_rules_index(DEFAULT_RULES_DIR)
    (DEFAULT_RULES_DIR / "index.json").write_text(
        json.dumps(index_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (DEFAULT_RULES_DIR / "SOURCES.md").write_text(sources_md, encoding="utf-8")
    print(
        f"Updated rules index & SOURCES.md: {index_data['summary']['totalStatesAndUTs']} jurisdictions, "
        f"2W={index_data['summary']['twoWheelerCounts']}, "
        f"schoolZoneNumericCount={index_data['summary']['schoolZoneNumericCount']}"
    )


if __name__ == "__main__":
    main()
