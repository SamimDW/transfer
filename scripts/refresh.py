"""Check the public Houston GTFS feed. Pass --write to replace the local pair."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import shutil
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import BadZipFile, ZipFile
from zoneinfo import ZoneInfo

import compile as compiler

URL = "https://metro.resourcespace.com/pages/download.php?ref=4835&ext=zip"
LIMIT = 50 * 1024 * 1024
OUT = compiler.OUT  # assets/transfer in the portfolio, web in the standalone repo


def check_feed(raw, current):
    with ZipFile(io.BytesIO(raw)) as archive:
        if sum(item.file_size for item in archive.infolist()) > 6 * LIMIT:
            raise ValueError("Unexpectedly large GTFS contents.")

        def first(name):
            with archive.open(name + ".txt") as stream:
                return next(
                    csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig"))
                )

        agency = first("agency")
        if (
            agency["agency_id"] != "HOU"
            or agency["agency_timezone"] != "America/Chicago"
        ):
            raise ValueError("Expected Houston METRO data.")
        info = first("feed_info")

    start, end = (
        datetime.strptime(info[key], "%Y%m%d").date()
        for key in ("feed_start_date", "feed_end_date")
    )
    today = datetime.now(ZoneInfo("America/Chicago")).date()
    version = info["feed_version"].strip()
    print(
        f"Candidate {version}  {start} to {end}  SHA-256 {hashlib.sha256(raw).hexdigest()}"
    )
    if not version or not 0 <= (end - start).days <= 730:
        raise ValueError("Missing version or invalid feed dates.")
    if end < today or end.isoformat() < max(current["days"]):
        raise ValueError("Feed expired or ends sooner than the installed timetable.")
    # This publisher appends YYYYMMDD. A previous revision may span more days.
    dates = [v.rsplit("_", 1)[-1] for v in (current["version"], version)]
    if all(len(d) == 8 and d.isdigit() for d in dates) and dates[1] < dates[0]:
        raise ValueError("Older feed revision.")
    return start <= today


def read(folder, name):
    with gzip.open(folder / f"{name}.bin") as stream:
        return json.load(stream)


def validate(staged, current):
    data, lines = read(staged, "schedule"), read(staged, "lines")
    for key in ("stops", "routes", "runs"):
        if 2 * len(data[key]) < len(current[key]):
            raise ValueError(f"Unexpected loss of more than half the {key}.")
    services = {run[1] for run in data["runs"]}
    if not all(services.intersection(day) for day in data["days"].values()):
        raise ValueError("A day in the timetable has no scheduled trips.")
    if any(run[2] not in data["routes"] for run in data["runs"]):
        raise ValueError("Trip references a missing route.")
    for shape, path in data["paths"]:
        if not lines.get(shape) or any(stop[0] not in data["stops"] for stop in path):
            raise ValueError("Trip references missing geometry or stops.")
    return data == current and lines == read(OUT, "lines")


def install(staged):
    # Keep the previous map until both replacements succeed.
    backup = staged / "previous.bin"
    shutil.copyfile(OUT / "lines.bin", backup)
    (staged / "lines.bin").replace(OUT / "lines.bin")
    try:
        (staged / "schedule.bin").replace(OUT / "schedule.bin")
    except OSError:
        backup.replace(OUT / "lines.bin")
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "zip", nargs="?", type=Path, help="Local GTFS ZIP instead of METRO's latest"
    )
    parser.add_argument(
        "--write", action="store_true", help="Install only after all checks pass"
    )
    args = parser.parse_args()
    current = read(OUT, "schedule")
    print(
        f"Installed {current['version']}  {min(current['days'])} to {max(current['days'])}"
    )
    with args.zip.open("rb") if args.zip else urlopen(URL, timeout=45) as source:
        raw = source.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("GTFS ZIP exceeds 50 MiB.")
    started = check_feed(raw, current)
    # A write stages on the same filesystem so each rename is atomic.
    with TemporaryDirectory(dir=OUT.parent if args.write else None) as directory:
        staged = Path(directory)
        compiler.OUT = staged
        try:
            compiler.schedule(io.BytesIO(raw))
        finally:
            compiler.OUT = OUT
        if validate(staged, current):
            print("Already up to date.")
        elif not args.write:
            print(
                "New data checked. No files changed. Use --write once the feed starts."
            )
        elif not started:
            raise ValueError("The new timetable has not started yet.")
        else:
            install(staged)
            print(
                "Updated schedule.bin and lines.bin. Verify the examples and tests before publishing."
            )


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        BadZipFile,
        ValueError,
        KeyError,
        AssertionError,
        StopIteration,
        csv.Error,
    ) as error:
        raise SystemExit(f"Refresh failed: {error or type(error).__name__}") from error
