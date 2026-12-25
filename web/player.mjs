import { time, duration, number } from './router.mjs';
import { timeline, sample, nextStop } from './timeline.mjs';

const get = (id) => document.getElementById(id);
const set = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};
const icon = (el, id) => {
  const use = el.querySelector('use');
  if (use.getAttribute('href') !== 'icons.svg#' + id) use.setAttribute('href', 'icons.svg#' + id);
};

// Updating the vehicle only changes a compositor transform. Roads, route
// lines, stop labels and water remain on the existing map canvas.
export function routePlayer(data, fit, project) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const transport = get('transport'),
    play = get('play'),
    label = play.querySelector('span');
  const clock = get('sim-clock'),
    stamp = clock.querySelector('time'),
    marker = get('marker');
  const replay = get('replay'),
    phase = get('phase'),
    waypoint = get('waypoint');
  const seek = get('seek'),
    rail = get('rail'),
    announcement = get('announcement');
  let trip,
    plan,
    ms = 0,
    frame,
    origin,
    point,
    lastMode;

  function updateButton() {
    const done = plan && ms >= plan.total;
    const text = done
      ? 'Replay'
      : reduce.matches
        ? plan
          ? 'Next stop'
          : 'Step route'
        : frame
          ? 'Pause'
          : plan
            ? 'Resume'
            : 'Play route';
    set(label, text);
    icon(play, done ? 'replay' : reduce.matches ? 'skip_next' : frame ? 'pause' : 'play_arrow');
    play.dataset.state = frame ? 'playing' : done ? 'done' : 'ready';
    play.setAttribute('aria-expanded', String(!!plan));
  }

  function pause() {
    if (frame) cancelAnimationFrame(frame);
    frame = undefined;
    updateButton();
  }

  function reset(selected) {
    trip = selected;
    ms = 0;
    plan = point = lastMode = undefined;
    pause();
    set(announcement, '');
    transport.hidden = !trip;
    marker.hidden = clock.hidden = replay.hidden = true;
  }

  // Panning, zooming and late-arriving shape data must also move a paused marker.
  function position() {
    if (!point) return;
    const [x, y] = project(point.index, point.distance);
    marker.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  }

  function render() {
    point = sample(plan, ms);
    position();
    const { mode, index, clock: seconds, passed, count, stop, next, remaining } = point;
    const run = index === 0 ? trip.first.run : trip.second.run;
    const route = (trip.second ? 'Leg ' + (index + 1) + ' · ' : '') + 'Route ' + number(run.route);
    const key = mode + index;
    const title =
      mode === 'wait'
        ? 'Transfer · ' + duration(trip.wait) + ' wait'
        : mode === 'arrived'
          ? 'Arrived · ' + duration(trip.end - trip.first.dep) + ' trip'
          : route + ' · ' + passed + ' of ' + count + ' stops';
    const location =
      mode === 'wait'
        ? data.stops[stop][0] + ' · ' + duration(Math.max(1, Math.ceil(remaining))) + ' left'
        : mode === 'arrived'
          ? data.stops[stop][0]
          : !frame && seconds <= plan[index ? 'second' : 'first'].stops[passed].leave + 1e-6
            ? data.stops[stop][0]
            : 'Next · ' + data.stops[next][0];
    const textTime = time(frame ? Math.floor(seconds / 60) * 60 : Math.round(seconds));
    set(stamp, textTime);
    set(phase, title);
    set(waypoint, location);
    const fraction = ms / plan.total;
    const progress = String(Math.round(fraction * Number(seek.max)));
    if (seek.value !== progress) seek.value = progress;
    rail.style.setProperty('--progress', fraction * 100 + '%');
    const description = textTime + ' · ' + title + ' · ' + location;
    if (seek.getAttribute('aria-valuetext') !== description)
      seek.setAttribute('aria-valuetext', description);
    if (key !== lastMode) {
      marker.dataset.mode = mode === 'ride' && index ? 'second' : mode;
      icon(
        marker,
        mode === 'arrived'
          ? 'check'
          : mode === 'wait'
            ? 'schedule'
            : data.routes[run.route][2] === '0'
              ? 'train'
              : 'directions_bus',
      );
    }
    if (key !== lastMode || (!frame && document.activeElement !== seek))
      set(announcement, description);
    lastMode = key;
  }

  function tick(now) {
    ms = Math.min(plan.total, Math.max(0, now - origin));
    frame = ms < plan.total ? requestAnimationFrame(tick) : undefined;
    render();
    if (!frame) updateButton();
  }

  function start() {
    if (!plan) {
      plan = timeline(data, trip);
      rail.style.setProperty('--first', (plan.first.length / plan.total) * 100 + '%');
      rail.style.setProperty(
        '--second',
        ((plan.second?.offset ?? plan.total) / plan.total) * 100 + '%',
      );
      marker.hidden = clock.hidden = replay.hidden = false;
      fit();
      replay.scrollIntoView({ block: 'nearest' });
    } else if (ms >= plan.total) {
      ms = 0;
      fit();
    } else if (reduce.matches) {
      ms = nextStop(plan, ms);
    }
    if (!reduce.matches) {
      origin = performance.now() - ms;
      frame = requestAnimationFrame(tick);
    }
    render();
    updateButton();
  }
  play.onclick = () => {
    if (!frame) start();
    else {
      pause();
      render();
    }
  };
  get('reset').onclick = () => {
    reset(trip);
    fit();
    play.focus({ preventScroll: true });
  };
  get('finish').onclick = () => {
    if (!plan) return;
    ms = plan.total;
    pause();
    render();
  };
  seek.oninput = () => {
    if (!plan) return;
    ms = (plan.total * Number(seek.value)) / Number(seek.max);
    pause();
    render();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && frame) {
      pause();
      render();
    }
  });
  reduce.addEventListener('change', () => {
    pause();
    if (plan) render();
  });
  return { reset, position };
}
