/* Shared by every page: navigation bar, footer, icons, difficulty symbols, data loading,
   small helpers, install button, service worker registration. Needs assets/calc.js first. */
(function () {
  'use strict';

  const PAGES = [
    { href: 'index.html', label: 'Today', key: 'today' },
    { href: 'browse.html', label: 'Browse', key: 'browse' },
    { href: 'trends.html', label: 'Trends', key: 'trends' },
    { href: 'map.html', label: 'Trail map', key: 'map' }
  ];

  // ---- icons: small line drawings (24 x 24, drawn with currentColor) ----
  const SVGNS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    peak: '<path d="M2 20 9 7l4 6 2-3 7 10z"/><path d="m7.2 10.4 1.8 1.4 1.6-1.6" />',
    snowflake: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7"/><path d="m9 4 3 2 3-2M9 20l3-2 3 2M4 10.5l3.5-.3L6 7M20 10.5l-3.5-.3L18 7M4 13.5l3.5.3L6 17M20 13.5l-3.5.3L18 17"/>',
    chairlift: '<path d="M2 5 22 2"/><path d="M12 3.5V11"/><path d="M7 11h9v4a2 2 0 0 1-2 2H9"/><path d="M7 11v7h8"/>',
    gondola: '<path d="M2 5 22 2"/><path d="M12 3.5V7"/><rect x="6" y="7" width="12" height="13" rx="2.5"/><path d="M6 12h12M12 7v5"/>',
    skier: '<circle cx="15.5" cy="4" r="2"/><path d="m6 9 5 1.5 3 4-3.5 3.5"/><path d="M11 10.5 14 8l3 1.5"/><path d="m3 15 18 6"/><path d="M5 8.5 8 21"/>',
    snowboarder: '<circle cx="13" cy="4" r="2"/><path d="M7 9.5 12 8l3 3-2 4"/><path d="m12 8 5 1.5"/><path d="M9.5 13.5 13 15"/><path d="M3 18.5 21 15"/>',
    snowmobile: '<path d="M3 15h13l3-3h-5l-2-4H8L6 12H3z"/><path d="M4 18h12"/><circle cx="6" cy="18" r="1.4"/><circle cx="14" cy="18" r="1.4"/><path d="m17 17 4 2"/>',
    iceaxe: '<path d="M8 3 19 21"/><path d="M4 6.5C7 4 11 3.6 14.5 5"/><path d="m4 6.5 1.5 2"/>',
    station: '<path d="M12 2v20"/><path d="M12 5h4M12 9h3M12 13h4M12 17h3"/><path d="M5 22c2-3 12-3 14 0"/>',
    cloud: '<path d="M7 17h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 8.5 4.3 4.3 0 0 0 7 17z"/><path d="m8 20 .01 0M12 21l.01 0M16 20l.01 0"/>',
    trail: '<path d="M5 3c6 3-4 7 3 10s-1 6 4 8"/><path d="M14 3c6 3-4 7 3 10s-1 6 4 8" opacity=".45"/>',
    radio: '<rect x="6" y="7" width="12" height="15" rx="2"/><path d="M9 7V2M9 12h6M9 16h6"/>'
  };
  function icon(name, cls) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = ICONS[name] || ICONS.peak;  // fixed strings defined above, never data
    return svg;
  }

  // ---- trail difficulty: the symbols used on North American trail maps ----
  const LEVELS = {
    novice: { label: 'Easiest', shapes: ['circle'], color: '#2b9348' },
    advanced_novice: { label: 'Advanced easiest', shapes: ['circle', 'square'], color: '#1c8a8a' },
    intermediate: { label: 'More difficult', shapes: ['square'], color: '#1f5fbf' },
    advanced_intermediate: { label: 'Advanced more difficult', shapes: ['square', 'diamond'], color: '#3b3f8f' },
    expert: { label: 'Most difficult', shapes: ['diamond'], color: '#1b1f24' },
    extreme: { label: 'Extreme', shapes: ['diamond', 'diamond'], color: '#1b1f24', extreme: true }
  };
  const LEVEL_ORDER = ['novice', 'advanced_novice', 'intermediate', 'advanced_intermediate', 'expert', 'extreme'];
  function levelSymbol(level) {
    const L = LEVELS[level];
    if (!L) return null;
    const svg = document.createElementNS(SVGNS, 'svg');
    const w = 14 * L.shapes.length + 2 * (L.shapes.length - 1);
    svg.setAttribute('viewBox', '0 0 ' + w + ' 14');
    svg.setAttribute('width', w);
    svg.setAttribute('height', 14);
    svg.setAttribute('class', 'level-symbol');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', L.label);
    L.shapes.forEach(function (s, i) {
      const x = i * 16, fill = s === 'circle' ? '#2b9348' : s === 'square' ? '#1f5fbf' : '#1b1f24';
      const node = document.createElementNS(SVGNS, s === 'circle' ? 'circle' : s === 'square' ? 'rect' : 'polygon');
      if (s === 'circle') { node.setAttribute('cx', x + 7); node.setAttribute('cy', 7); node.setAttribute('r', 6.2); }
      else if (s === 'square') { node.setAttribute('x', x + 1); node.setAttribute('y', 1); node.setAttribute('width', 12); node.setAttribute('height', 12); }
      else node.setAttribute('points', (x + 7) + ',0 ' + (x + 14) + ',7 ' + (x + 7) + ',14 ' + x + ',7');
      node.setAttribute('fill', fill);
      if (L.extreme) { node.setAttribute('stroke', '#e8590c'); node.setAttribute('stroke-width', '1.5'); }
      svg.appendChild(node);
    });
    return svg;
  }
  function levelTag(level) {
    if (!LEVELS[level]) return document.createTextNode((level || '').replace('_', ' '));
    return el('span', { class: 'level-tag' }, levelSymbol(level), LEVELS[level].label);
  }

  /* el('a', {href: '...'}, 'text', childNode) builds DOM without innerHTML. */
  function el(tag, attrs) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      const v = attrs[k];
      if (v === false || v == null) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    (function add(list) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c == null || c === false) continue;
        if (Array.isArray(c)) add(c);   // .map() results are passed as one array
        else node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      }
    })(Array.prototype.slice.call(arguments, 2));
    return node;
  }

  const fmtInt = function (n) { return Number(n).toLocaleString('en-US'); };
  const fmtShortDate = function (s) {
    const p = s.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  const fmtPct = function (x) { return (x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0) + '%'; };
  // numbers as written in the history file: no trailing zeros, empty when missing
  const fmtNum = function (n) { return n == null ? '' : (Math.round(n * 100) / 100).toLocaleString('en-US'); };
  const fmtSigned = function (n) { return n == null ? '' : (n > 0 ? '+' : n < 0 ? '−' : '') + fmtNum(Math.abs(n)); };

  /* A row of toggle buttons: switcher([{value, label}], current, onChange) */
  function switcher(options, current, onChange, label) {
    const box = el('div', { class: 'seg-switch', role: 'group', 'aria-label': label || 'Choose a view' });
    options.forEach(function (o) {
      const b = el('button', { type: 'button', 'aria-pressed': String(o.value === current) }, o.label);
      b.addEventListener('click', function () {
        box.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        onChange(o.value);
      });
      box.appendChild(b);
    });
    return box;
  }

  function renderNav(active) {
    const nav = el('nav', { class: 'nav', 'aria-label': 'Main' },
      el('div', { class: 'nav-inner' },
        el('a', { class: 'brand', href: 'index.html' }, el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, icon('peak')),
          el('span', { class: 'brand-text' }, 'Telluride Tracker', el('span', { class: 'brand-sub', text: 'San Juan Mountains · Colorado' }))),
        el('ul', { class: 'nav-links' }, PAGES.map(function (p) {
          return el('li', null, el('a', { href: p.href, 'aria-current': p.key === active ? 'page' : false }, p.label));
        })),
        el('button', { class: 'install', id: 'install', type: 'button', hidden: true }, 'Install app')));
    document.body.insertBefore(nav, document.body.firstChild);
  }

  /* footer: a ridge line, the sources, and the ways people get up and down this mountain */
  function renderFooter() {
    const foot = el('footer', { class: 'site-foot' },
      el('div', { class: 'foot-inner' },
        el('div', { class: 'foot-icons', 'aria-hidden': 'true' },
          icon('skier'), icon('snowboarder'), icon('chairlift'), icon('snowmobile'), icon('iceaxe'), icon('snowflake')),
        el('p', null, 'Telluride Ski Resort and Mountain Village, Colorado · 8,750 ft in town to 13,320 ft on Palmyra Peak'),
        el('p', { class: 'foot-src' }, 'Data: Telluride Ski & Golf snow report · NRCS SNOTEL · National Weather Service. Updated once a day.')));
    document.body.appendChild(foot);
  }

  function fetchText(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' returned ' + r.status);
      return r.text().then(function (text) {
        return { text: text, offline: r.headers.get('X-Served-From') === 'cache' };
      });
    });
  }

  /* Loads both data files. When the network is down the service worker answers from
     its cache and marks the response, so the pages can say they show older data. */
  function loadData() {
    return Promise.all([fetchText('data/history.csv'), fetchText('data/status.json')]).then(function (r) {
      return { rows: Calc.parseHistory(r[0].text), status: JSON.parse(r[1].text), offline: r[0].offline || r[1].offline };
    });
  }

  function banner(root, data) {
    if (data.offline) {
      root.prepend(el('p', { class: 'notice', role: 'status' },
        'You are offline. Showing the data from the last run that loaded (' + data.status.run_time + ').'));
    }
  }

  function fail(root, err) {
    root.replaceChildren(el('p', { class: 'notice error', role: 'alert' },
      'Could not load the data files (' + err.message + '). Check your connection and reload.'));
  }

  function boot(active, main) {
    renderNav(active);
    renderFooter();
    const root = document.getElementById('app');
    loadData().then(function (data) { root.replaceChildren(); banner(root, data); main(root, data); },
      function (err) { fail(root, err); });
  }

  // "Install app" button, shown when the browser offers installation.
  let deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    const b = document.getElementById('install');
    if (b) { b.hidden = false; }
  });
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'install' && deferred) {
      deferred.prompt();
      deferred = null;
      e.target.hidden = true;
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }

  window.App = { el: el, boot: boot, switcher: switcher, fmtInt: fmtInt, fmtShortDate: fmtShortDate, fmtPct: fmtPct,
    fmtNum: fmtNum, fmtSigned: fmtSigned, icon: icon, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER,
    levelSymbol: levelSymbol, levelTag: levelTag };
})();
