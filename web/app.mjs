import {
  scenarios,
  duration,
  firstMiss,
  number,
  prepare,
  query,
  readView,
  search,
  stopServices,
  time,
  tripKey,
  tripLink,
  defaultQuery,
} from './router.mjs';
import { routeMap } from './map.mjs';
import { stopFinder } from './stops.mjs';
const $ = (id) => document.getElementById(id);
const icon = (id) => '<svg aria-hidden="true"><use href="icons.svg#' + id + '"/></svg>';
const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
let data,
  q,
  map,
  index,
  last,
  selected,
  expanded,
  onTime = false,
  longList = false;
const name = (id) => esc(data.stops[id][0]);
const route = (leg) => number(leg.run.route);
const vehicle = (leg) => (data.routes[leg.run.route][2] === '0' ? 'train' : 'directions_bus');
function chip(leg, k = '') {
  return '<span class="chip ' + k + '">' + icon(vehicle(leg)) + route(leg) + '</span>';
}
function comparison(trip) {
  if (!q.delay) return '';
  const option = (type, label, arrival, active) => `
    <button type="button" data-view="${type}" aria-pressed="${active}">
      <span>${label}</span>
      <strong><span class="sr">Arrive </span>${time(arrival)}</strong>
    </button>`;
  let effect = trip.lost
    ? 'The delay adds ' + duration(trip.lost) + ' to your trip.'
    : 'Same arrival time with or without the delay.';
  if (trip.missed) {
    effect =
      'With the delay you miss the ' +
      time(trip.planned.dep) +
      ' connection at ' +
      name(trip.scheduled.hub) +
      (trip.lost
        ? ' and arrive ' + duration(trip.lost) + ' later.'
        : ', but still arrive on time.');
  }
  return `
    <div class="comparison" role="group" aria-label="Compare arrival times">
      ${option('scheduled', 'On time', trip.scheduled.end, onTime)}
      ${option('delayed', '+' + q.delay + ' min delay', trip.end, !onTime)}
    </div>
    <p class="effect">${effect}</p>`;
}
function details(trip) {
  const { first, hub, second, at, end, wait } = onTime ? trip.scheduled : trip;
  const item = (t, stop, info, kind = '') =>
    '<li class="' +
    kind +
    '"><time>' +
    time(t) +
    '</time><i class="' +
    (hub ? 'dual' : '') +
    '"></i><span>' +
    name(stop) +
    '<small>' +
    info +
    '</small></span></li>';
  const board = (leg) =>
    'Take ' +
    route(leg) +
    ' ' +
    esc(data.routes[leg.run.route][1]) +
    ' toward ' +
    esc(leg.run.head) +
    ' · ' +
    (leg.j - leg.i) +
    ' stops';
  return (
    comparison(trip) +
    '<ol class="details" aria-label="' +
    (onTime || !q.delay ? 'Scheduled' : 'Delayed') +
    ' itinerary">' +
    item(first.dep, q.from, board(first)) +
    (hub
      ? item(
          at,
          hub,
          duration(wait) + ' until departure, including ' + q.buffer + ' min to change.',
          'change',
        ) + item(second.dep, hub, board(second), 'next')
      : '') +
    item(end, q.to, 'Arrive at destination', 'last') +
    '</ol><button type="button" data-map>' +
    icon('my_location') +
    'View on map</button>'
  );
}
function render(motion) {
  const { choices, baseline } = scenarios(index, q);
  const best = choices[0];
  const original =
    baseline &&
    choices.find((t) => t.first.run.id === baseline.first.run.id && t.first.i === baseline.first.i);
  let insight = '';
  if (baseline?.second) {
    const cut = Math.floor((baseline.wait - q.buffer * 60) / 60);
    const when = time(baseline.first.dep);
    if (original && best && original.end > best.end && original.first.dep > best.first.dep) {
      insight =
        'Leaving at ' +
        time(best.first.dep) +
        ' instead of ' +
        when +
        ' gets you there ' +
        duration(original.end - best.end) +
        ' earlier.';
    } else if (q.delay <= cut) {
      insight =
        'The ' +
        when +
        ' departure can run ' +
        cut +
        ' min late and still make the ' +
        time(baseline.second.dep) +
        ' connection.';
    } else if (!original) {
      insight = 'The ' + when + ' departure has no remaining connection with this delay.';
    } else if (original.end > baseline.end) {
      insight =
        'The ' +
        when +
        ' departure now arrives ' +
        duration(original.end - baseline.end) +
        ' later than scheduled.';
    }
  }
  const cutoff = firstMiss(baseline, q.buffer);
  $('cutoff').hidden = !cutoff || cutoff === q.delay;
  $('deadline').hidden = !cutoff;
  if (cutoff) {
    $('cutoff').style.setProperty('--cutoff', (cutoff / 30) * 100 + '%');
    $('deadline').textContent = time(baseline.first.dep) + ' misses at +' + cutoff + ' min';
  } else {
    $('deadline').textContent = '';
  }
  $('impact').hidden = !insight && !cutoff;
  $('insight').textContent = insight;
  if (!choices.some((t) => tripKey(t) === selected)) {
    selected = best && tripKey(best);
    expanded = false;
    onTime = false;
  }
  const picked = choices.find((t) => tripKey(t) === selected);
  const shown = onTime ? picked.scheduled : picked;
  const view =
    shown &&
    [
      tripKey(shown),
      shown.first.j,
      shown.hub,
      shown.second?.run.id,
      shown.second?.i,
      shown.second?.j,
      onTime,
    ].join('/');
  if (last !== view) {
    map.update(shown, onTime);
    last = view;
  } else map.retime(shown);
  if ($('sort').value === 'start') choices.sort((a, b) => a.first.dep - b.first.dep);
  if ($('sort').value === 'duration')
    choices.sort((a, b) => a.end - a.first.dep - (b.end - b.first.dep));
  const visible = longList ? choices : choices.slice(0, 5);
  if (best && !visible.includes(best)) visible.push(best);
  if (picked && !visible.includes(picked)) visible.push(picked);
  $('status').textContent = choices.length
    ? ''
    : q.from === q.to
      ? 'Choose two different stops.'
      : 'No direct or single-transfer trip found in the next 90 minutes. Try another time, a nearby stop or an example.';
  $('more').hidden = choices.length <= 5;
  $('more').textContent = longList
    ? 'Show fewer departures'
    : 'All ' + choices.length + ' departures';
  $('trips').innerHTML = visible
    .map((t) => {
      const active = t === picked;
      const preview = active && onTime;
      const { first, second, hub, end, wait, missed } = preview ? t.scheduled : t;
      const flag = preview
        ? '<span class="flag">On time</span>'
        : t === best
          ? '<span class="flag">Best arrival</span>'
          : missed
            ? '<span class="flag late">Missed' +
              (t.lost
                ? ' · +' + (t.lost < 60 ? duration(t.lost) : Math.round(t.lost / 60) + ' min')
                : '') +
              '</span>'
            : '';
      return (
        '<article class="trip" ' +
        (active ? 'data-active' : '') +
        '><button class="card" data-key="' +
        tripKey(t) +
        '" aria-expanded="' +
        !!(active && expanded) +
        '"><span><span class="itinerary"><span class="time">' +
        time(first.dep) +
        icon('arrow_forward') +
        time(Math.round(end / 60) * 60) +
        '</span>' +
        flag +
        '</span><span class="meta">' +
        chip(first) +
        (hub ? icon('chevron_right') + chip(second, 'second') : '') +
        '<span class="via">' +
        (hub ? duration(wait) + ' at ' + name(hub) : 'Direct · ' + (first.j - first.i) + ' stops') +
        '</span></span></span><span class="total">' +
        duration(end - first.dep) +
        '</span>' +
        icon('keyboard_arrow_down') +
        '</button>' +
        (active && expanded ? details(t) : '') +
        '</article>'
      );
    })
    .join('');
  if (motion) document.querySelector('.trip[data-active]')?.classList.add(motion);
  const link = tripLink(q, { sort: $('sort').value, trip: expanded && selected, onTime });
  if (link !== location.hash) history.replaceState(null, '', link);
}
function sync() {
  $('amount').textContent = q.delay === 0 ? 'On time' : '+' + q.delay + ' min';
  $('delay').style.setProperty('--at', (q.delay / 30) * 100 + '%');
  $('delay').setAttribute('aria-valuetext', q.delay + ' minutes late');
}
function plan(view = {}) {
  for (const field of ['from', 'to']) {
    $(field).querySelector('b').textContent = data.stops[q[field]][0];
    $(field).querySelector('small').textContent =
      (field === 'from' ? 'From' : 'To') + ' · Stop ' + q[field];
  }
  for (const field of ['leave', 'date', 'buffer', 'delay']) $(field).value = q[field];
  longList = false;
  if (view.sort) $('sort').value = view.sort;
  selected = view.trip;
  expanded = !!selected;
  onTime = !!(expanded && view.onTime && q.delay);
  last = null;
  index = search(data, q);
  sync();
  render();
  if (expanded) revealTrip();
}
function revealTrip() {
  const card = document.querySelector('.trip[data-active] .card');
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'start' });
}
$('trips').onclick = (e) => {
  const toggle = e.target.closest('[data-view]');
  if (toggle) {
    if (toggle.getAttribute('aria-pressed') === 'true') return;
    onTime = toggle.dataset.view === 'scheduled';
    render('switching');
    document.querySelector('[data-view][aria-pressed="true"]').focus({ preventScroll: true });
    return;
  }
  if (e.target.closest('[data-map]')) {
    map.fit();
    $('map-caption').focus({ preventScroll: true });
    $('map').scrollIntoView({ block: 'center' });
    return;
  }
  const btn = e.target.closest('[data-key]');
  if (!btn) return;
  expanded = selected === btn.dataset.key ? !expanded : true;
  selected = btn.dataset.key;
  onTime = false;
  render(expanded ? 'opening' : undefined);
  const newBtn = document.querySelector('.trip[data-active] button');
  newBtn.focus({ preventScroll: true });
  if (newBtn.getBoundingClientRect().top < 0) newBtn.scrollIntoView({ block: 'start' });
};
$('map-caption').onclick = () => {
  if (!selected) return;
  expanded = true;
  render('opening');
  revealTrip();
};
$('swap').onclick = () => {
  [q.from, q.to] = [q.to, q.from];
  plan();
};
$('sort').onchange = () => {
  if (index) render();
};
$('more').onclick = () => {
  longList = !longList;
  render();
  if (!longList) $('sort').scrollIntoView({ block: 'center' });
};
for (const field of ['leave', 'date']) {
  $(field).onchange = () => {
    if ($(field).checkValidity()) {
      q[field] = $(field).value;
      plan();
    } else $(field).reportValidity();
  };
  $(field).onblur = () => {
    if (!$(field).checkValidity()) $(field).value = q[field];
  };
}
for (const field of ['buffer', 'delay'])
  $(field).oninput = () => {
    q[field] = Number($(field).value);
    onTime = false;
    sync();
    if (!expanded) selected = undefined;
    render();
  };
function dialog(title, html) {
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = html;
  $('sheet').setAttribute('aria-labelledby', 'sheet-title');
  $('sheet').showModal();
}
$('close').onclick = () => $('sheet').close();
$('about').onclick = () =>
  dialog(
    'How it works',
    '<p>Compare scheduled Houston trips with a delay on the first vehicle. Arrival summaries round to the nearest minute. The first vehicle leaves on time, then loses the selected number of minutes. Connecting vehicles follow the timetable.</p><p>Open a departure to compare the on-time and delayed itineraries. Each shows the fastest arrival for that departure. The transfer stop can change. Choose View on map to see the route and tap the map caption to return.</p><p>We search the next 90 minutes of departures. A transfer must use the same stop ID and allow your chosen time to change. Walking between different stops, cancellations, live delays and fares are excluded.</p><p>Play route runs a compressed simulation. Each leg follows the timetable, spreading any delay across the first ride. The striped section marks a wait. Drag the timeline to inspect stops. Reduced motion steps through them.</p><p>Choose a date in the published snapshot, August 30, 2026 to January 9, 2027. A +1 marks the next calendar day. Connections must depart within 24 hours of your search time. Trips beyond the snapshot may be missing. The map uses scheduled paths over Harris County roads.</p><p><a href="https://api-portal.ridemetro.org/" target="_blank" rel="noopener">Houston timetable source</a> · <a href="https://github.com/Samim-LTD/transfer" target="_blank" rel="noopener">View on GitHub</a></p>',
  );
$('examples').onclick = () => {
  const samples = [
    ['74', '7884', 'Change at Mission Bend'],
    ['74', '11025', 'Switch transfer stops on the 2:10 PM trip', '12058937-30'],
    ['77', '11025', 'Cross town to the medical center'],
    ['79', '10585', 'Connect to Northline'],
    ['94', '88', 'Head north to Addicks'],
  ];
  dialog(
    'Example trips',
    samples
      .map(
        ([from, to, title], i) =>
          '<button data-example="' +
          i +
          '">' +
          title +
          '<small>' +
          name(from) +
          ' → ' +
          name(to) +
          '</small></button>',
      )
      .join(''),
  );
  for (const b of document.querySelectorAll('[data-example]'))
    b.onclick = () => {
      const [from, to, , trip] = samples[b.dataset.example];
      q = { ...defaultQuery, from, to };
      $('sheet').close();
      plan({ sort: 'start', trip });
    };
};
for (const field of ['from', 'to'])
  $(field).onclick = () => {
    dialog(
      field === 'from' ? 'Starting stop' : 'Destination stop',
      '<input type="search" aria-label="Stop name or ID, or route number" id="stop-search" placeholder="Stop name, ID or route number" autocomplete="off"><div id="matches"></div>',
    );
    const services = stopServices(data, q.date, field);
    const find = stopFinder(data, services);
    const popular = ['74', '94', '7884', '11025', '77', '10585', '79', '88', '11662'];
    function populate() {
      const term = $('stop-search').value.trim();
      const matches = term
        ? find(term)
        : popular.map((id) => ({ id, routes: [...(services.get(id) || [])] }));
      $('matches').innerHTML =
        matches
          .map(({ id, routes }) => {
            const hint = routes.length
              ? routes.slice(0, 2).join(' · ') +
                (routes.length > 2 ? ' +' + (routes.length - 2) + ' more' : '')
              : 'No scheduled ' + (field === 'from' ? 'pickups' : 'drop-offs') + ' on this date';
            return (
              '<button data-id="' +
              esc(id) +
              '">' +
              name(id) +
              '<small>Stop ' +
              esc(id) +
              ' · ' +
              esc(hint) +
              '</small></button>'
            );
          })
          .join('') || '<p>No stops match this search.</p>';
      $('matches').scrollTop = 0;
    }
    populate();
    $('stop-search').focus();
    $('stop-search').oninput = populate;
    $('stop-search').onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') $('matches').firstElementChild?.click();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        $('matches').querySelector('button')?.focus();
      }
    };
    $('matches').onkeydown = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const next =
        e.key === 'ArrowDown'
          ? e.target.nextElementSibling
          : e.target.previousElementSibling || $('stop-search');
      next?.focus();
    };
    $('matches').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      q[field] = b.dataset.id;
      $('sheet').close();
      plan();
    };
  };
let snackTimer;
$('share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('snack').textContent = 'Trip link copied';
    $('snack').hidden = false;
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => ($('snack').hidden = true), 2400);
  } catch {
    dialog('Share trip', '<input aria-label="Trip link" readonly id="link">');
    $('link').value = location.href;
    $('link').select();
  }
};
async function load(name) {
  const res = await fetch('./' + name + '.bin');
  if (!res.ok) throw Error('No timetable');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 31) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
async function start() {
  data = prepare(await load('schedule'));
  map = routeMap(document.querySelector('canvas'), data);
  const dates = Object.keys(data.days);
  $('date').min = dates[0];
  $('date').max = dates.at(-1);
  for (let i = 1; i <= 15; i++) $('buffer').add(new Option(i + ' min', i));
  for (const control of document.querySelectorAll('[disabled]')) control.disabled = false;
  function restoreTrip() {
    const params = new URLSearchParams(location.hash.slice(1));
    q = query(data, params);
    plan(readView(params));
  }
  restoreTrip();
  window.addEventListener('hashchange', restoreTrip);
  const [lines, roads] = await Promise.allSettled([
    load('lines').then(map.geometry),
    load('streets').then(map.background),
  ]);
  if (lines.status === 'rejected' || roads.status === 'rejected') map.incomplete();
}
start().catch((e) => {
  console.error(e);
  $('status').textContent =
    'The timetable could not load. Reload in a current browser to try again.';
});
