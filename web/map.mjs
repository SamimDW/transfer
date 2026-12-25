import { number } from './router.mjs';
import { routePlayer } from './player.mjs';
import { pointAt } from './timeline.mjs';
export function routeMap(canvas, data) {
  const c = canvas.getContext('2d'),
    caption = document.querySelector('#map-caption'),
    captionText = caption.querySelector('span');
  let w,
    h,
    cx,
    cy,
    scale,
    zoom = 1,
    parts = [],
    chosen,
    scheduled = false,
    partial = false,
    point,
    frame,
    lines,
    layers;
  const xy = (x, y) => [(x - cx) * scale * zoom + w / 2, (y - cy) * scale * zoom + h / 2];
  const stop = (id) => data.stops[id].slice(1);
  const color = ['#4a40c6', '#c54e22'];
  const player = routePlayer(data, fit, (index, distance) =>
    xy(...pointAt(parts[index].points, distance)),
  );
  const transport = document.getElementById('transport');
  function path(leg) {
    const [shape, stops] = data.paths[leg.run.path];
    const start = stops[leg.i],
      end = stops[leg.j];
    const points = lines?.[shape]
      ?.filter((p) => p[0] > start[1] && p[0] < end[1])
      .map(([distance, x, y]) => [x, y, distance]);
    const position = ([id, distance]) => [...stop(id), distance];
    return {
      points: [
        position(start),
        ...(points || stops.slice(leg.i + 1, leg.j).map(position)),
        position(end),
      ],
      leg,
    };
  }
  function fit() {
    const points = parts.flatMap((p) => p.points);
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys);
    zoom = 1;
    scale = points.length
      ? Math.min(
          (w - Math.min(188, w * 0.42)) / Math.max(380, maxX - minX),
          (h - 144) / Math.max(380, maxY - minY),
        )
      : w / 36000;
    if (!isFinite(scale) || scale <= 0) scale = 0.02;
    cx = points.length ? (minX + maxX) / 2 + 16 / scale : 0;
    cy = points.length ? (minY + maxY) / 2 - 7 / scale : 0;
    draw();
  }
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      c.fillStyle = '#e8e9ed';
      c.fillRect(0, 0, w, h);
      const roads = [];
      c.lineCap = 'round';
      c.lineJoin = 'round';
      if (layers) {
        const dx = w / (2 * scale * zoom),
          dy = h / (2 * scale * zoom);
        layers.forEach((rows, k) => {
          c.beginPath();
          for (const [[l, t, r, b], name, p] of rows) {
            if (l > cx + dx || t > cy + dy || r < cx - dx || b < cy - dy) continue;
            if (k === 1 && (r - l + b - t) * scale * zoom < 10) continue;
            c.moveTo(...xy(p[0], p[1]));
            for (let i = 2; i < p.length; i += 2) c.lineTo(...xy(p[i], p[i + 1]));
            if (name && (r - l) * scale * zoom > 118 && r - l > 2 * (b - t))
              roads.push([name, ...xy((l + r) / 2, (t + b) / 2)]);
          }
          c.strokeStyle = ['#afd7f2', '#fdfdff', '#fff', '#fff'][k];
          c.lineWidth = [2, 1.25, 3, 5.5][k];
          if (!k) {
            c.fillStyle = '#b6dcf5';
            c.fill('evenodd');
          }
          c.stroke();
        });
      }
      const occupied = [
        [0, 0, transport.offsetWidth + 16, transport.offsetHeight + 16],
        [w - 65, h - 182, w, h],
        [0, h - caption.offsetHeight - 15, caption.offsetWidth + 15, h],
      ];
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      function label(x, y, text, type, index = 0) {
        c.font =
          (type === 0 ? '450 11px' : type === 1 ? '600 13px' : '650 12px') + ' Roboto, sans-serif';
        const ww = c.measureText(text).width + (type === 0 ? 3 : 19),
          hh = type === 0 ? 14 : 26;
        const offsets =
          type === 0
            ? [[0, 0]]
            : type === 1
              ? [
                  [0, -28],
                  [0, 29],
                  [-ww / 2 - 16, 0],
                  [ww / 2 + 16, 0],
                  [-ww / 2, -28],
                  [-ww / 2, 29],
                  [ww / 2, -28],
                  [ww / 2, 29],
                ]
              : [
                  [0, 0],
                  [0, 23],
                  [0, -22],
                ];
        for (const [a, b] of offsets) {
          const xx = Math.min(w - ww / 2 - 7, Math.max(ww / 2 + 7, x + a)),
            yy = y + b;
          if (
            yy - hh / 2 < 4 ||
            yy + hh / 2 > h - 4 ||
            Math.abs(xx - x) > ww + 16 ||
            (!type && Math.abs(x - xx) > 2)
          )
            continue;
          if (
            occupied.some(
              ([l, t, r, d]) =>
                xx + ww / 2 + 5 >= l &&
                xx - ww / 2 - 5 <= r &&
                yy + hh / 2 + 3 >= t &&
                yy - hh / 2 - 3 <= d,
            )
          )
            continue;
          occupied.push([xx - ww / 2, yy - hh / 2, xx + ww / 2, yy + hh / 2]);
          if (type) {
            c.fillStyle = type === 1 ? 'white' : color[index];
            c.shadowColor = '#24234c36';
            c.shadowBlur = 6;
            c.shadowOffsetY = 2;
            c.beginPath();
            c.roundRect(xx - ww / 2, yy - hh / 2, ww, hh, 9);
            c.fill();
            c.shadowBlur = 0;
            c.shadowOffsetY = 0;
            c.shadowColor = 'transparent';
          }
          c.fillStyle = type === 1 ? '#28253b' : type === 2 ? 'white' : '#777887';
          c.fillText(text, xx, yy + 1);
          return true;
        }
      }
      // Reserve the route before placing road names. Keep pins visible on narrow maps.
      const collisions = [];
      const dot = (p, rad, col, border) => {
        c.beginPath();
        c.arc(...xy(...p), rad, 0, Math.PI * 2);
        c.fillStyle = '#fff';
        c.fill();
        c.lineWidth = border;
        c.strokeStyle = col;
        c.stroke();
      };
      for (const { points, leg } of parts) {
        const k = leg === chosen.first ? 0 : 1;
        c.beginPath();
        c.moveTo(...xy(...points[0]));
        let prev = xy(...points[0]);
        for (const point of points) {
          const cur = xy(...point);
          collisions.push([
            Math.min(prev[0], cur[0]) - 6,
            Math.min(prev[1], cur[1]) - 6,
            Math.max(prev[0], cur[0]) + 6,
            Math.max(prev[1], cur[1]) + 6,
          ]);
          prev = cur;
        }
        for (const p of points) c.lineTo(...xy(...p));
        c.lineWidth = 12;
        c.strokeStyle = '#fff';
        c.stroke();
        c.lineWidth = 7;
        c.strokeStyle = color[k];
        c.stroke();
        if (zoom > 1.5)
          for (const [id] of data.paths[leg.run.path][1].slice(leg.i + 1, leg.j))
            dot(stop(id), 2.4, color[k], 1.4);
      }
      if (parts.length) {
        const pin = (p, t, col) => {
          dot(p, 8, '#fff', 6);
          dot(p, 7, col, 4);
          label(...xy(...p), t, 1);
        };
        for (const part of parts)
          for (const p of [part.points[0], part.points.at(-1)]) {
            const [x, y] = xy(...p);
            occupied.push([x - 10, y - 10, x + 10, y + 10]);
          }
        const pathsAt = occupied.length;
        occupied.push(...collisions);
        if (chosen.hub && w > 560)
          pin(
            stop(chosen.hub),
            data.stops[chosen.hub][0].replace(' Transit Center', ' TC').slice(0, 24),
            '#28243f',
          );
        if (chosen.hub && w <= 560) dot(stop(chosen.hub), 6, '#28243f', 3);
        pin(parts[0].points[0], 'Start', color[0]);
        pin(parts.at(-1).points.at(-1), 'End', color[parts.length - 1]);
        // Route numbers may sit on a line. Stop labels and road names must not.
        occupied.splice(pathsAt, collisions.length);
        parts.forEach(({ points, leg }, i) => {
          for (const fraction of [0.48, 0.33, 0.66])
            if (
              label(
                ...xy(...points[Math.floor(fraction * points.length)]),
                number(leg.run.route),
                2,
                i,
              )
            )
              break;
        });
      }
      occupied.push(...collisions);
      const used = new Set();
      for (const [name, x, y] of roads) if (!used.has(name) && label(x, y, name, 0)) used.add(name);
      player.position();
    });
  }
  function update(trip, onTime = false, preservePlayback = false) {
    chosen = trip;
    scheduled = onTime;
    parts = trip ? [trip.first, trip.second].filter(Boolean).map(path) : [];
    if (!preservePlayback) player.reset(trip);
    const description = trip
      ? trip.hub
        ? 'Change at ' + data.stops[trip.hub][0]
        : 'Direct trip'
      : 'Houston transit area';
    captionText.textContent =
      (partial ? 'Partial map · ' : '') + (scheduled ? 'On time · ' : '') + description;
    caption.disabled = !trip;
    caption.setAttribute('aria-label', (trip ? 'View trip. ' : '') + captionText.textContent);
    canvas.setAttribute(
      'aria-label',
      trip
        ? 'Route ' +
            parts.map((p) => number(p.leg.run.route)).join(' to route ') +
            '. ' +
            captionText.textContent
        : 'Houston area',
    );
    fit();
  }
  function resize() {
    const dpr = Math.min(2, devicePixelRatio);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    c.scale(dpr, dpr);
    fit();
  }
  resize();
  new ResizeObserver(resize).observe(canvas);
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    point = [e.clientX, e.clientY, cx, cy];
  };
  canvas.onpointermove = (e) => {
    if (point && canvas.hasPointerCapture(e.pointerId)) {
      cx = point[2] - (e.clientX - point[0]) / (scale * zoom);
      cy = point[3] - (e.clientY - point[1]) / (scale * zoom);
      draw();
    }
  };
  canvas.onlostpointercapture = () => (point = null);
  document.querySelector('#fit').onclick = fit;
  document.querySelector('#zoom-in').onclick = () => {
    zoom = Math.min(12, zoom * 1.5);
    draw();
  };
  document.querySelector('#zoom-out').onclick = () => {
    zoom = Math.max(0.4, zoom / 1.5);
    draw();
  };
  return {
    update,
    fit,
    geometry(shapes) {
      lines = shapes;
      update(chosen, scheduled, true);
    },
    background(streets) {
      layers = streets;
      draw();
    },
    incomplete() {
      partial = true;
      update(chosen, scheduled, true);
    },
    retime(trip) {
      if (trip?.at === chosen?.at) return;
      chosen = trip;
      player.reset(trip);
    },
  };
}
