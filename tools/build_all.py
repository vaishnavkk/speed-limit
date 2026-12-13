"""Run the full OSM -> classify -> urban-flag pipeline."""
from pathlib import Path

import classify
import fetch_osm
import urban_flag


def main():
    raw_osm = Path("data/raw/kerala_nh_sh.json")
    if not raw_osm.exists():
        fetch_osm.main()
    else:
        print(f"using existing {raw_osm}")

    report = classify.build(str(raw_osm), "data/build")
    print(report)
    urban_flag.run()


if __name__ == "__main__":
    main()
