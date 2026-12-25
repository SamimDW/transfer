# Transfer

Find the Houston departure that still gets you there on time when your first bus runs late. Explore 8,804 stops and 21,878 scheduled trips in your browser. Delays are simulated using a fixed timetable.

[Plan a trip](https://samimdawood.dev/assets/transfer/) · [Read the case study](https://samimdawood.dev/projects/transfer/)

<img src="web/route.svg" width="780" alt="Route 2 from Bellaire and Route 75 from Mission Bend">

Route and arrival data provided by permission of METRO*. [Data sources and credits](#sources)

## Run locally

Serve the `web/` directory from the repository root. No API keys, build or dependency installation is needed.

```sh
python3 -m http.server 4175 --bind 127.0.0.1 --directory web
```

Open [Transfer](http://127.0.0.1:4175/) in a current browser. Only files inside `web/` are needed for static hosting.

## What happens if I miss my connection?

Use the delay slider to compare direct routes and journeys with one transfer. The interface follows Material 3 Expressive and respects reduced motion.

The **Change at Mission Bend** example leaves Bellaire Transit Center after 2 PM on Monday, December 28, 2026. With two minutes to change at Mission Bend, the 2:21 PM bus can run two minutes late and catch the 3:14 PM connection. One second beyond that threshold pushes the next departure to 4:18 PM. The ride is a minute longer too, so arrival changes by 65 minutes. For this scenario, leaving on the 2:05 PM bus keeps the earlier arrival.

## Plan a commute

- Choose **Now** for the next whole minute in Houston, **Leave after** for the next 90 minutes of departures or **Arrive by** for a deadline. For a deadline the planner searches the preceding 24 hours and picks the latest departure that still arrives on time after the simulated delay. A −1 or +1 marks a different calendar day.
- In **Examples**, try **Make a 3:40 PM deadline**. At a two-minute delay the 2:21 PM bus works. At five minutes the last feasible departure is 2:05 PM.
- In a stop picker, **Find stops near me** uses your device location only when requested. It lists up to 12 active stops within three miles using straight-line distance. Verify the boarding direction. Walking time is excluded.
- Use the bookmark next to **Plan a trip**. **Saved** holds up to 32 trips in this browser. Choose **Use today** to rerun the search with the same stops, time and settings. Opening the original keeps its date and chosen departure.
- Expand a departure to see intermediate stops or select **Add to calendar**. Open the downloaded `.ics` file in a calendar app. The file contains the displayed itinerary in Houston time converted to UTC, the transfer and a share link. Delayed itineraries carry a simulation label. Check [METRO](https://www.ridemetro.org/) for current service changes.

When **Available offline** appears, you can reopen the app in this browser without a connection. The service worker caches a fixed set of public files under this app’s path. It prefers the network when connected. Clearing site data removes the offline copy.

If you change a file in the offline set, run `node tests/offline.test.mjs --update` before publishing. The test checks the release fingerprint and the list of client modules.

## Try a reroute

1. Open **Examples** and choose **Switch transfer stops on the 2:10 PM trip**.
2. Select **On time**. Route 49 connects to Route 68 at West Loop Transit Center and arrives at Texas Medical Center at 2:44 PM.
3. Select **+5 min delay**. The fastest trip now changes to Route 4 at Beechnut Street and West Loop South. It arrives at 2:46 PM, two minutes later than scheduled.
4. Choose **View on map**. The map caption takes you back to the itinerary. **Share trip** copies a link with the search, sort order, expanded departure and selected comparison.

Search by stop name, stop ID or route number. Try `Bellaire TC`, `#74` or `route 75 Mission Bend`. The arrow keys move between results. Press Enter to select one.

## Replay a trip

Use **Play route** on the map to follow the selected itinerary. Pause, drag the progress bar or use the arrow keys to inspect the route. The striped section marks the transfer wait. **Skip to arrival** jumps to the destination. **Reset simulation** closes playback. With reduced motion enabled, **Step route** starts at the boarding stop and **Next stop** advances one stop at a time. The departure from the transfer stop gets a separate step.

The clock shows simulated Houston time. Each ride plays in 3 to 8.5 seconds, and a transfer wait takes 1.4 to 3.2 seconds. These display lengths do not represent actual travel durations. The marker follows the route shape between scheduled stops and stays put during scheduled dwell times. We spread the selected delay proportionally across the first ride because its exact location is unknown.

The dot on the delay slider marks the first whole minute that breaks the original fastest connection. In the Mission Bend example, try two minutes and then three.

## How it works

- Compile the static GTFS calendar and exceptions into active service IDs for each date. Deduplicate shape and stop sequences, then store shared timing offsets from the first stop. Compressed JSON is shipped as binary files and decompressed locally with DecompressionStream.
- Take first departures in the half-open 90-minute search window. For routes serving the destination, build a per-stop departure index with the best remaining arrival at each position. Binary search for the first feasible departure and look up the best arrival in that suffix. Faster services can overtake earlier services.
- Solve twice for each first departure, once on time and once with the delay. Compare their arrival times even if they use different transfer stops or one is direct. On ties, prefer a later initial departure. Direct rides also receive the selected delay. Keep a second choice on a different run so passengers cannot reset a delay by boarding the same trip again.
- Include overlapping service from adjacent dates inside the snapshot. Connecting departures must be within 24 hours of the search time. The simulation excludes cancellations, fares, walking links, cross-stop transfers, through-service and live predictions.
- Draw the route using GTFS shape distances over simplified public Harris County streets and water features. Map lines are illustrative, especially beyond Harris County. The timetable remains usable if the map fails.
- Move an independent vehicle marker over the map. Each animation frame looks up the active stop interval and shape segment by binary search. The map redraws on camera or route changes and when the data arrives.

## Reproduction and checks

Run `node --test tests/*.test.mjs` from the repository root with Node.js 22 or newer. Tests check service exceptions, the delay cutoff, forbidden pickup, overnight departures, stop and route search, same-run transfers, overtaking services, rerouting, shared comparisons and the snapshot itself. Replay checks cover all stop positions in sample trips, waiting, dwell times and interpolation between shape points. Use the checked-in snapshot for the fixed examples and regression suite. An updated feed requires new expected dates, counts, trip IDs and sample times.

Check the latest published timetable with `python3 scripts/refresh.py` using Python 3.11 or newer. The command stages a build and compares the schedule and geometry with the installed files. To install a checked feed locally, use `python3 scripts/refresh.py --write`. It also accepts a local ZIP path. The command rejects expired data, earlier revisions, missing stops and invalid service days. A new feed needs its own examples, regression expectations and cache fingerprint. Review and deploy both binary files together.

To regenerate with Python 3.11 or newer, install pyshp 3.2 and Shapely 2 in a virtual environment. Run both commands from the repository root.

```sh
python scripts/compile.py houston.zip tl_2025_48201_roads.zip tl_2025_48201_areawater.zip
python scripts/preview.py
```

The compiler targets the published Houston feed format with grouped stop times, shape distances, a calendar and date exceptions. A different agency or a feed with frequency-only services may require changes.

## Sources

Route and arrival data provided by permission of METRO*. [Agency portal](https://api-portal.ridemetro.org/) and [published feed](https://metro.resourcespace.com/pages/download.php?ref=4835&ext=zip). This build uses August2026IVOMS_20261120, valid August 30, 2026 through January 9, 2027. Feed SHA-256 `8e324c60a0f420f6dd6759c8f3e7acf53b93adf28db2aee7cedae2de283917ad`.

* METRO is the registered trademark of the Metropolitan Transit Authority of Harris County, Texas. All rights reserved.

Roads and water come from U.S. Census Bureau TIGER/Line 2025 [Harris County roads](https://www2.census.gov/geo/tiger/TIGER2025/ROADS/tl_2025_48201_roads.zip) and [area water](https://www2.census.gov/geo/tiger/TIGER2025/AREAWATER/tl_2025_48201_areawater.zip). The Roboto Latin variable font and a subset of Material Symbols Rounded are hosted locally with their license files. The symbol paths were repackaged as an SVG sprite.
