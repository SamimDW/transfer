"""Compile a Houston METRO service snapshot into small, local data files."""

import csv
import gzip
import io
import json
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from itertools import groupby, pairwise
from pathlib import Path
from zipfile import ZipFile

OUT = Path(__file__).resolve().parents[1] / "web"


def save(name, value):
    raw = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()
    data = gzip.compress(raw, compresslevel=7, mtime=0)
    (OUT / (name + ".bin")).write_bytes(data)
    print(name, len(data), flush=True)


def pos(lon, lat):
    # Local equirectangular grid, roughly 1.1 m per unit.
    return round((float(lon) + 95.4) * 86800), round((29.75 - float(lat)) * 100000)


def seconds(value):
    h, m, s = map(int, value.split(":"))
    return h * 3600 + m * 60 + s  # GTFS can extend past midnight.


def schedule(filename):
    archive = ZipFile(filename)

    def rows(name):
        with archive.open(name + ".txt") as file:
            yield from csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig"))

    info = next(rows("feed_info"))
    date = lambda d: datetime.strptime(d, "%Y%m%d").date()
    start, end = date(info["feed_start_date"]), date(info["feed_end_date"])
    rules = list(rows("calendar"))
    exceptions = list(rows("calendar_dates"))
    days = {}
    for i in range((end - start).days + 1):
        day = start + timedelta(days=i)
        weekday = (
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
        )[day.weekday()]
        active = {
            r["service_id"]
            for r in rules
            if r[weekday] == "1" and date(r["start_date"]) <= day <= date(r["end_date"])
        }
        for r in exceptions:
            if day == date(r["date"]):
                (active.add if r["exception_type"] == "1" else active.discard)(
                    r["service_id"]
                )
        days[day.isoformat()] = sorted(active)

    stops = {
        r["stop_id"]: [r["stop_name"], *pos(r["stop_lon"], r["stop_lat"])]
        for r in rows("stops")
    }
    routes = {
        r["route_id"]: [r["route_short_name"], r["route_long_name"], r["route_type"]]
        for r in rows("routes")
    }
    trips = {r["trip_id"]: r for r in rows("trips")}
    shapes = defaultdict(list)
    for r in rows("shapes"):
        shapes[r["shape_id"]].append(
            (
                int(r["shape_pt_sequence"]),
                float(r["shape_dist_traveled"]),
                *pos(r["shape_pt_lon"], r["shape_pt_lat"]),
            )
        )
    save(
        "lines",
        {
            k: [[round(dist * 10000), x, y] for _, dist, x, y in sorted(v)]
            for k, v in shapes.items()
        },
    )
    paths, path_ids, runs = [], {}, []
    offsets = {}

    def timing(times, origin):
        relative = tuple(x - origin for x in times)
        return offsets.setdefault(relative, len(offsets))

    seen = set()
    for key, group in groupby(rows("stop_times"), key=lambda r: r["trip_id"]):
        assert key not in seen, "Feed must group stop times by trip"
        seen.add(key)
        t = trips[key]
        ordered = sorted(group, key=lambda r: int(r["stop_sequence"]))
        # Timings are independent of geometry. Reuse repeated stopping patterns.
        pattern = (
            t["shape_id"],
            tuple(
                (
                    r["stop_id"],
                    round(float(r["shape_dist_traveled"] or 0) * 10000),
                    int(r["pickup_type"] or 0),
                    int(r["drop_off_type"] or 0),
                )
                for r in ordered
            ),
        )
        if pattern not in path_ids:
            path_ids[pattern] = len(paths)
            paths.append(pattern)
        arrival = [seconds(r["arrival_time"]) for r in ordered]
        departure = [seconds(r["departure_time"]) for r in ordered]
        assert all(0 <= a <= b for a, b in zip(arrival, departure))
        assert all(a <= b for a, b in zip(departure, arrival[1:]))

        runs.append(
            [
                key,
                t["service_id"],
                t["route_id"],
                t["trip_headsign"],
                path_ids[pattern],
                arrival[0],
                timing(arrival, arrival[0]),
                None if departure == arrival else timing(departure, arrival[0]),
            ]
        )
    assert seen == trips.keys()
    save(
        "schedule",
        {
            "version": info["feed_version"],
            "days": days,
            "stops": stops,
            "routes": routes,
            "paths": paths,
            "runs": runs,
            "times": list(offsets),
        },
    )
    print(
        len(stops),
        "stops",
        len(runs),
        "trips",
        len(paths),
        "paths",
        len(routes),
        "routes",
    )


def streets(road_file, water_file):
    import shapefile
    from shapely.geometry import LineString

    layers = [[], [], [], []]
    for is_water, source in [(False, road_file), (True, water_file)]:
        with shapefile.Reader(source) as reader:
            for item in reader.iterShapeRecords():
                record = item.record
                if is_water:
                    if record["AWATER"] < 20000:
                        continue
                    layer = 0
                elif record["MTFCC"] in ("S1100", "S1200"):
                    layer = 3
                elif record["MTFCC"] == "S1400":
                    layer = 1
                else:
                    continue
                pts = item.shape.points
                parts = [*item.shape.parts, len(pts)]
                for a, b in pairwise(parts):
                    if b - a < 2:
                        continue
                    line = LineString([pos(*p[:2]) for p in pts[a:b]]).simplify(
                        12, preserve_topology=False
                    )
                    if line.length < 80:
                        continue
                    level = 2 if layer == 1 and line.length > 2400 else layer
                    name = record["FULLNAME"] if level == 2 else ""
                    layers[level].append(
                        [
                            list(map(round, line.bounds)),
                            name,
                            [round(n) for xy in line.coords for n in xy],
                        ]
                    )
    save("streets", layers)


if __name__ == "__main__":
    schedule(sys.argv[1])
    if len(sys.argv) > 2:
        streets(*sys.argv[2:])
