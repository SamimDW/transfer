"""Render the portfolio example from the same local feed as the planner."""

import gzip
import json
from pathlib import Path

from shapely.geometry import LineString, box

out = Path(__file__).resolve().parents[1] / "web"


def data(name):
    with gzip.open(out / (name + ".bin")) as f:
        return json.load(f)


feed, lines = data("schedule"), data("lines")
stops = feed["stops"]


def xy(x, y):
    return round((x + 25100) / 22), round((y + 1900) / 22)


def stop(key):
    return xy(*stops[key][1:])


def coords(points):
    return "M" + " ".join(f"{round(x)},{round(y)}" for x, y in points)


def route(key, a, b):
    trip = next(r for r in feed["runs"] if r[0] == key)
    shape, path = feed["paths"][trip[4]]
    distances = {r[0]: r[1] for r in path}
    assert distances[a] < distances[b]
    return coords(
        [stop(a)]
        + [xy(x, y) for d, x, y in lines[shape] if distances[a] < d < distances[b]]
        + [stop(b)]
    )


picture = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 494" fill="none">',
    '<rect width="1000" height="494" fill="#e4e5f1"/>',
]
view = box(-5, -5, 1005, 499)
for j, features in enumerate(data("streets")):
    paths = []
    for (l, t, r, b), _, pts in features:
        if (
            xy(r, b)[0] < 0
            or xy(l, t)[0] > 1000
            or xy(l, t)[1] > 494
            or xy(r, b)[1] < 0
        ):
            continue
        line = LineString([xy(x, y) for x, y in zip(pts[::2], pts[1::2])]).simplify(1)
        parts = line.intersection(view)
        for part in getattr(parts, "geoms", [parts]):
            if part.length > 7:
                paths.append(coords(part.coords))
    color, width = [("#abd4f1", 4), ("#f5f6fd", 1.7), ("#fafaff", 3), ("white", 6)][j]
    picture.append(
        f'<path stroke="{color}" stroke-width="{width}" d="{"".join(paths)}"/>'
    )
for d, color in [
    (route("12051045", "74", "94"), "#4942c4"),
    (route("12063103", "94", "7884"), "#cb502b"),
]:
    for width, ink in [(25, "white"), (16, color)]:
        picture.append(
            f'<path d="{d}" stroke="{ink}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>'
        )
for key, color in [("74", "#4942c4"), ("94", "#292745"), ("7884", "#cb502b")]:
    x, y = stop(key)
    picture.append(
        f'<circle cx="{x}" cy="{y}" r="21" fill="white"/><circle cx="{x}" cy="{y}" r="12" fill="white" stroke="{color}" stroke-width="8"/>'
    )
for x, y, w, word, bg, fg in [
    (571, 305, 60, "2", "#4942c4", "white"),
    (128, 350, 74, "75", "#cb502b", "white"),
    (350, 195, 240, "Mission Bend", "white", "#211e38"),
    (869, 224, 155, "Bellaire", "white", "#211e38"),
    (159, 113, 266, "Richmond Ave", "white", "#211e38"),
]:
    picture.append(
        f'<rect x="{x - w // 2}" y="{y - 30}" rx="18" width="{w}" height="60" fill="{bg}"/>'
    )
    picture.append(
        f'<text x="{x}" y="{y + 11}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="32" font-weight="650" fill="{fg}">{word}</text>'
    )
picture.append("</svg>")
(out / "route.svg").write_text("\n".join(picture) + "\n")
