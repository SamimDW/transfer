# Transfer

**How late can the first bus run before you miss the next one?** Transfer compares direct rides and one-transfer journeys in Houston. It searches a fixed METRO timetable in your browser, then recomputes the fastest arrival for each departure with a delay you choose.

[Plan a trip](https://samimdawood.dev/assets/transfer/) · [Read the case study](https://samimdawood.dev/projects/transfer/) · [Explore the routing code](web/router.mjs)

[![Routes 2 and 75 from Bellaire through Mission Bend, drawn from the bundled schedule and map data](web/route.svg)](https://samimdawood.dev/assets/transfer/#from=74&to=7884&date=2026-12-28&mode=leave&leave=14%3A00&delay=3&buffer=2&trip=12051046-25)

Route and arrival data provided by permission of METRO*. [Sources and credits](#sources-and-credits)

## Try the two-minute connection

On Monday, December 28, 2026, the 2:21 PM bus from Bellaire Transit Center connects to Route 75 at Mission Bend. Allow two minutes to change buses. Open either row to replay the same departure.

| Delay on the first bus | Route 75 departure | Final arrival |
| --- | --- | --- |
| [2 minutes](https://samimdawood.dev/assets/transfer/#from=74&to=7884&date=2026-12-28&mode=leave&leave=14%3A00&delay=2&buffer=2&trip=12051046-25) | 3:14 PM | 3:38 PM |
| [3 minutes](https://samimdawood.dev/assets/transfer/#from=74&to=7884&date=2026-12-28&mode=leave&leave=14%3A00&delay=3&buffer=2&trip=12051046-25) | 4:18 PM | 4:43 PM |

The slider moves in whole minutes. The [regression test](tests/transfer.test.mjs) checks the exact boundary. At **2 minutes and 1 second**, the passenger misses the connection. The next bus leaves 64 minutes later and takes one minute longer.

- [Make a 3:40 PM deadline](https://samimdawood.dev/assets/transfer/#from=74&to=7884&date=2026-12-28&mode=arrive&leave=15%3A40&delay=5&buffer=2). With a five-minute delay, leaving at 2:05 PM preserves the 3:38 PM arrival.
- [Try a different transfer stop](https://samimdawood.dev/assets/transfer/#from=74&to=11025&date=2026-12-28&mode=leave&leave=14%3A00&delay=5&buffer=2&trip=12058937-30). On the 2:10 PM departure, compare **On time** with **+5 min delay**. Changing from Route 49 to Route 4 instead of Route 68 limits the arrival delay to two minutes.

## Run locally

Serve the included `web/` directory from the repository root with Python 3. No API key, package install or build step is required.

```sh
python3 -m http.server 4175 --bind 127.0.0.1 --directory web
```

Open [localhost on port 4175](http://127.0.0.1:4175/) in a browser that supports `DecompressionStream`. On Windows use `py` in place of `python3`.

## How the search works

The bundled snapshot covers **8,804 stops, 120 routes and 21,878 scheduled trips** from August 30, 2026 through January 9, 2027. All times use Houston local time. Check [METRO](https://www.ridemetro.org/) for current service. The delay is a simulation.

1. **Compile the feed.** The [Python compiler](scripts/compile.py) resolves the GTFS service calendar and date exceptions, deduplicates stop sequences and shapes, and stores shared arrival and departure offsets. It writes compressed data files that the browser can read locally.
2. **Index connections.** The [router](web/router.mjs) sorts connecting departures at each stop. A later express bus can pass an earlier local bus. A backward pass records the best remaining arrival at each position. A binary search then finds the first departure a rider can catch and looks up the fastest arrival from there. The index keeps an alternative on another run so reboarding the original bus cannot erase a delay.
3. **Compare outcomes.** The router solves each initial departure twice, on schedule and delayed. It can change the transfer stop or choose a direct ride. **Leave after** searches the next 90 minutes. **Arrive by** searches the preceding 24 hours and returns the latest departure that meets the deadline. Service from adjacent dates handles overnight trips.
4. **Replay the trip.** The [timeline](web/timeline.mjs) finds stop intervals and map segments by binary search. **Play route** follows the scheduled shape, pauses at stops and spreads the delay across the first ride. With reduced motion enabled, **Step route** advances one stop at a time.

Transfers require the same stop ID and the selected buffer. The simulation excludes walking between stops, through-service, fares, cancellations and real-time vehicle data. A search near the end of the snapshot can miss later trips. The [map](web/map.mjs) is illustrative, particularly outside Harris County. The schedule works independently of the map.

## Save and share a commute

Search by stop name, stop ID or route, such as `Bellaire TC`, `#74` or `route 75 Mission Bend`. **Find stops near me** requests location only when selected. It ranks up to 12 active stops within three miles on the device. Distances are straight-line estimates.

**Saved** keeps up to 32 trips in this browser. **Use today** reruns a search with the saved settings. **Share trip** includes the selected stops, date, time and comparison in the URL. **Add to calendar** exports an `.ics` file with the itinerary, simulation label when applicable and a link back to the trip.

After **Available offline** appears, the service worker can reopen the planner without a connection. It caches a fixed set of public files and prefers the network when connected. Clearing site data removes the offline copy and saved trips.

## Test and update the timetable

With Node.js 22 or newer, run the [test suite](tests/) from the repository root.

```sh
node --test tests/*.test.mjs
```

The tests cover the snapshot counts, pickup restrictions, missed connections, overtaking, overnight service, deadlines, map playback, calendar exports and offline cache consistency. Use LF line endings for files in `web/`. The cache fingerprint depends on their exact bytes.

<details>
<summary>Check a new feed or rebuild the map</summary>

Use Python 3.11 or newer. The [refresh script](scripts/refresh.py) stages a candidate feed and compares it with the installed timetable. Run it without flags to check for changes, or supply a local GTFS ZIP as its first argument.

```sh
python3 scripts/refresh.py
```

Use `python3 scripts/refresh.py --write` to install a validated timetable. The script checks feed dates, version, service days and stops. Review `schedule.bin` and `lines.bin` together. For a full rebuild, download the three archives linked below and run the following in a virtual environment.

```sh
python3 -m pip install -r requirements.txt
python3 scripts/compile.py houston.zip tl_2025_48201_roads.zip tl_2025_48201_areawater.zip
python3 scripts/preview.py
```

The compiler expects the Houston feed format, including grouped stop times, shape distances and a service calendar. Check the examples, shared URLs, trip IDs and expected counts against the new feed. After changing cached files, run `node tests/offline.test.mjs --update`, then rerun the suite. Publish the complete `web/` directory together.

</details>

## Sources and credits

- [METRO agency portal](https://api-portal.ridemetro.org/) · [Published GTFS feed](https://metro.resourcespace.com/pages/download.php?ref=4835&ext=zip). The snapshot uses `August2026IVOMS_20261120` with SHA-256 `8e324c60a0f420f6dd6759c8f3e7acf53b93adf28db2aee7cedae2de283917ad`.
- U.S. Census Bureau TIGER/Line 2025 [Harris County roads](https://www2.census.gov/geo/tiger/TIGER2025/ROADS/tl_2025_48201_roads.zip) and [area water](https://www2.census.gov/geo/tiger/TIGER2025/AREAWATER/tl_2025_48201_areawater.zip).
- [Roboto](web/roboto-license.txt) and [Material Symbols Rounded](web/material-symbols-license.txt) are hosted locally. The symbols use an SVG sprite.

\* METRO is the registered trademark of the Metropolitan Transit Authority of Harris County, Texas. All rights reserved.
