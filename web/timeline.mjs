// The clock follows timetable times. The animation compresses each ride and
// each wait separately so a long transfer cannot hide a short ride.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

function ride(data, leg, end, offset, index) {
  const { run, i, j, dep, arr } = leg;
  const path = data.paths[run.path][1];
  // The rider chose an end-to-end delay. We don't know where the vehicle
  // lost time, so stretch the first leg proportionally, including its dwells.
  const stamp = (t) => dep + ((run.start + t - dep) * (end - dep)) / (arr - dep);
  const stops = path.slice(i, j + 1).map(([id, distance], n) => ({
    id,
    distance,
    arrive: n === 0 ? dep : stamp(run.arrives[i + n]),
    leave: i + n === j ? end : stamp(run.leaves[i + n]),
  }));
  const length = clamp(2500 + (end - dep) * 1.6, 3000, 8500);
  return { index, stops, start: dep, end, offset, length };
}

export function timeline(data, trip) {
  const first = ride(data, trip.first, trip.at, 0, 0);
  const wait = trip.second ? clamp(1300 + trip.wait * 0.75, 1400, 3200) : 0;
  const second = trip.second && ride(data, trip.second, trip.end, first.length + wait, 1);
  const total = first.length + wait + (second?.length || 0);
  const steps = [];
  for (const part of [first, second].filter(Boolean)) {
    // Assign exact boundaries. A fractional replay duration rounded down by
    // even one ulp could otherwise skip the wait or arrival in step mode.
    steps.push(part.offset);
    for (const stop of part.stops.slice(1, -1)) {
      steps.push(
        part.offset + (part.length * (stop.arrive - part.start)) / (part.end - part.start),
      );
    }
    steps.push(part.offset + part.length);
  }
  return { first, second, wait, total, steps };
}

export function nextStop(plan, elapsed) {
  return plan.steps.find((step) => step > elapsed + 1e-6) ?? plan.total;
}

// Binary search a sorted table, clamping values outside the endpoints.
function atOrBefore(rows, key, value) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][key] <= value) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

export function sample(plan, elapsed) {
  const { first, second, wait, total } = plan;
  const ms = clamp(elapsed, 0, total);
  const part = second && ms >= second.offset ? second : first;
  const { stops, index, start, end, offset, length } = part;
  const last = stops.length - 1;
  if (ms >= total)
    return {
      mode: 'arrived',
      index,
      clock: end,
      distance: stops[last].distance,
      stop: stops[last].id,
      passed: last,
      count: last,
    };
  if (second && ms >= first.length && ms < second.offset) {
    const clock = first.end + ((second.start - first.end) * (ms - first.length)) / wait;
    return {
      mode: 'wait',
      index: 0,
      clock,
      distance: stops[last].distance,
      stop: stops[last].id,
      passed: last,
      count: last,
      remaining: second.start - clock,
    };
  }
  const clock = start + ((end - start) * (ms - offset)) / length;
  // A step computed from a stop time can land a few ulps before that time.
  const passed = Math.min(last - 1, atOrBefore(stops, 'arrive', clock + 1e-7));
  const here = stops[passed],
    next = stops[passed + 1];
  const portion = clamp((clock - here.leave) / (next.arrive - here.leave), 0, 1);
  return {
    mode: 'ride',
    index,
    clock,
    distance: here.distance + (next.distance - here.distance) * portion,
    stop: here.id,
    next: next.id,
    passed,
    count: last,
  };
}

// Use the same GTFS shape-distance scale as the scheduled stops. With no
// shape data, the map and vehicle both follow straight lines between stops.
export function pointAt(points, distance) {
  const i = atOrBefore(points, 2, distance),
    start = points[i],
    end = points[i + 1];
  if (!end || start[2] >= distance) return [start[0], start[1]];
  const f = (distance - start[2]) / (end[2] - start[2]);
  return [start[0] + (end[0] - start[0]) * f, start[1] + (end[1] - start[1]) * f];
}
