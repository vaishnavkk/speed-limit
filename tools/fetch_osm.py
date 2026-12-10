"""Download Kerala NH/SH road ways (with geometry) from the Overpass API. Run on your own PC."""
import json
import pathlib
import urllib.parse
import urllib.request

QUERY = """[out:json][timeout:300];
area["ISO3166-2"="IN-KL"]->.kl;
way(area.kl)["highway"]["ref"~"^(NH|SH)"];
out tags geom;"""
URL = "https://overpass-api.de/api/interpreter"
OUT = pathlib.Path("data/raw/kerala_nh_sh.json")


def main():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    req = urllib.request.Request(URL, data=body, headers={"User-Agent": "kerala-speedlimit-app/0.1 (personal project)"})
    with urllib.request.urlopen(req, timeout=400) as r:
        raw = r.read()
    n = len(json.loads(raw)["elements"])
    if n == 0:
        raise SystemExit("0 ways returned: check the area filter (ISO3166-2 tag on Kerala relation).")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(raw)
    print(f"saved {n} ways to {OUT}")


if __name__ == "__main__":
    main()
