// The feed mixes "TC" with "Transit Center", "Rd" with "Road" and so on.
// Expand both sides so partial words and the actual street names still work.
const words = new Map(
  Object.entries({
    tc: 'transit center',
    tmc: 'texas medical center',
    st: 'street',
    ave: 'avenue',
    rd: 'road',
    blvd: 'boulevard',
    dr: 'drive',
    ln: 'lane',
    pkwy: 'parkway',
    hwy: 'highway',
    fwy: 'freeway',
    n: 'north',
    s: 'south',
    e: 'east',
    w: 'west',
  }),
);

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/\bp\s*&\s*r\b/g, 'park ride')
    .replace(/\bpark and ride\b/g, 'park ride')
    .replace(/\b[a-z]+\b/g, (w) => words.get(w) || w)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Prepare once when the picker opens. Route filters use the selected date
// and whether the rider intends to board or get off at this stop.
export function stopFinder(data, services) {
  const rows = Object.entries(data.stops).map(([id, [name]]) => ({
    id,
    text: normalize(name),
    routes: [...(services.get(id) || [])],
  }));
  return (value) => {
    const normalized = normalize(value.replace(/^\s*#(?=\d)/, 'stop '));
    if (!normalized) return [];
    const route = normalized.match(/\b(?:route|bus|rail) 0*(\d+)\b/);
    const explicitStop = normalized.match(/^stop (\d+)$/);
    const terms = normalized.replace(route?.[0] || explicitStop?.[0] || '', '').trim();
    const tokens = terms.split(' ').filter(Boolean);
    const digits = /^\d+$/.test(terms);
    const line = route?.[1] || (!explicitStop && digits ? terms : '');
    const wanted = (label) => label.startsWith(line + ' ') || label === line;
    const results = [];
    for (const { id, text, routes } of rows) {
      if (explicitStop && !id.startsWith(explicitStop[1])) continue;
      const matchesRoute = line && routes.some(wanted);
      if (route && !matchesRoute) continue;
      const byId = !!explicitStop || (!route && digits && id.startsWith(terms));
      if (!byId && !(digits && !route && matchesRoute) && !tokens.every((w) => text.includes(w)))
        continue;
      const exact = id === (explicitStop?.[1] || terms) || text === terms;
      const station = /\b(?:transit center|park ride|station)\b/.test(text);
      const rank = exact
        ? 0
        : station && matchesRoute
          ? 1
          : byId || (terms && text.startsWith(terms))
            ? 2
            : station
              ? 3
              : 4;
      results.push({ id, routes, matchesRoute, rank, active: routes.length > 0 });
    }
    results.sort((a, b) => a.rank - b.rank || b.active - a.active);
    return results.slice(0, 50).map(({ id, routes, matchesRoute }) => {
      if (!matchesRoute) return { id, routes };
      // Put the requested line first even when the hub serves many routes.
      return {
        id,
        routes: [...routes.filter(wanted), ...routes.filter((label) => !wanted(label))],
      };
    });
  };
}
