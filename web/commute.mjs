import { number, time, query, readView } from './router.mjs';

const zone = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
function localParts(instant) {
  return Object.fromEntries(zone.formatToParts(instant).map(({ type, value }) => [type, value]));
}

// Round up, so an already departed bus in the current minute cannot win.
export function leaveNow(now = Date.now()) {
  const { year, month, day, hour, minute } = localParts(Math.ceil(Number(now) / 60000) * 60000);
  return { date: year + '-' + month + '-' + day, leave: hour + ':' + minute, mode: 'leave' };
}
export function calendarDate(date) {
  return new Date(date + 'T12:00Z').toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// Invert the Houston grid in compile.py. Distances are straight-line estimates.
export function nearby(data, services, { longitude, latitude }) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return [];
  const x = (longitude + 95.4) * 86800,
    y = (29.75 - latitude) * 100000;
  const result = [];
  for (const [id, labels] of services) {
    const [, sx, sy] = data.stops[id];
    const miles = Math.hypot(x - sx, y - sy) * 0.000691;
    if (miles <= 3) result.push({ id, routes: [...labels], miles });
  }
  return result.sort((a, b) => a.miles - b.miles).slice(0, 12);
}

const storageKey = 'transfer.trips.v1';
export function readSaved(data, storage) {
  const value = storage.getItem(storageKey);
  let raw;
  try {
    raw = JSON.parse(value || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const trips = [];
  for (const link of raw.slice(0, 32)) {
    if (typeof link !== 'string' || !link.startsWith('#') || link.length > 512) continue;
    const params = new URLSearchParams(link.slice(1));
    const q = query(data, params);
    if (['from', 'to', 'date', 'leave'].some((k) => q[k] !== params.get(k))) continue;
    trips.push({ link, q, view: readView(params) });
  }
  return trips;
}
export function writeSaved(links, storage) {
  if (links.length > 32) throw Error('Remove a saved trip before adding another.');
  storage.setItem(storageKey, JSON.stringify(links));
}

// Encode UTC instants so that calendar clients in other time zones keep the
// Houston departure. Refuse to guess at a repeated or skipped DST hour.
function utcTime(date, seconds) {
  const wall = new Date(Date.parse(date + 'T00:00Z') + seconds * 1000);
  const matches = [];
  for (const hours of [5, 6]) {
    const candidate = new Date(+wall + hours * 3600000);
    const { year, month, day, hour, minute, second } = localParts(candidate);
    if (
      year + '-' + month + '-' + day + 'T' + hour + ':' + minute + ':' + second ===
      wall.toISOString().slice(0, 19)
    )
      matches.push(candidate);
  }
  if (matches.length !== 1)
    throw Error(
      'This time falls on a clock change. Check Houston local time before adding it to your calendar.',
    );
  return matches[0];
}
const utc = (d) => d.toISOString().replaceAll('-', '').replaceAll(':', '').split('.')[0] + 'Z';
const escapeText = (s) =>
  s
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&');
function fold(line) {
  const encoder = new TextEncoder();
  let count = 0,
    text = '';
  for (const char of line) {
    const n = encoder.encode(char).length;
    if (count + n > 75) {
      text += '\r\n ';
      count = 1;
    }
    text += char;
    count += n;
  }
  return text;
}
export function calendarEvent(data, q, trip, link, now = new Date()) {
  const { first, second, at, end, hub } = trip;
  const startUTC = utcTime(q.date, first.dep),
    endUTC = utcTime(q.date, end);
  if (endUTC <= startUTC) throw Error('Check the trip duration before adding it to your calendar.');
  const stop = (id) => data.stops[id][0] + ' (#' + id + ')';
  const direction = (leg) => 'Route ' + number(leg.run.route) + ' toward ' + leg.run.head;
  const delay = Math.round((at - first.arr) / 60);
  const description = [
    delay ? 'Simulation with a ' + delay + ' min delay on the first ride.' : 'Scheduled trip.',
    'Houston local time. Check METRO for service updates.',
    time(first.dep) + ' · ' + direction(first) + ' from ' + stop(q.from),
    ...(second
      ? [time(at) + ' · Change at ' + stop(hub), time(second.dep) + ' · ' + direction(second)]
      : []),
    time(end) + ' · Arrive at ' + stop(q.to),
    link,
  ].join('\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Transfer//Houston trip planner//EN',
    'BEGIN:VEVENT',
    'UID:' +
      escapeText(
        [utc(startUTC), q.from, q.to, first.run.id, second?.run.id || 0, delay].join('-'),
      ) +
      '@transfer.samimdawood.dev',
    'DTSTAMP:' + utc(now),
    'DTSTART:' + utc(startUTC),
    'DTEND:' + utc(endUTC),
    'SUMMARY:' +
      escapeText(
        'Route ' +
          number(first.run.route) +
          ' to ' +
          data.stops[q.to][0] +
          (delay ? ' (simulated delay)' : ''),
      ),
    'LOCATION:' + escapeText(stop(q.from) + ', Houston, TX'),
    'DESCRIPTION:' + escapeText(description),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
