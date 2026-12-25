import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  prepare,
  nextDeparture,
  query,
  readView,
  search,
  scenarios,
  stopServices,
  compare,
  time,
  firstMiss,
  tripKey,
  tripLink,
  duration,
  defaultQuery as q,
} from '../web/router.mjs';
import { timeline, sample, pointAt, nextStop } from '../web/timeline.mjs';
import {
  leaveNow,
  nearby,
  calendarEvent,
  readSaved,
  writeSaved,
} from '../web/commute.mjs';
import { stopFinder } from '../web/stops.mjs';

function read(name) {
  return JSON.parse(
    gunzipSync(readFileSync(new URL('../web/' + name + '.bin', import.meta.url))),
  );
}
const d = prepare(read('schedule'));
const index = search(d, q);
test('the snapshot contains matching shapes, stop IDs and service calendars', () => {
  const shapes = read('lines');
  assert.equal(d.version, 'August2026IVOMS_20261120');
  assert.equal(Object.keys(d.stops).length, 8804);
  assert.equal(Object.keys(d.routes).length, 120);
  assert.equal(d.runs.flat().length, 21878);
  for (const [i, [shape, path]] of d.paths.entries()) {
    assert.ok(shapes[shape].length);
    for (const [id] of path) assert.ok(d.stops[id]);
    for (const run of d.runs[i]) {
      assert.equal(run.arrives.length, path.length);
      assert.equal(run.leaves.length, path.length);
      assert.ok(d.routes[run.route]);
    }
  }
  assert.deepEqual(d.days['2026-12-25'], ['5']);
  assert.deepEqual(d.days['2026-12-28'], ['413', '6']);
});
test('a two-minute change at Mission Bend succeeds at the limit and misses one second later', () => {
  const trip = (delay) =>
    compare(index, { ...q, delay }).find((t) => t.first.run.id === '12051046');
  assert.equal(trip(2).hub, '94');
  assert.equal(trip(2).second.run.id, '12063103');
  assert.equal(trip(2).wait, 120);
  assert.equal(trip(2).missed, false);
  assert.equal(time(trip(2).end), '3:38 PM');
  const missed = trip(121 / 60);
  assert.equal(missed.second.run.id, '12063102');
  assert.equal(missed.missed, true);
  assert.equal(missed.second.dep - missed.planned.dep, 64 * 60);
  assert.equal(missed.end - missed.planned.arr, 65 * 60);
  assert.equal(missed.lost, 65 * 60);
  assert.equal(time(trip(5).end), '4:43 PM');
  assert.equal(compare(index, q)[0].first.run.id, '12051045');
  assert.equal(compare(index, { ...q, delay: 0 })[0].first.run.id, '12051046');
});
test('the first vehicle may be late on a direct trip too', () => {
  const a = search(d, { ...q, from: '77', to: '11025' });
  const trip = compare(a, q)[0];
  assert.equal(trip.second, undefined);
  assert.equal(trip.end - trip.first.arr, 300);
  assert.equal(trip.lost, 300);
  assert.equal(trip.missed, false);
});
test('reroute via Beechnut after missing the faster transfer at West Loop', () => {
  const changes = search(d, { ...q, from: '74', to: '11025' });
  const trip = compare(changes, q).find((t) => t.first.run.id === '12058937');
  assert.equal(tripKey(trip), '12058937-30');
  assert.equal(time(trip.first.dep), '2:10 PM');
  assert.equal(trip.first.run, trip.scheduled.first.run);
  assert.equal(trip.scheduled.hub, '100');
  assert.equal(trip.planned.run.route, '068');
  assert.equal(time(trip.scheduled.end), '2:44 PM');
  assert.equal(trip.missed, true);
  assert.equal(trip.hub, '6742');
  assert.equal(trip.second.run.route, '004');
  assert.equal(time(trip.end), '2:46 PM');
  assert.equal(trip.lost, 120);
});
test('a shared comparison restores the scheduled route, departure and sort order', () => {
  const example = { ...q, to: '11025' };
  const view = { sort: 'duration', trip: '12058937-30', onTime: true };
  const params = new URLSearchParams(tripLink(example, view).slice(1));
  const restored = query(d, params);
  assert.deepEqual(restored, example);
  assert.deepEqual(readView(params), view);
  const choices = compare(search(d, restored), restored);
  const trip = choices.find((t) => tripKey(t) === readView(params).trip);
  assert.equal(trip.scheduled.hub, '100');
  assert.equal(trip.hub, '6742');
  assert.equal(tripLink(q, { sort: 'start' }), '#' + new URLSearchParams(q));
  assert.doesNotMatch(tripLink({ ...q, delay: 0 }, view), /view=/);
  assert.deepEqual(readView(new URLSearchParams('trip=oops&view=unknown&sort=random')), {
    sort: 'start',
    trip: undefined,
    onTime: false,
  });
});
test('switching from a direct ride to a faster transfer is not a missed connection', () => {
  const changes = search(d, { ...q, from: '74', to: '11025' });
  const trip = compare(changes, q).find((t) => time(t.first.dep) === '2:07 PM');
  assert.equal(trip.scheduled.hub, undefined);
  assert.equal(trip.second.run.route, '010');
  assert.equal(trip.missed, false);
  assert.equal(trip.lost, 4 * 60);
});
test('every example has a valid end-to-end route even with a delay', () => {
  for (const [from, to] of [
    ['74', '7884'],
    ['77', '11025'],
    ['79', '10585'],
    ['94', '88'],
    ['7884', '74'],
  ]) {
    const routes = search(d, { ...q, from, to });
    for (const delay of [0, 5, 30]) {
      const result = compare(routes, { ...q, delay });
      assert.ok(result.length);
      for (const t of result) {
        assert.equal(t.first.run, t.scheduled.first.run);
        assert.equal(t.first.i, t.scheduled.first.i);
        assert.ok(t.lost >= 0);
        assert.equal(t.lost, t.end - t.scheduled.end);
        if (!delay) assert.equal(t.lost, 0);
        const { first, second } = t,
          last = second || first;
        assert.equal(d.paths[first.run.path][1][first.i][0], from);
        assert.equal(d.paths[last.run.path][1][last.j][0], to);
        assert.ok(first.dep >= 14 * 3600 && first.dep < 15.5 * 3600);
        if (second) {
          assert.ok(second.dep >= first.arr + 60 * (delay + q.buffer));
          assert.equal(
            d.paths[first.run.path][1][first.j][0],
            d.paths[second.run.path][1][second.i][0],
          );
        }
      }
    }
  }
});
test('service exceptions, empty trips, overnight times and share parameters', () => {
  const special = compare(search(d, { ...q, date: '2026-12-25' }), q);
  assert.ok(special.length > 0 && special.every((t) => t.first.run.day === '5'));
  assert.deepEqual(search(d, { ...q, from: q.to }), []);
  assert.deepEqual(search(d, { ...q, date: '1900-01-01' }), []);
  assert.equal(time(25 * 3600 + 9), '1:00:09 AM +1');
  assert.equal(duration(65 * 60), '1 hr 5 min');
  assert.deepEqual(query(d, new URLSearchParams(q)), q);
  assert.deepEqual(
    query(d, new URLSearchParams('to=bad&leave=32:00&from=__proto__&buffer=0&delay=90')),
    { ...q, buffer: 1, delay: 30 },
  );
});
test('skip forbidden boardings, prefer the faster connection even when it departs later', () => {
  const graph = prepare({
    days: { day: ['s'] },
    times: [
      [0, 600],
      [0, 900],
      [0, 240],
      [0, 100],
    ],
    paths: [
      [
        'a',
        [
          ['a', 0, 0, 0],
          ['b', 1, 0, 0],
        ],
      ],
      [
        'b',
        [
          ['b', 0, 0, 0],
          ['c', 1, 0, 0],
        ],
      ],
      [
        'c',
        [
          ['b', 0, 1, 0],
          ['c', 1, 0, 0],
        ],
      ],
    ],
    runs: [
      ['start', 's', '1', '', 0, 0, 0, null],
      ['slow', 's', '2', '', 1, 750, 1, null],
      ['fast', 's', '3', '', 1, 780, 2, null],
      ['forbidden', 's', '4', '', 2, 780, 3, null],
    ],
  });
  const a = search(graph, { from: 'a', to: 'c', date: 'day', leave: '00:00' });
  assert.equal(compare(a, { delay: 0, buffer: 2 })[0].second.run.id, 'fast');
  const { choices, baseline } = scenarios(a, { delay: 3, buffer: 2 });
  assert.equal(choices.length, 0);
  assert.equal(baseline.second.run.id, 'fast');
});

test('a layover cannot remove a delay by transferring onto the same trip', () => {
  const legs = search(d, { ...q, from: '1958', to: '1959', leave: '18:57' });
  const [trip] = compare(legs, { delay: 1, buffer: 2 });
  assert.equal(trip.first.run.id, '12053132');
  assert.equal(trip.second, undefined);
  assert.equal(trip.end, trip.first.arr + 60);
});

test('a distinct connection can still win when the same trip ranks first', () => {
  const graph = prepare({
    days: { day: ['s'] },
    times: [
      [0, 600, 1500],
      [0, 1100, 1500],
      [0, 450],
    ],
    paths: [
      ['a', [['a'], ['b'], ['c']]],
      ['b', [['b'], ['c']]],
    ],
    runs: [
      ['start', 's', '1', '', 0, 0, 0, 1],
      ['other', 's', '2', '', 1, 1150, 2, null],
    ],
  });
  const [best] = compare(search(graph, { from: 'a', to: 'c', date: 'day', leave: '00:00' }), {
    delay: 5,
    buffer: 2,
  });
  assert.equal(best.second.run.id, 'other');
  assert.equal(best.end, 1600);
});

test('overnight trips persist on both sides of civil midnight', () => {
  const results = (date, leave) =>
    compare(search(d, { from: '9590', to: '11025', date, leave }), q);
  const before = results('2026-12-28', '23:59'),
    after = results('2026-12-29', '00:00');
  assert.equal(before.length, 5);
  assert.deepEqual(
    before.map((t) => [t.first.run.id, t.first.dep - 86400]),
    after.map((t) => [t.first.run.id, t.first.dep]),
  );
  assert.equal(after[0].first.dep, 19);
});

test('a window crossing midnight includes the next calendar service', () => {
  const graph = prepare({
    days: { monday: ['m'], tuesday: ['t'] },
    times: [[0, 600]],
    paths: [
      ['a', [['a'], ['b']]],
      ['b', [['b'], ['c']]],
    ],
    runs: [
      ['start', 'm', '1', '', 0, 86100, 0],
      ['change', 't', '2', '', 1, 420, 0],
    ],
  });
  const [best] = compare(search(graph, { from: 'a', to: 'c', date: 'monday', leave: '23:50' }), {
    delay: 0,
    buffer: 2,
  });
  assert.equal(best.second.run.id, 'change');
  assert.equal(time(best.end), '12:17 AM +1');
});

test('distinguish stops with identical names by route and direction', () => {
  const labels = stopServices(d, q.date, 'from');
  assert.equal(d.stops['3087'][0], d.stops['10390'][0]);
  assert.deepEqual([...labels.get('3087')], ['360 PEERLESS SHUTTLE']);
  assert.deepEqual([...labels.get('10390')], ['60 TMC TC']);
});
test('search matches common Houston abbreviations, stop IDs and dated route filters', () => {
  const find = stopFinder(d, stopServices(d, q.date, 'from'));
  for (const [term, id] of [
    ['mission bend transit center', '94'],
    ['Bellaire TC', '74'],
    ['TMC', '11025'],
    ['Addicks park and ride', '88'],
    ['#7884', '7884'],
    ['stop 74', '74'],
    ['7884', '7884'],
    ['RICHMOND AVENUE @ South Richmond', '7884'],
    ['route 60 Tierwester street mainer street', '10390'],
    ['route 360 Tierwester St @ Mainer', '3087'],
  ])
    assert.equal(find(term)[0]?.id, id, term);
  const bend = find('route 075 Mission Bend');
  assert.equal(bend[0].id, '94');
  assert.match(bend[0].routes[0], /^75 /);
  assert.ok(find('route 2').every((hit) => hit.routes[0].startsWith('2 ')));
  assert.deepEqual(find('route 99999'), []);
  assert.deepEqual(find('route 60 Mission Bend TC'), []);
  assert.deepEqual(find('###'), []);
  assert.deepEqual(stopFinder(d, new Map())('route 75'), []);
});

test('replay follows the first ride, waits at Mission Bend and finishes at the exact schedule time', () => {
  const [trip] = compare(index, q);
  const plan = timeline(d, trip);
  assert.ok(plan.total < 21000);
  const start = sample(plan, -1);
  assert.equal(start.stop, q.from);
  assert.equal(start.clock, trip.first.dep);
  assert.equal(start.passed, 0);
  const wait = sample(plan, plan.first.length);
  assert.equal(wait.mode, 'wait');
  assert.equal(wait.stop, '94');
  assert.equal(wait.remaining, 17 * 60);
  assert.equal(wait.clock, trip.first.arr + q.delay * 60);
  const midway = sample(plan, plan.first.length + plan.wait / 2);
  assert.equal(midway.distance, wait.distance);
  assert.equal(midway.remaining, 510);
  const ride = sample(plan, plan.second.offset);
  assert.equal(ride.mode, 'ride');
  assert.equal(ride.index, 1);
  assert.equal(ride.stop, wait.stop);
  assert.equal(ride.clock, trip.second.dep);
  const done = sample(plan, plan.total + 1);
  assert.equal(done.mode, 'arrived');
  assert.equal(done.clock, trip.end);
  assert.equal(done.stop, q.to);
  assert.equal(nextStop(plan, plan.total), plan.total);
});

test('step mode reaches every stop in order including waits, reroutes and overnight direct trips', () => {
  let checked = 0;
  for (const params of [
    q,
    { ...q, to: '11025' },
    { ...q, from: '77', to: '11025' },
    { ...q, from: '9590', to: '11025', leave: '23:59' },
  ]) {
    const idx = search(d, params);
    for (const delay of [0, 5, 12, 30])
      for (const trip of compare(idx, { ...params, delay })) {
        const plan = timeline(d, trip);
        let ms = 0,
          previous = -1;
        for (const part of [plan.first, plan.second].filter(Boolean)) {
          for (const [n, stop] of part.stops.entries()) {
            const position = sample(plan, ms);
            assert.equal(position.index, part.index);
            assert.equal(position.passed, n);
            assert.equal(position.stop, stop.id);
            assert.ok(Math.abs(position.distance - stop.distance) < 1e-5);
            assert.ok(Math.abs(position.clock - stop.arrive) < 1e-5);
            assert.ok(position.clock > previous);
            previous = position.clock;
            ms = nextStop(plan, ms);
            checked++;
          }
        }
        assert.equal(sample(plan, ms).clock, trip.end);
      }
  }
  assert.ok(checked > 500);
});

test('simulation follows scheduled dwells and interpolates the shape by distance', () => {
  const path = [
    ['a', 0],
    ['b', 10],
    ['c', 110],
  ];
  const run = { path: 0, start: 0, arrives: [0, 30, 80], leaves: [0, 60, 80] };
  const first = { i: 0, j: 2, dep: 0, arr: 80, run };
  const plan = timeline({ paths: [['shape', path]] }, { first, at: 160, end: 160 });
  const position = (seconds) => sample(plan, (plan.total * seconds) / 160);
  assert.equal(position(30).distance, 5);
  assert.equal(position(60).distance, 10);
  assert.equal(position(90).distance, 10);
  assert.equal(position(140).distance, 60);
  const points = [
    [1, 0, 0],
    [3, 6, 10],
    [3, 6, 10],
    [25, 6, 110],
  ];
  assert.deepEqual(pointAt(points, -1), [1, 0]);
  assert.deepEqual(pointAt(points, 10), [3, 6]);
  assert.deepEqual(pointAt(points, 60), [14, 6]);
  assert.deepEqual(pointAt(points, 150), [25, 6]);
});

test('delay marker shows the first whole minute that misses an on-time connection', () => {
  const { baseline } = scenarios(index, q);
  assert.equal(firstMiss(baseline, q.buffer), 3);
  assert.equal(firstMiss(baseline, 4), 1);
  assert.equal(firstMiss({ ...baseline, wait: 32 * 60 }, 2), undefined);
  assert.equal(firstMiss({ ...baseline, wait: 32 * 60 - 1 }, 2), 30);
  assert.equal(firstMiss({}, 2), undefined);
});

test('arrival deadlines choose the latest feasible departure with the requested delay and buffer', () => {
  const params = { ...q, mode: 'arrive', leave: '15:40' };
  const departures = search(d, params);
  const { baseline, choices, deadline, cutoff } = scenarios(departures, params);
  assert.equal(time(deadline), '3:40 PM');
  assert.equal(time(baseline.first.dep), '2:21 PM');
  assert.equal(cutoff, 3);
  assert.equal(time(choices[0].first.dep), '2:05 PM');
  assert.equal(time(choices[0].end), '3:38 PM');
  assert.ok(
    choices.every(
      (trip, i) =>
        trip.end <= deadline &&
        trip.first.dep >= deadline - 86400 &&
        (!i || trip.first.dep <= choices[i - 1].first.dep),
    ),
  );
  assert.equal(new Set(choices.map(tripKey)).size, choices.length);
  assert.equal(time(compare(departures, { ...params, delay: 2 })[0].first.dep), '2:21 PM');
  assert.equal(
    time(compare(departures, { ...params, delay: 0, buffer: 5 })[0].first.dep),
    '2:05 PM',
  );
  const view = { sort: 'start', trip: tripKey(choices[0]), onTime: true };
  const link = new URLSearchParams(tripLink(params, view).slice(1));
  assert.deepEqual(query(d, link), params);
  assert.deepEqual(readView(link), view);
});

test('the deadline includes exact arrival, excludes one second late and accounts for direct rides', () => {
  const params = { ...q, mode: 'arrive', to: '11025', leave: '14:46' };
  const index = search(d, params);
  const { choices, deadline, cutoff } = scenarios(index, params);
  assert.equal(choices[0].hub, undefined);
  assert.equal(time(choices[0].first.dep), '2:22 PM');
  assert.equal(choices[0].end, deadline);
  assert.equal(cutoff, 6);
  assert.ok(compare(index, { ...params, delay: 301 / 60 })[0].first.dep < choices[0].first.dep);
  // The transfer stop can change if the fallback still meets the deadline.
  const reroute = choices.find((t) => t.first.run.id === '12058937');
  assert.equal(reroute.end, deadline);
  assert.equal(reroute.hub, '6742');
  assert.equal(reroute.scheduled.hub, '100');
});

test('an after-midnight deadline can require boarding on the previous calendar date', () => {
  const params = { ...q, mode: 'arrive', leave: '00:20', date: '2026-12-29' };
  const [trip] = compare(search(d, params), params);
  assert.equal(time(trip.first.dep), '11:19 PM −1');
  assert.equal(time(trip.end), '12:16:01 AM');
  assert.equal(time(-1), '11:59:59 PM −1');
  assert.equal(time(-86400), '12:00 AM −1');
  const plan = timeline(d, trip);
  assert.equal(sample(plan, 0).clock, trip.first.dep);
  assert.equal(sample(plan, plan.total).clock, trip.end);
  const early = { ...params, from: '9590', to: '11025', leave: '00:08' };
  assert.equal(time(compare(search(d, early), early)[0].first.dep), '12:00:19 AM');
});

test('the start of a 24-hour lookback includes 24:xx service from two dates back', () => {
  const graph = prepare({
    days: { monday: ['m'], tuesday: ['t'], wednesday: ['w'] },
    times: [[0, 60]],
    paths: [['a', [['a'], ['b']]]],
    runs: [
      ['prior', 'm', '1', '', 0, 86400 + 1800, 0],
      ['tooEarly', 'm', '1', '', 0, 86400 + 1799, 0],
    ],
  });
  const params = {
    from: 'a',
    to: 'b',
    mode: 'arrive',
    date: 'wednesday',
    leave: '00:30',
    delay: 0,
    buffer: 2,
  };
  const choices = compare(search(graph, params), params);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].first.run.id, 'prior');
  assert.equal(time(choices[0].first.dep), '12:30 AM −1');
});

test('unavailable timetable dates do not silently restore the default trip', () => {
  const params = query(d, new URLSearchParams('mode=arrive&date=2027-01-10&leave=09:00'));
  assert.equal(params.date, '2027-01-10');
  assert.equal(params.mode, 'arrive');
  assert.deepEqual(search(d, params), []);
  assert.equal(stopServices(d, params.date, 'from').size, 0);
  assert.equal(query(d, new URLSearchParams('mode=bad')).mode, 'leave');
  const first = { ...params, date: '2026-08-30', leave: '00:10' };
  assert.deepEqual(compare(search(d, first), first), []);
});

test('the deadline marker accounts for two buses leaving at the same time', () => {
  const graph = prepare({
    days: { day: ['m'] },
    times: [
      [0, 600],
      [0, 180],
      [0, 120],
    ],
    paths: [
      ['a', [['a'], ['c']]],
      ['b', [['a'], ['b']]],
      ['c', [['b'], ['c']]],
    ],
    runs: [
      ['direct', 'm', '1', '', 0, 600, 0],
      ['other', 'm', '2', '', 1, 600, 1],
      ['feeder', 'm', '3', '', 2, 1140, 2],
    ],
  });
  const params = {
    from: 'a',
    to: 'c',
    mode: 'arrive',
    date: 'day',
    leave: '00:22',
    delay: 4,
    buffer: 2,
  };
  const index = search(graph, params);
  const { baseline, choices, cutoff } = scenarios(index, params);
  assert.equal(baseline.first.run.id, 'direct');
  assert.equal(choices[0].first.run.id, 'other');
  assert.equal(cutoff, 5);
  assert.deepEqual(compare(index, { ...params, delay: 5 }), []);
});

test('Now follows Houston daylight and standard time, including midnight rollover', () => {
  assert.deepEqual(leaveNow(new Date('2026-12-26T05:59:02Z')), {
    date: '2026-12-26',
    mode: 'leave',
    leave: '00:00',
  });
  assert.deepEqual(leaveNow(new Date('2026-09-08T12:02:00Z')), {
    date: '2026-09-08',
    mode: 'leave',
    leave: '07:02',
  });
  assert.equal(leaveNow(new Date('2026-09-08T12:02:01Z')).leave, '07:03');
});
test('nearby search ranks the correct direction and excludes distant and inactive stops', () => {
  const active = stopServices(d, q.date, 'from');
  const results = nearby(d, active, { longitude: -95.46882, latitude: 29.70571 });
  assert.equal(results[0].id, '74');
  assert.ok(results[0].miles < 0.001);
  assert.equal(results.length, 12);
  assert.ok(results.every((r, i) => r.routes.length && (!i || r.miles >= results[i - 1].miles)));
  assert.equal(nearby(d, new Map(), { longitude: -95.46882, latitude: 29.70571 }).length, 0);
  assert.deepEqual(nearby(d, active, { longitude: 2.3, latitude: 48.85 }), []);
});
test('bookmarks retain the selected deadline, comparison and trip without accepting stale stops', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) };
  const query = { ...q, leave: '15:40', mode: 'arrive' };
  const view = { sort: 'duration', trip: '12051045-25', onTime: true };
  const link = tripLink(query, view);
  writeSaved([link, '#from=bad&to=74', null, link.replace('from=74', 'from=unknown')], storage);
  assert.deepEqual(readSaved(d, storage), [{ link, q: query, view }]);
  assert.throws(() => writeSaved(new Array(33).fill(link), storage), /Remove/);
  writeSaved([], storage);
  assert.deepEqual(readSaved(d, storage), []);
});
test('calendar export matches the selected trip, second boarding, delay, and local date', () => {
  const t = compare(index, q)[0];
  const link = 'https://example.com/' + tripLink(q, { sort: 'start', trip: tripKey(t) });
  const ics = calendarEvent(d, q, t, link);
  assert.ok(ics.split('\r\n').every((s) => Buffer.byteLength(s) <= 75));
  const body = ics.replaceAll('\r\n ', '');
  assert.ok(body.includes('DTSTART:20261228T200500Z'));
  assert.ok(body.includes('DTEND:20261228T213800Z'));
  assert.ok(body.includes('3:14 PM · Route 75'));
  assert.ok(body.includes('Mission Bend TC (#94)'));
  assert.ok(body.includes('5 min delay'));
  assert.ok(body.includes(link));
  assert.ok(!calendarEvent(d, q, t.scheduled, link).includes('simulated delay'));
});
test('calendar export handles the previous day and rejects ambiguous clock changes', () => {
  const trip = {
    first: { dep: -600, arr: 300, run: { id: '1', route: '002', head: 'Central' } },
    at: 300,
    end: 300,
  };
  const file = calendarEvent(d, { ...q, date: '2026-09-04' }, trip, 'https://example.com');
  assert.ok(file.includes('DTSTART:20260904T045000Z'));
  assert.ok(file.includes('DTEND:20260904T050500Z'));
  const dst = { ...trip, first: { ...trip.first, dep: 5400, arr: 9000 }, at: 9000, end: 9000 };
  assert.throws(() => calendarEvent(d, { ...q, date: '2026-11-01' }, dst, ''), /clock change/);
});

test('after-hours searches can jump to the next service and respect feed boundaries', () => {
  const night = { ...q, leave: '01:30' };
  assert.deepEqual(compare(search(d, night), night), []);
  const later = nextDeparture(d, night);
  assert.deepEqual(later, { date: '2026-12-28', leave: '04:45', label: '4:45 AM' });
  assert.ok(compare(search(d, { ...night, ...later }), night).length > 0);
  assert.equal(nextDeparture(d, { ...night, leave: '23:59' }).date, '2026-12-29');
  assert.equal(nextDeparture(d, { ...night, date: '2027-01-10' }), undefined);
});
