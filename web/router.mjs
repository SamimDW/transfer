// Feed times are seconds from the service date. Search results are relative
// to the selected calendar date, so they can be negative or beyond 24:00.
const dayLength = 86400;
export function prepare(data) {
  const runs = data.paths.map(() => []);
  for (const [id, day, route, head, path, start, at, leave] of data.runs) {
    runs[path].push({
      id,
      day,
      route,
      head,
      path,
      start,
      arrives: data.times[at],
      leaves: data.times[leave ?? at],
    });
  }
  return { ...data, runs };
}
export const number = (id) => id.replace(/^0+(?=\d)/, '');
export function time(seconds) {
  const day = Math.floor(seconds / dayLength),
    clock = seconds - day * dayLength,
    h = Math.floor(clock / 3600),
    m = Math.floor(clock / 60) % 60,
    s = clock % 60;
  const two = (n) => String(n).padStart(2, '0');
  return (
    (h % 12 || 12) +
    ':' +
    two(m) +
    (s ? ':' + two(s) : '') +
    (h < 12 ? ' AM' : ' PM') +
    (day ? (day > 0 ? ' +' : ' −') + Math.abs(day) : '')
  );
}
export function duration(seconds) {
  if (seconds > 0 && seconds < 60) return Math.round(seconds) + ' sec';
  const m = Math.round(seconds / 60);
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
}
export const defaultQuery = {
  from: '74',
  to: '7884',
  date: '2026-12-28',
  mode: 'leave',
  leave: '14:00',
  delay: 5,
  buffer: 2,
};
export function query(data, params) {
  const q = { ...defaultQuery };
  for (const k of ['from', 'to'])
    if (Object.hasOwn(data.stops, params.get(k))) q[k] = params.get(k);
  const d = params.get('date'),
    t = params.get('leave');
  // Never silently substitute the example date for a valid date outside a
  // snapshot. A shared trip may have been created against a different feed.
  if (
    Object.hasOwn(data.days, d) ||
    (/^\d{4}-\d{2}-\d{2}$/.test(d) &&
      Number.isFinite(Date.parse(d)) &&
      new Date(d).toISOString().slice(0, 10) === d)
  )
    q.date = d;
  if (params.get('mode') === 'arrive') q.mode = 'arrive';
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) q.leave = t;
  for (const k of ['delay', 'buffer'])
    if (params.has(k) && /^\d+$/.test(params.get(k))) {
      q[k] = Math.min(
        k === 'delay' ? 30 : 15,
        Math.max(k === 'delay' ? 0 : 1, Number(params.get(k))),
      );
    }
  return q;
}

export function tripKey(trip) {
  // The same run may revisit the origin, so the trip ID alone is ambiguous.
  return trip.first.run.id + '-' + trip.first.i;
}

export function readView(params) {
  const sort = params.get('sort');
  const trip = params.get('trip');
  return {
    sort: sort === 'arrival' || sort === 'duration' ? sort : 'start',
    trip: /^\d+-\d+$/.test(trip) ? trip : undefined,
    onTime: params.get('view') === 'scheduled',
  };
}

export function tripLink(query, { sort, trip, onTime }) {
  const params = new URLSearchParams(query);
  if (sort !== 'start') params.set('sort', sort);
  if (trip) {
    params.set('trip', trip);
    if (onTime && query.delay) params.set('view', 'scheduled');
  }
  return '#' + params;
}

function leg(run, i, j) {
  return { run, i, j, dep: run.start + run.leaves[i], arr: run.start + run.arrives[j] };
}

function secondsOfDay(value) {
  const [h, m] = value.split(':').map(Number);
  return h * 3600 + m * 60;
}

// The compiled calendar includes every date in order. Keep a distinct
// object for each instance of a trip, even when its ID repeats daily.
function runsInWindow(data, date, start) {
  const dates = Object.keys(data.days);
  const day = dates.indexOf(date),
    startDay = Math.floor(start / dayLength);
  // A window starting yesterday at 00:20 can include a 24:20 trip
  // from the day before yesterday.
  const services = [startDay - 1, startDay, startDay + 1].map((offset) => ({
    active: new Set(data.days[dates[day + offset]]),
    shift: offset * dayLength,
  }));
  return (path) => {
    const runs = [];
    for (const { active, shift } of services) {
      for (const run of data.runs[path]) {
        if (!active.has(run.day)) continue;
        const at = run.start + shift;
        if (at >= start + dayLength || at + run.arrives.at(-1) < start) continue;
        runs.push(shift ? { ...run, start: at } : run);
      }
    }
    return runs;
  };
}

// Identically named stops can be on opposite sides of a street.
export function stopServices(data, date, field) {
  if (!Object.hasOwn(data.days, date)) return new Map();
  const runsFor = runsInWindow(data, date, 0);
  const labels = new Map();
  const boarding = field === 'from';
  for (const [path, [, stops]] of data.paths.entries()) {
    const runs = runsFor(path);
    for (const run of runs) {
      const label = (number(run.route) + ' ' + run.head).trim();
      for (const [i, [id, , pickup, drop]] of stops.entries()) {
        if (boarding ? pickup || i === stops.length - 1 : drop || i === 0) continue;
        const at = run.start + (boarding ? run.leaves : run.arrives)[i];
        if (at < 0 || at >= dayLength) continue;
        if (!labels.has(id)) labels.set(id, new Set());
        labels.get(id).add(label);
      }
    }
  }
  return labels;
}

// Create a connection index only for paths serving the two requested stops.
// A later departure may overtake a local service, so retain the best arrival
// over each suffix instead of blindly choosing the first connection.
export function search(data, { from, to, date, leave, mode }, horizon = 5400) {
  if (from === to || !Object.hasOwn(data.days, date)) return [];
  const clock = secondsOfDay(leave);
  const start = mode === 'arrive' ? clock - dayLength : clock;
  const until = mode === 'arrive' ? clock : start + horizon;
  const runsFor = runsInWindow(data, date, start);
  const origins = [],
    inbound = new Map();
  for (const [path, [, stops]] of data.paths.entries()) {
    const positions = stops
      .map(([id], i) => (id === from || id === to ? i : -1))
      .filter((i) => i >= 0);
    if (!positions.length) continue;
    const runs = runsFor(path);
    for (const at of positions) {
      const [, , pickup, drop] = stops[at];
      if (stops[at][0] === from && !pickup && at < stops.length - 1) {
        for (const run of runs) {
          const t = run.start + run.leaves[at];
          if (t >= start && t < until) origins.push({ run, stops, at });
        }
      } else if (stops[at][0] === to && !drop) {
        for (let i = 0; i < at; i++) {
          const [id, , noBoard] = stops[i];
          if (noBoard || id === from || id === to) continue;
          if (!inbound.has(id)) inbound.set(id, []);
          const options = inbound.get(id);
          for (const run of runs) {
            const dep = run.start + run.leaves[i];
            if (dep >= start && dep < start + dayLength) options.push(leg(run, i, at));
          }
        }
      }
    }
  }
  const hubs = new Map();
  const answer = [];
  for (const { run, stops, at } of origins) {
    const changes = [];
    for (let j = at + 1; j < stops.length; j++) {
      const [id, , , noExit] = stops[j];
      if (noExit || id === from) continue;
      const first = leg(run, at, j);
      if (id === to) {
        changes.push({ first });
        break;
      }
      if (!inbound.has(id)) continue;
      if (!hubs.has(id)) {
        const options = inbound.get(id).sort((a, b) => a.dep - b.dep);
        // Switching to the same run would magically undo the delay.
        // Keep the best distinct alternative in each suffix as well.
        const best = [],
          alternate = [];
        for (let i = options.length - 1; i >= 0; i--) {
          const current = options[i],
            winner = best[i + 1],
            other = alternate[i + 1];
          if (!winner || current.arr <= winner.arr) {
            best[i] = current;
            alternate[i] = winner?.run === current.run ? other : winner;
          } else {
            best[i] = winner;
            alternate[i] =
              current.run !== winner.run && (!other || current.arr <= other.arr) ? current : other;
          }
        }
        hubs.set(id, (ready, exclude) => {
          let lo = 0,
            hi = options.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (options[mid].dep < ready) lo = mid + 1;
            else hi = mid;
          }
          return best[lo]?.run === exclude ? alternate[lo] : best[lo];
        });
      }
      changes.push({ first, hub: id, next: hubs.get(id) });
    }
    if (changes.length) answer.push(changes);
  }
  return answer;
}

function fastest(changes, buffer, delay) {
  let best;
  for (const { first, hub, next } of changes) {
    const at = first.arr + delay * 60;
    const second = next?.(at + buffer * 60, first.run);
    if (next && !second) continue;
    const end = second?.arr ?? at;
    const wait = second ? second.dep - at : 0;
    if (!best || end < best.end || (end === best.end && wait < best.wait)) {
      best = { first, hub, at, second, wait, end };
    }
  }
  return best;
}

function byArrival(a, b) {
  return a.end - b.end || b.first.dep - a.first.dep || a.wait - b.wait;
}

function latestDeparture(a, b) {
  return b.first.dep - a.first.dep || a.end - b.end || a.wait - b.wait;
}

// As delay increases, every remaining connection was feasible at a smaller
// delay too. Search for the first slider step that misses the deadline, even
// if the rider can switch transfers or take another bus at the same time.
function firstLate(index, departure, buffer, deadline) {
  const options = index.filter((changes) => changes[0].first.dep === departure);
  let low = 1,
    high = 31;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (options.some((changes) => fastest(changes, buffer, mid)?.end <= deadline)) low = mid + 1;
    else high = mid;
  }
  return low <= 30 ? low : undefined;
}

// Whole-minute slider positions. The exact cutoff still permits the transfer.
export function firstMiss(trip, buffer) {
  if (!trip?.second) return;
  const minutes = Math.floor((trip.wait - buffer * 60) / 60) + 1;
  if (minutes > 0 && minutes <= 30) return minutes;
}

export function scenarios(index, { buffer, delay, mode, leave }) {
  const choices = [];
  const arrive = mode === 'arrive';
  const deadline = arrive ? secondsOfDay(leave) : Infinity;
  const rank = arrive ? latestDeparture : byArrival;
  let baseline;
  for (const changes of index) {
    // A delay can move the transfer to a different stop or make staying on
    // board faster. Compare with the fastest original trip from this departure,
    // even when its original transfer is no longer possible.
    const scheduled = fastest(changes, buffer, 0);
    if (!scheduled || scheduled.end > deadline) continue;
    if (!baseline || rank(scheduled, baseline) < 0) baseline = scheduled;
    const best = delay === 0 ? scheduled : fastest(changes, buffer, delay);
    if (!best || best.end > deadline) continue;
    choices.push({
      ...best,
      scheduled,
      planned: scheduled.second,
      missed: !!scheduled.second && scheduled.wait < (delay + buffer) * 60,
      lost: best.end - scheduled.end,
    });
  }
  const cutoff =
    arrive && baseline
      ? firstLate(index, baseline.first.dep, buffer, deadline)
      : firstMiss(baseline, buffer);
  return { baseline, choices: choices.sort(rank), deadline, cutoff };
}

export function compare(index, params) {
  return scenarios(index, params).choices;
}

// If the next 90 minutes have no service, find the first feasible boarding
// later in the same 24-hour search horizon, including after midnight.
export function nextDeparture(data, params) {
  const { date, mode, from, to } = params;
  if (mode === 'arrive' || from === to || !Object.hasOwn(data.days, date)) return;
  const options = compare(search(data, params, dayLength), params);
  if (!options.length) return;
  const earliest = options.reduce((a, b) => (a.first.dep <= b.first.dep ? a : b)).first.dep;
  const local = new Date(Date.parse(date + 'T00:00Z') + earliest * 1000).toISOString();
  const next = local.slice(0, 10);
  if (!Object.hasOwn(data.days, next)) return;
  return { date: next, leave: local.slice(11, 16), label: time(earliest % dayLength) };
}
