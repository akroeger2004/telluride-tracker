/* Trail map page: Telluride's real runs and lifts on a topographic map, colored with today's
   status from the tracker. The run and lift shapes come from OpenStreetMap
   (assets/telluride-ski-map.geojson, written by tools/fetch_osm_map.py); the base map is
   OpenTopoMap, drawn with the Leaflet library. Each snow-report run is matched to the mapped run
   with the same name ("See Forever - Upper" -> "See Forever", "Boomerang - Lower" -> "Lower
   Boomerang"); runs the map does not have stay in the list under the map. */
App.boot('map', function (root, data) {
  'use strict';
  const el = App.el;
  const rows = data.rows;
  const days = Calc.daysOf(rows);
  const lastDay = days[days.length - 1];
  const MAPPED = { lift: true, trail: true, terrain: true };
  const latest = Calc.latestRows(rows).filter(function (r) { return MAPPED[r.category] && r.date === lastDay; });
  const hist = new Map();
  rows.forEach(function (r) {
    if (!MAPPED[r.category]) return;
    if (!hist.has(r.item_id)) hist.set(r.item_id, new Map());
    hist.get(r.item_id).set(r.date, r);
  });
  const runs = latest.filter(function (r) { return r.category === 'trail'; });
  const lifts = latest.filter(function (r) { return r.category === 'lift'; });
  const terrain = latest.filter(function (r) { return r.category === 'terrain'; });
  const runsByLift = {};
  runs.forEach(function (r) { (runsByLift[r.area] = runsByLift[r.area] || []).push(r); });
  const STATE_TEXT = { open: 'Open', closed: 'Closed', hold: 'On hold' };
  const stateOf = function (r) { return r.status === 'hold' ? 'hold' : r.is_open ? 'open' : 'closed'; };
  const OSM_LEVEL = { easy: 'novice', novice: 'novice', intermediate: 'intermediate', advanced: 'expert', expert: 'extreme', freeride: 'extreme' };

  // ------------------------------------------------------------------ page
  const openRuns = runs.filter(function (r) { return r.is_open; }).length;
  const openLifts = lifts.filter(function (r) { return r.is_open; }).length;
  const groomed = runs.filter(function (r) { return r.is_groomed; }).length;
  root.append(el('header', { class: 'page-head' },
    el('h1', { text: 'Trail map' }),
    el('p', { class: 'muted', text: 'Telluride’s runs and lifts on a topographic map, colored with the snow report of ' + lastDay +
      '. Click or tap a run or lift for its status and its history in the tracker; zoom in to see run names.' })));
  root.append(el('div', { class: 'map-summary' },
    el('span', { class: 'sum' }, App.icon('skier'), el('strong', { text: openRuns + ' / ' + runs.length }), ' runs open'),
    el('span', { class: 'sum' }, App.icon('chairlift'), el('strong', { text: openLifts + ' / ' + lifts.length }), ' lifts open'),
    el('span', { class: 'sum' }, App.icon('snowmobile'), el('strong', { text: String(groomed) }), ' runs groomed')));

  const hidden = new Set();
  let mode = 'all';
  const levelBtns = App.LEVEL_ORDER.map(function (lv) {
    const n = runs.filter(function (r) { return r.level === lv; }).length;
    const b = el('button', { type: 'button', class: 'lvl-btn', 'aria-pressed': 'true', title: App.LEVELS[lv].label }, App.levelSymbol(lv), el('span', { text: App.LEVELS[lv].label + ' (' + n + ')' }));
    b.addEventListener('click', function () {
      if (hidden.has(lv)) hidden.delete(lv); else hidden.add(lv);
      b.setAttribute('aria-pressed', String(!hidden.has(lv)));
      applyFilters();
    });
    return b;
  });
  const allNames = latest.map(function (r) { return r.item; }).sort();
  const search = el('input', { type: 'search', placeholder: 'Find a run or lift (e.g. See Forever)', list: 'map-names', autocomplete: 'off', 'aria-label': 'Find a run, lift or hike-to area' });
  const dl = el('datalist', { id: 'map-names' }, allNames.map(function (n) { return el('option', { value: n }); }));
  const note = el('p', { class: 'map-note', 'aria-live': 'polite' });
  const mapDiv = el('div', { class: 'leaflet-host', role: 'region', 'aria-label': 'Topographic trail map of Telluride' });
  const frame = el('div', { class: 'map-frame osm' }, mapDiv);
  const panel = el('aside', { class: 'map-panel', 'aria-live': 'polite' });
  root.append(
    el('section', { class: 'map-controls card' },
      el('div', { class: 'map-search' }, el('label', null, 'Find', search), dl),
      el('div', { class: 'lvl-row', role: 'group', 'aria-label': 'Show runs by difficulty' }, levelBtns),
      App.switcher([{ value: 'all', label: 'All runs' }, { value: 'open', label: 'Open runs' }, { value: 'groomed', label: 'Groomed runs' }], mode,
        function (v) { mode = v; applyFilters(); }, 'Which runs')),
    note,
    el('div', { class: 'map-layout' }, frame, panel));

  // ------------------------------------------------------------------ the list (works with or without the map)
  const listSection = el('section', { class: 'card by-lift' });
  root.append(listSection);

  // ------------------------------------------------------------------ matching snow-report names to map names
  const norm = function (s) { return (s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); };
  const split = function (name) {
    let n = norm(name), qual = '';
    let m = /^(upper|lower|middle|mid)\s+(.+)$/.exec(n); if (m) { qual = m[1]; n = m[2]; }
    m = /^(.+?)\s+(upper|lower|middle|mid)$/.exec(n); if (m) { qual = m[2]; n = m[1]; }
    return { base: n, qual: qual === 'mid' ? 'middle' : qual };
  };
  const LIFT_ALIASES = { 'free gondola town to mv': ['gondola line 1', 'gondola line 2'] };

  // item_id -> [layers]; layer -> item
  const layersOf = new Map();
  const itemOfFeature = new Map();
  let map = null, runCount = { matched: 0 }, unmatchedMapRuns = 0;

  function applyFilters() {
    let shown = 0;
    runs.forEach(function (r) {
      const ok = !hidden.has(r.level) && (mode === 'all' || (mode === 'open' && r.is_open) || (mode === 'groomed' && r.is_groomed));
      if (ok) shown++;
      (layersOf.get(r.item_id) || []).forEach(function (lyr) {
        if (!map) return;
        if (ok && !map.hasLayer(lyr)) lyr.addTo(map);
        if (!ok && map.hasLayer(lyr)) map.removeLayer(lyr);
      });
    });
    note.textContent = shown ? '' : (mode === 'open' ? 'No runs are open in the latest snow report.' : mode === 'groomed' ? 'No runs are groomed in the latest snow report.' : 'No runs match these filters.');
  }

  // ------------------------------------------------------------------ details panel
  function strip(id) {
    const byDate = hist.get(id) || new Map();
    return el('div', { class: 'strip', role: 'img', 'aria-label': 'Status on each day tracked' }, days.map(function (d) {
      const r = byDate.get(d);
      const s = r ? stateOf(r) : 'none';
      return el('span', { class: 'strip-day ' + s, title: d + ': ' + (r ? STATE_TEXT[s] + (r.is_groomed ? ', groomed' : '') : 'not in the report') });
    }));
  }
  function overview() {
    const levelRows = App.LEVEL_ORDER.map(function (lv) {
      const list = runs.filter(function (r) { return r.level === lv; });
      return el('tr', null, el('td', null, App.levelTag(lv)), el('td', { class: 'num', text: list.filter(function (r) { return r.is_open; }).length + ' / ' + list.length }));
    });
    panel.replaceChildren.apply(panel, [
      el('h2', null, App.icon('trail'), 'The mountain today'),
      el('p', { class: 'muted', text: 'Click or tap a run or lift on the map. Runs are colored by difficulty: solid when open, dashed when closed. Gray runs are on the map but not on the snow report under that name.' }),
      el('table', { class: 'data compact' }, el('thead', null, el('tr', null, el('th', { text: 'Difficulty' }), el('th', { class: 'num', text: 'Open / runs' }))), el('tbody', null, levelRows)),
      el('ul', { class: 'map-legend' },
        el('li', null, el('i', { class: 'lgl lgl-open' }), 'Open run'), el('li', null, el('i', { class: 'lgl lgl-closed' }), 'Closed run'),
        el('li', null, el('i', { class: 'lgl lgl-other' }), 'Not on the snow report'), el('li', null, el('i', { class: 'lgl lgl-lift' }), 'Lift (green when open)'),
        el('li', null, el('i', { class: 'lgl lgl-gondola' }), 'Free gondola')),
      map ? el('p', { class: 'muted small', text: runCount.matched + ' of ' + runs.length + ' snow-report runs are drawn on the map; the rest are in the list below it.' }) : null
    ].filter(Boolean));
  }
  function details(r) {
    const byDate = hist.get(r.item_id) || new Map();
    const tracked = Array.from(byDate.values());
    const openDays = tracked.filter(function (x) { return x.is_open; }).length;
    const groomDays = tracked.filter(function (x) { return x.is_groomed; }).length;
    const first = tracked.length ? tracked.map(function (x) { return x.date; }).sort()[0] : lastDay;
    const st = stateOf(r), isRun = r.category === 'trail', isLift = r.category === 'lift';
    const siblings = isRun ? (runsByLift[r.area] || []).length : isLift ? (runsByLift[r.item] || []).length : 0;
    const onMap = (layersOf.get(r.item_id) || []).length;
    const back = el('button', { type: 'button', class: 'link-btn', text: 'Back to the whole mountain' });
    back.addEventListener('click', function () { clearSelection(); if (map) map.fitBounds(allBounds, { padding: [16, 16] }); });
    panel.replaceChildren.apply(panel, [
      el('p', { class: 'kicker' }, App.icon(isRun ? 'skier' : isLift ? (r.item.indexOf('Gondola') >= 0 ? 'gondola' : 'chairlift') : 'iceaxe'),
        isRun ? 'Run under ' + r.area : isLift ? 'Lift · ' + r.area : 'Hike-to terrain'),
      el('h2', { class: 'detail-name' }, isRun ? App.levelSymbol(r.level) : null, ' ', r.item),
      el('div', { class: 'detail-tags' }, el('span', { class: 'pill ' + st, text: STATE_TEXT[st] }), r.level ? App.levelTag(r.level) : null,
        r.is_groomed ? el('span', { class: 'pill groomed', text: 'Groomed' }) : null),
      el('dl', { class: 'facts' },
        el('dt', { text: 'Open' }), el('dd', { text: openDays + ' of ' + tracked.length + ' days tracked' }),
        isRun ? el('dt', { text: 'Groomed' }) : null, isRun ? el('dd', { text: groomDays + ' of ' + tracked.length + ' days' }) : null,
        isLift ? el('dt', { text: 'Hours today' }) : null, isLift ? el('dd', { text: r.hours_open == null ? 'not listed' : App.fmtNum(r.hours_open) + ' h' }) : null,
        isLift ? el('dt', { text: 'Runs from it' }) : null, isLift ? el('dd', { text: siblings ? siblings + ' on the snow report' : 'none listed' }) : null,
        isRun ? el('dt', { text: 'Same lift' }) : null, isRun ? el('dd', { text: siblings + ' runs under ' + r.area }) : null,
        el('dt', { text: 'On the map' }), el('dd', { text: onMap ? 'yes' : 'not drawn on OpenStreetMap under this name' }),
        el('dt', { text: 'Tracked since' }), el('dd', { text: first }),
        el('dt', { text: 'Key' }), el('dd', null, el('code', { text: r.item_id }))),
      el('p', { class: 'strip-label', text: 'Each day in the tracker, ' + days[0] + ' to ' + lastDay + ':' }),
      strip(r.item_id),
      el('ul', { class: 'map-legend small' }, el('li', null, el('i', { class: 'strip-day open' }), 'open'), el('li', null, el('i', { class: 'strip-day closed' }), 'closed'),
        el('li', null, el('i', { class: 'strip-day hold' }), 'on hold'), el('li', null, el('i', { class: 'strip-day none' }), 'not listed')),
      back
    ].filter(Boolean));
  }
  function osmDetails(p) {
    const back = el('button', { type: 'button', class: 'link-btn', text: 'Back to the whole mountain' });
    back.addEventListener('click', function () { clearSelection(); });
    const lv = OSM_LEVEL[p.difficulty];
    panel.replaceChildren.apply(panel, [
      el('p', { class: 'kicker' }, App.icon('skier'), 'Run on the map'),
      el('h2', { class: 'detail-name' }, lv ? App.levelSymbol(lv) : null, ' ', p.name || 'Unnamed run'),
      el('p', { class: 'muted', text: 'This run is on OpenStreetMap but not on the snow report under this name, so the tracker has no status for it.' }),
      p.difficulty ? el('p', null, 'Difficulty on the map: ' + p.difficulty) : null,
      back
    ].filter(Boolean));
  }

  // ------------------------------------------------------------------ selection
  let selectedId = null;
  function highlight(id, on) {
    (layersOf.get(id) || []).forEach(function (lyr) {
      lyr.eachLayer(function (l) { if (l.options.role === 'line') l.setStyle(on ? { weight: 6 } : { weight: l.options.baseWeight }); if (l.options.role === 'casing') l.setStyle(on ? { color: '#f0b429', weight: 12, opacity: 1 } : { color: '#ffffff', weight: l.options.baseCasing, opacity: .85 }); });
      if (on) lyr.eachLayer(function (l) { if (l.bringToFront) l.bringToFront(); });
    });
  }
  function select(id, zoom) {
    const r = latest.find(function (x) { return x.item_id === id; });
    if (!r) return;
    if (selectedId) highlight(selectedId, false);
    selectedId = id;
    highlight(id, true);
    details(r);
    const lyrs = layersOf.get(id) || [];
    if (zoom && map && lyrs.length) {
      const b = L.latLngBounds([]);
      lyrs.forEach(function (lyr) { b.extend(lyr.getBounds()); });
      map.fitBounds(b, { padding: [60, 60], maxZoom: 16 });
      frame.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  function clearSelection() { if (selectedId) highlight(selectedId, false); selectedId = null; overview(); }

  // ------------------------------------------------------------------ list of runs by lift
  const liftNames = Object.keys(runsByLift).sort(function (a, b) { return runsByLift[b].length - runsByLift[a].length || (a < b ? -1 : 1); });
  function drawList() {
    listSection.replaceChildren(el('h2', null, App.icon('chairlift'), 'Runs by lift'),
      el('p', { class: 'muted', text: 'Every run on the snow report, grouped by the lift it is listed under. Choose one to see it on the map.' }),
      el('div', { class: 'by-lift-grid' }, liftNames.map(function (ln) {
        const list = runsByLift[ln];
        const open = list.filter(function (r) { return r.is_open; }).length;
        return el('details', null, el('summary', null, el('strong', { text: ln }), el('span', { class: 'muted', text: ' · ' + list.length + ' run' + (list.length === 1 ? '' : 's') + ', ' + open + ' open' })),
          el('ul', { class: 'run-list' }, list.map(function (r) {
            const b = el('button', { type: 'button', class: 'run-btn' }, App.levelSymbol(r.level), el('span', { text: r.item }),
              map && !(layersOf.get(r.item_id) || []).length ? el('span', { class: 'muted small', text: 'not on map' }) : null,
              el('span', { class: 'pill ' + stateOf(r), text: STATE_TEXT[stateOf(r)] }));
            b.addEventListener('click', function () { select(r.item_id, true); });
            return el('li', null, b);
          })));
      })));
  }

  const findIt = function () {
    const q = search.value.trim().toLowerCase();
    if (!q) return;
    const hit = latest.find(function (r) { return r.item.toLowerCase() === q; }) || latest.find(function (r) { return r.item.toLowerCase().indexOf(q) >= 0; });
    if (hit) { note.textContent = ''; select(hit.item_id, true); } else note.textContent = 'Nothing matches “' + search.value + '”.';
  };
  search.addEventListener('change', findIt);
  search.addEventListener('keydown', function (e) { if (e.key === 'Enter') findIt(); });

  overview();
  drawList();

  // ------------------------------------------------------------------ the map
  let allBounds = null;
  if (typeof L === 'undefined') {
    mapDiv.replaceChildren(el('p', { class: 'notice', text: 'The map could not load (are you offline?). The list of runs below still works.' }));
    return;
  }
  fetch('assets/telluride-ski-map.geojson').then(function (r) { if (!r.ok) throw new Error('map data returned ' + r.status); return r.json(); }).then(function (geo) {
    map = L.map(mapDiv, { scrollWheelZoom: false, zoomSnap: 0.5, minZoom: 12, maxZoom: 17 });
    L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxZoom: 17,
      attribution: 'Runs and lifts © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (ODbL) · Map style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
    }).addTo(map);
    mapDiv.addEventListener('wheel', function (e) {      // Ctrl + scroll zooms; plain scroll moves the page
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      map.setZoom(map.getZoom() + (e.deltaY < 0 ? 0.5 : -0.5));
    }, { passive: false });

    // index the map's runs by name
    const osmRuns = geo.features.filter(function (f) { return f.properties.kind === 'run'; });
    const byBase = new Map();
    osmRuns.forEach(function (f) {
      const s = split(f.properties.name);
      if (!s.base) return;
      if (!byBase.has(s.base)) byBase.set(s.base, []);
      byBase.get(s.base).push({ f: f, qual: s.qual });
    });
    const bases = Array.from(byBase.keys()).sort(function (a, b) { return b.length - a.length; });
    const matchRun = function (name) {
      const s = split(name);
      let cands = byBase.get(s.base);
      if (!cands) {   // "See Forever - Lift 14 to Lift 6" -> the mapped run "See Forever"
        const pre = bases.find(function (b) { return b.length >= 4 && (s.base + ' ').indexOf(b + ' ') === 0; });
        cands = pre ? byBase.get(pre) : null;
      }
      if (!cands) return [];
      const same = cands.filter(function (c) { return c.qual === s.qual; });
      return (same.length ? same : cands).map(function (c) { return c.f; });
    };
    runs.forEach(function (r) {
      const fs = matchRun(r.item);
      if (fs.length) runCount.matched++;
      fs.forEach(function (f) {
        const key = f.properties.id;
        if (!itemOfFeature.has(key)) itemOfFeature.set(key, []);
        itemOfFeature.get(key).push(r);
      });
    });

    const styleFor = function (r, f) {
      const lv = r ? r.level : OSM_LEVEL[f.properties.difficulty];
      const color = r ? ((App.LEVELS[lv] || {}).color || '#555') : '#8a99a8';
      const open = r && r.is_open;
      return { color: color, weight: r ? (open ? 4 : 3) : 2.2, opacity: r ? 1 : .75, dashArray: r && !open ? '7 6' : null, lineCap: 'round', baseWeight: r ? (open ? 4 : 3) : 2.2, role: 'line', bubblingMouseEvents: false };
    };
    const tooltipText = function (r, f) {
      if (!r) return (f.properties.name || 'Unnamed run') + ' · not on the snow report';
      const L2 = App.LEVELS[r.level];
      return r.item + ' · ' + (L2 ? L2.label + ' · ' : '') + STATE_TEXT[stateOf(r)];
    };

    // runs: a white casing under a colored line; open solid, closed dashed
    allBounds = L.latLngBounds([]);
    osmRuns.forEach(function (f) {
      const items = itemOfFeature.get(f.properties.id) || [];
      const r = items[0] || null;
      if (!r) unmatchedMapRuns++;
      const isArea = f.geometry.type === 'Polygon';
      const latlngs = (isArea ? f.geometry.coordinates[0] : f.geometry.coordinates).map(function (c) { return [c[1], c[0]]; });
      const st = styleFor(r, f);
      const casing = isArea ? L.polygon(latlngs, { color: '#ffffff', weight: 5, opacity: .85, fillOpacity: 0, interactive: false, role: 'casing', baseCasing: 5 })
        : L.polyline(latlngs, { color: '#ffffff', weight: r ? 7 : 5, opacity: .85, lineCap: 'round', interactive: false, role: 'casing', baseCasing: r ? 7 : 5 });
      const line = isArea ? L.polygon(latlngs, Object.assign({}, st, { fillColor: st.color, fillOpacity: .12 })) : L.polyline(latlngs, st);
      line.bindTooltip(tooltipText(r, f), { sticky: true, className: 'map-tip-leaflet' });
      const group = L.featureGroup([casing, line]).addTo(map);
      if (r && f.properties.name) {
        const label = L.tooltip({ permanent: true, direction: 'center', className: 'run-name', interactive: false }).setContent(f.properties.name).setLatLng(latlngs[Math.floor(latlngs.length / 2)]);
        group.addLayer(label);
      }
      line.on('click', function () { if (r) select(r.item_id, false); else { if (selectedId) highlight(selectedId, false); selectedId = null; osmDetails(f.properties); } });
      line.on('mouseover', function () { if (r && r.item_id !== selectedId) line.setStyle({ weight: st.baseWeight + 2 }); });
      line.on('mouseout', function () { if (r && r.item_id !== selectedId) line.setStyle({ weight: st.baseWeight }); });
      items.forEach(function (it) { if (!layersOf.has(it.item_id)) layersOf.set(it.item_id, []); layersOf.get(it.item_id).push(group); });
      allBounds.extend(group.getBounds());
    });

    // lifts: red, green when open; the gondola in gold; names shown when zoomed in
    const liftByNorm = new Map(lifts.map(function (r) { return [norm(r.item), r]; }));
    const liftFor = function (name) {
      const n = norm(name);
      if (liftByNorm.has(n)) return liftByNorm.get(n);
      const k = Object.keys(LIFT_ALIASES).find(function (a) { return LIFT_ALIASES[a].indexOf(n) >= 0; });
      return k ? lifts.find(function (r) { return norm(r.item) === k; }) : null;
    };
    geo.features.filter(function (f) { return f.properties.kind === 'lift'; }).forEach(function (f) {
      const r = liftFor(f.properties.name);
      const latlngs = f.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      const gondola = f.properties.aerialway === 'gondola';
      const color = gondola ? '#e0a100' : r && r.is_open ? '#1f8a4c' : '#c22f2f';
      const casing = L.polyline(latlngs, { color: '#ffffff', weight: 6, opacity: .9, interactive: false, role: 'casing', baseCasing: 6 });
      const line = L.polyline(latlngs, { color: color, weight: 3, dashArray: gondola ? '10 4' : null, role: 'line', baseWeight: 3, bubblingMouseEvents: false });
      line.bindTooltip((r ? r.item : f.properties.name) + (r ? ' · ' + STATE_TEXT[stateOf(r)] : ''), { sticky: true, className: 'map-tip-leaflet' });
      const group = L.featureGroup([casing, line]).addTo(map);
      group.addLayer(L.tooltip({ permanent: true, direction: 'right', offset: [8, 0], className: 'lift-name', interactive: false })
        .setContent(f.properties.name || 'Lift').setLatLng(latlngs[latlngs.length - 1]));
      [latlngs[0], latlngs[latlngs.length - 1]].forEach(function (p) {
        group.addLayer(L.circleMarker(p, { radius: 3.5, color: '#ffffff', weight: 1.5, fillColor: r && r.is_open ? '#1f8a4c' : '#14202b', fillOpacity: 1, interactive: false }));
      });
      if (r) {
        line.on('click', function () { select(r.item_id, false); });
        if (!layersOf.has(r.item_id)) layersOf.set(r.item_id, []);
        layersOf.get(r.item_id).push(group);
      }
      allBounds.extend(group.getBounds());
    });

    // peaks, and the hike-to areas that sit on them
    geo.features.filter(function (f) { return f.properties.kind === 'peak'; }).forEach(function (f) {
      const p = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
      const ft = f.properties.ele ? Math.round(Number(f.properties.ele) * 3.28084).toLocaleString('en-US') + ' ft' : '';
      const area = terrain.find(function (r) { const t = norm(r.item); const n = norm(f.properties.name); return t === n || t.indexOf(n + ' ') === 0; });
      const icon = L.divIcon({ className: 'peak-icon' + (area ? ' hike' : ''), html: '', iconSize: [12, 11] });
      const m = L.marker(p, { icon: icon, keyboard: !!area, title: f.properties.name, interactive: !!area }).addTo(map);
      m.bindTooltip(f.properties.name + (ft ? ' · ' + ft : '') + (area ? ' · hike-to: ' + area.item : ''), { permanent: true, direction: 'top', offset: [0, -6], className: 'peak-name' });
      if (area) {
        m.on('click', function () { select(area.item_id, false); });
        layersOf.set(area.item_id, [L.featureGroup([m])]);
      }
    });

    map.fitBounds(allBounds, { padding: [16, 16] });
    const labelZoom = function () {
      const z = map.getZoom();
      mapDiv.classList.toggle('show-run-names', z >= 15);
      mapDiv.classList.toggle('show-lift-names', z >= 13.5);
    };
    map.on('zoomend', labelZoom);
    labelZoom();
    map.on('click', function () { if (selectedId) clearSelection(); });
    applyFilters();
    overview();
    drawList();
    const fromHash = function () {
      const m = /^#item=(.+)$/.exec(location.hash);
      if (m) select(decodeURIComponent(m[1]), true);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
  }).catch(function (err) {
    mapDiv.replaceChildren(el('p', { class: 'notice', text: 'The map could not load (' + err.message + '). The list of runs below still works.' }));
  });
});
