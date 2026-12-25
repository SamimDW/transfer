import {
  scenarios,
  nextDeparture,
  duration,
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
import {
  leaveNow,
  calendarDate,
  calendarEvent,
  nearby,
  readSaved,
  writeSaved,
} from './commute.mjs';
import { timeline } from './timeline.mjs';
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
  itinerary,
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
function stopList(part) {
  const stops = part.stops.slice(1, -1);
  if (!stops.length) return '';
  return (
    '<details class="calling"><summary>' +
    stops.length +
    ' intermediate ' +
    (stops.length === 1 ? 'stop' : 'stops') +
    '</summary>' +
    '<ul>' +
    stops
      .map(
        ({ id, arrive }) =>
          '<li><time>' +
          time(Math.round(arrive)) +
          '</time><span>' +
          name(id) +
          ' · #' +
          esc(id) +
          '</span></li>',
      )
      .join('') +
    '</ul></details>'
  );
}
function details(trip) {
  const plan = timeline(data, onTime ? trip.scheduled : trip);
  const { first, hub, second, at, end, wait } = onTime ? trip.scheduled : trip;
  const item = (t, stop, info, kind = '') =>
    '<li class="' +
    kind +
    '"><time>' +
    time(t) +
    '</time><i class="' +
    (hub ? 'dual' : '') +
    '"></i><div>' +
    name(stop) +
    '<div class="leg-info">' +
    info +
    '</div></div></li>';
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
    item(first.dep, q.from, board(first) + stopList(plan.first)) +
    (hub
      ? item(
          at,
          hub,
          duration(wait) + ' until departure, including ' + q.buffer + ' min to change.',
          'change',
        ) + item(second.dep, hub, board(second) + stopList(plan.second), 'next')
      : '') +
    item(end, q.to, 'Arrive at destination', 'last') +
    '</ol><div class="trip-actions"><button type="button" data-calendar>' +
    icon('calendar_add_on') +
    'Add to calendar</button><button type="button" data-map>' +
    icon('my_location') +
    'View on map</button></div>'
  );
}
function render(motion) {
  const { choices, baseline, cutoff, deadline } = scenarios(index, q);
  const arrive = q.mode === 'arrive';
  const best = choices[0];
  const original =
    baseline &&
    choices.find((t) => t.first.run.id === baseline.first.run.id && t.first.i === baseline.first.i);
  let insight = '';
  if (arrive && best) {
    const when = (seconds) =>
      seconds < 0 ? time(seconds + 86400) + ' the day before' : time(seconds);
    const slack = deadline - best.end;
    insight =
      'Leave at ' +
      when(best.first.dep) +
      ' to arrive ' +
      (slack === 0
        ? 'right at ' + time(deadline)
        : 'at ' + when(best.end) + ', ' + duration(slack) + ' early') +
      '.';
  } else if (arrive && baseline) {
    insight =
      'No trip makes the deadline with this delay. The ' +
      time(baseline.first.dep) +
      ' departure works on schedule.';
  } else if (baseline?.second) {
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
    } else if (!q.delay && !cut) {
      insight =
        'The ' +
        when +
        ' departure has less than a minute to spare for the ' +
        time(baseline.second.dep) +
        ' connection.';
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
  $('cutoff').hidden = !cutoff || cutoff === q.delay;
  $('deadline').hidden = !cutoff;
  if (cutoff) {
    $('cutoff').style.setProperty('--cutoff', (cutoff / 30) * 100 + '%');
    $('deadline').textContent =
      time(baseline.first.dep) +
      (arrive ? ' misses the deadline at +' : ' misses at +') +
      cutoff +
      ' min';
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
  itinerary = shown;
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
  if (arrive && $('sort').value === 'arrival') choices.sort((a, b) => b.end - a.end);
  if (!arrive && $('sort').value === 'start') choices.sort((a, b) => a.first.dep - b.first.dep);
  if ($('sort').value === 'duration')
    choices.sort((a, b) => a.end - a.first.dep - (b.end - b.first.dep));
  const visible = longList ? choices : choices.slice(0, 5);
  if (best && !visible.includes(best)) visible.push(best);
  if (picked && !visible.includes(picked)) visible.push(picked);
  let empty = '';
  if (!Object.hasOwn(data.days, q.date))
    empty = 'No timetable for this date. Choose another travel date or an example.';
  else if (q.from === q.to) empty = 'Choose two different stops.';
  else if (!choices.length) {
    empty = arrive
      ? 'No direct or single-transfer trip reaches ' +
        data.stops[q.to][0] +
        ' by ' +
        time(deadline) +
        ' from departures in the previous 24 hours. Try a later deadline or a nearby stop.'
      : 'No direct or single-transfer trip found in the next 90 minutes. Try another time, a nearby stop or an example.';
  }
  $('status').textContent = empty;
  if (!choices.length) {
    const next = nextDeparture(data, q);
    if (next) {
      const button = document.createElement('button');
      button.className = 'tonal';
      button.textContent =
        'Next departure · ' +
        next.label +
        (next.date === q.date ? '' : ' on ' + calendarDate(next.date));
      button.onclick = () => {
        q.date = next.date;
        q.leave = next.leave;
        plan({ sort: 'start' });
        $('sort').focus({ preventScroll: true });
      };
      $('status').append(button);
    }
  }
  $('sort').disabled = !choices.length;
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
          ? '<span class="flag">' + (arrive ? 'Latest departure' : 'Best arrival') + '</span>'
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
        time(arrive ? end : Math.round(end / 60) * 60) +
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
  showSaved(link);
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
  const arrive = q.mode === 'arrive';
  $('leave-after').setAttribute('aria-pressed', String(!arrive));
  $('arrive-by').setAttribute('aria-pressed', String(arrive));
  $('time-label').textContent = arrive ? 'Arrive by' : 'Leave after';
  $('sort-start').textContent = arrive ? 'Latest departure' : 'Earliest departure';
  $('sort-arrival').textContent = arrive ? 'Latest arrival' : 'Earliest arrival';
  const validDate = Object.hasOwn(data.days, q.date);
  $('date-warning').hidden = validDate;
  $('date-warning').textContent = validDate
    ? ''
    : 'Choose a date from ' + $('date').min + ' through ' + $('date').max + '.';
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
  if (e.target.closest('[data-calendar]')) return downloadCalendar();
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
for (const [id, mode] of [
  ['leave-after', 'leave'],
  ['arrive-by', 'arrive'],
]) {
  $(id).onclick = () => {
    if (q.mode === mode) return;
    q.mode = mode;
    plan({ sort: 'start' });
  };
}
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
    if ($(field).checkValidity() || (field === 'date' && $(field).value)) {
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
    '<p>Compare scheduled Houston trips with a delay on the first vehicle. Leave-after arrival summaries round to the nearest minute. The first vehicle leaves on time, then loses the selected number of minutes. Connecting vehicles follow the timetable.</p><p>Open a departure to compare the on-time and delayed itineraries. Each shows the fastest arrival for that departure. The transfer stop can change. Choose View on map to see the route and tap the map caption to return.</p><p>Leave after checks departures in the next 90 minutes. Arrive by checks the preceding 24 hours and recommends the last departure that reaches your destination on time, including the delay. A transfer must use the same stop ID and allow your chosen time to change. Walking between different stops, cancellations, live delays and fares are excluded.</p><p>Now uses the next full minute in Houston. Find nearby stops in either stop picker. Location is optional and stays on the device. Bookmark a search to keep it in this browser. Add to calendar exports the itinerary you are viewing, including any simulated delay.</p><p>Play route runs a compressed simulation. Each leg follows the timetable, spreading any delay across the first ride. The striped section marks a wait. Drag the timeline to inspect stops. Reduced motion steps through them.</p><p>Choose a date from ' +
      calendarDate($('date').min) +
      ' to ' +
      calendarDate($('date').max) +
      '. A −1 marks the previous day. A +1 marks the next day. Connections must depart within 24 hours of your search time. Trips beyond the snapshot may be missing. The map uses scheduled paths over Harris County roads.</p><p><a href="https://api-portal.ridemetro.org/" target="_blank" rel="noopener">Houston timetable source</a> · <a href="https://github.com/Samim-LTD/transfer" target="_blank" rel="noopener">View on GitHub</a></p>',
  );
$('examples').onclick = () => {
  const samples = [
    ['74', '7884', 'Change at Mission Bend'],
    ['74', '7884', 'Make a 3:40 PM deadline', undefined, '15:40'],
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
      const [from, to, , trip, deadline] = samples[b.dataset.example];
      q = { ...defaultQuery, from, to };
      if (deadline) {
        q.mode = 'arrive';
        q.leave = deadline;
      }
      $('sheet').close();
      plan({ sort: 'start', trip });
    };
};
for (const field of ['from', 'to'])
  $(field).onclick = () => {
    dialog(
      field === 'from' ? 'Starting stop' : 'Destination stop',
      '<input type="search" aria-label="Stop name or ID, or route number" id="stop-search" placeholder="Stop name, ID or route number" autocomplete="off"><button id="nearby">' +
        icon('near_me') +
        'Find stops near me</button><small id="geo" role="status">Distance is calculated on your device.</small><div id="matches"></div>',
    );
    const services = stopServices(data, q.date, field);
    const find = stopFinder(data, services);
    const popular = ['74', '94', '7884', '11025', '77', '10585', '79', '88', '11662'];
    function populate(near) {
      const term = $('stop-search').value.trim();
      const matches =
        near ||
        (term
          ? find(term)
          : popular
              .filter((id) => data.stops[id])
              .map((id) => ({ id, routes: [...(services.get(id) || [])] })));
      $('matches').innerHTML =
        matches
          .map(({ id, routes, miles }) => {
            const hint = routes.length
              ? routes.slice(0, 2).join(' · ') +
                (routes.length > 2 ? ' +' + (routes.length - 2) + ' more' : '')
              : 'No scheduled ' + (field === 'from' ? 'pickups' : 'drop-offs') + ' on this date';
            return (
              '<button data-id="' +
              esc(id) +
              '">' +
              name(id) +
              '<small>' +
              (miles === undefined ? '' : miles.toFixed(2) + ' mi · ') +
              'Stop ' +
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
    const near = $('nearby'),
      geo = $('geo');
    let request = 0;
    $('stop-search').oninput = () => {
      request++;
      near.disabled = false;
      geo.textContent = 'Distance is calculated on your device.';
      populate();
    };
    near.onclick = () => {
      if (!Object.hasOwn(data.days, q.date)) {
        geo.textContent = 'Choose a date covered by the timetable first.';
        return;
      }
      if (!navigator.geolocation) {
        geo.textContent = 'Location unavailable. Search by stop name or ID.';
        return;
      }
      const current = ++request;
      const active = () => current === request && near.isConnected && $('sheet').open;
      near.disabled = true;
      geo.textContent = 'Finding your nearest stops…';
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (!active()) return;
          near.disabled = false;
          const stops = nearby(data, services, coords);
          if (!stops.length) {
            geo.textContent = 'No active stops within 3 miles. Search by name or ID instead.';
            return;
          }
          $('stop-search').value = '';
          geo.textContent = 'Straight-line distance · Check the direction before boarding.';
          populate(stops);
        },
        () => {
          if (!active()) return;
          near.disabled = false;
          geo.textContent = 'Could not get your location. Search by stop name or ID.';
        },
        { timeout: 10000, maximumAge: 60000 },
      );
    };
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
function notify(message) {
  $('snack').textContent = message;
  $('snack').hidden = false;
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => ($('snack').hidden = true), 3400);
}
function savedTrips() {
  try {
    return readSaved(data, localStorage);
  } catch {
    return null;
  }
}
function showSaved(link) {
  const saved = !!savedTrips()?.some((item) => item.link === link);
  $('save').setAttribute('aria-pressed', String(saved));
  $('save').setAttribute('aria-label', saved ? 'Unsave trip' : 'Save trip');
  $('save').title = saved ? 'Remove from saved trips' : 'Save this trip';
  $('save').innerHTML = icon(saved ? 'bookmark' : 'bookmark_add');
  $('save').disabled = q.from === q.to || !Object.hasOwn(data.days, q.date);
}
function changeSaved(link) {
  const trips = savedTrips();
  if (!trips) {
    notify('Browser storage is unavailable. Use Share to keep the trip link.');
    return;
  }
  const links = trips.map((x) => x.link);
  const exists = links.includes(link);
  try {
    writeSaved(exists ? links.filter((x) => x !== link) : [link, ...links], localStorage);
    showSaved(location.hash);
    if (!$('sheet').open) notify(exists ? 'Trip removed' : 'Trip saved on this device');
  } catch (e) {
    dialog(
      'Could not save trip',
      '<p>' + esc(e.message) + '</p><p>Use Share to keep the trip link.</p>',
    );
  }
}
$('save').onclick = () => changeSaved(location.hash);
window.addEventListener('storage', () => {
  if (data && q) showSaved(location.hash);
});
function openSaved() {
  const trips = savedTrips();
  const today = leaveNow().date;
  const rows = trips
    ?.map(({ q, view }, i) => {
      const [h, m] = q.leave.split(':').map(Number);
      const delay = q.delay ? ' · +' + q.delay + ' min' : ' · On time';
      return (
        '<article class="saved-trip"><button data-load="' +
        i +
        '">' +
        name(q.from) +
        ' → ' +
        name(q.to) +
        '<small>' +
        calendarDate(q.date) +
        ' · ' +
        (q.mode === 'arrive' ? 'Arrive by ' : 'Leave after ') +
        time(h * 3600 + m * 60) +
        delay +
        ' · ' +
        q.buffer +
        ' min to change' +
        (view.trip ? ' · Selected departure' : '') +
        '</small></button>' +
        '<div><button data-today="' +
        i +
        '">Use today</button><button data-remove="' +
        i +
        '" aria-label="Remove saved trip ' +
        (i + 1) +
        '">' +
        icon('delete') +
        '</button></div></article>'
      );
    })
    .join('');
  dialog(
    'Saved trips',
    rows
      ? '<p>Open the original trip or use the same stops and time today.</p>' + rows
      : trips
        ? '<p>Use the bookmark beside Plan a trip to save your stops, timing and delay on this device.</p>'
        : '<p>Browser storage is unavailable. Use Share to keep a link instead.</p>',
  );
  for (const b of document.querySelectorAll('.saved-trip button'))
    b.onclick = () => {
      if (b.hasAttribute('data-remove')) {
        changeSaved(trips[b.dataset.remove].link);
        openSaved();
        return;
      }
      const reuse = b.hasAttribute('data-today');
      const saved = trips[b.dataset.today ?? b.dataset.load];
      q = { ...saved.q };
      if (reuse) q.date = today;
      $('sheet').close();
      plan(reuse ? { sort: saved.view.sort } : saved.view);
    };
}
$('saved').onclick = openSaved;
$('leave-now').onclick = () => {
  Object.assign(q, leaveNow());
  plan({ sort: 'start' });
  if (Object.hasOwn(data.days, q.date)) notify('Using the next full minute in Houston');
};
function downloadCalendar() {
  if (!itinerary) return;
  try {
    const content = calendarEvent(data, q, itinerary, location.href);
    const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'transfer-' + q.date + '.ics';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify('Open the .ics file in your calendar');
  } catch (e) {
    notify(e.message);
  }
}
$('share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    notify('Trip link copied');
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
  $('coverage').textContent =
    (Object.hasOwn(data.days, leaveNow().date)
      ? 'Timetable through '
      : 'Archived timetable through ') +
    calendarDate(dates.at(-1)) +
    '.';
  $('date').min = dates[0];
  $('date').max = dates.at(-1);
  for (let i = 1; i <= 15; i++) $('buffer').add(new Option(i + ' min', i));
  for (const control of document.querySelectorAll('[disabled]')) control.disabled = false;
  function restoreTrip() {
    const params = new URLSearchParams(location.hash.slice(1));
    q = query(data, params);
    if (!params.size) {
      const now = leaveNow();
      if (Object.hasOwn(data.days, now.date)) {
        Object.assign(q, now, { delay: 0 });
        if (!scenarios(search(data, q), q).choices.length) {
          const next = nextDeparture(data, q);
          if (next) {
            q.date = next.date;
            q.leave = next.leave;
            notify('No departures in 90 minutes. Showing the next available trip.');
          }
        }
      } else {
        if (!Object.hasOwn(data.days, q.date)) q.date = dates.at(-1);
        notify('No timetable for today. Showing a dated example.');
      }
    }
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
