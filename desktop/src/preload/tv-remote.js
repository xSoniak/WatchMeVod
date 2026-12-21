// SPDX-License-Identifier: GPL-3.0-or-later
// Nakładka pilota dla stron serwisów (tryb TV). Strony VOD w przeglądarce nie dają się obsłużyć
// strzałkami: przewijają się tylko. Nakładka zaznacza klikalne elementy ramką, strzałki
// przenoszą zaznaczenie, a Enter klika (prawdziwym kliknięciem myszy wysłanym przez program).
// W odtwarzaczu strzałki i Enter trafiają do samego filmu. Nakładka niczego nie zmienia w stronie
// ani w odtwarzaniu chronionym DRM – rysuje tylko ramkę nad stroną.
'use strict';

(() => {
  if (window.top !== window) return; // tylko główna ramka strony
  const { ipcRenderer } = require('electron');

  const FOCUSABLE = [
    'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary',
    '[role=button]', '[role=link]', '[role=menuitem]', '[role=tab]', '[role=option]',
    '[role=checkbox]', '[role=switch]', '[role=radio]', '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  const TEXT_INPUT = /^(text|search|email|password|tel|url|number)$/i;

  let enabled = false;
  let cur = null;
  let ring = null;
  let raf = 0;

  ipcRenderer.invoke('wmv/remote-enabled').then(setEnabled, () => {});
  ipcRenderer.on('wmv/remote', (_e, on) => setEnabled(on));

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) clear();
  }

  function send(msg) {
    ipcRenderer.send('wmv/remote-input', msg);
  }

  // ---------- co jest klikalne ----------

  function pointerTop(el) {
    // Kursor „rączki” dziedziczą wszystkie dzieci odnośnika: bierzemy najwyższy element łańcucha.
    let top = null;
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (getComputedStyle(e).cursor === 'pointer') top = e;
      else if (top) break;
    }
    return top;
  }

  function clickableFrom(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    return el.closest(FOCUSABLE) || pointerTop(el);
  }

  function usable(el, vw, vh) {
    if (!el.isConnected) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    if (r.width * r.height > vw * vh * 0.6) return null; // tła i nakładki na całą stronę
    if (r.right < 0 || r.left > vw) return null; // poza ekranem w poziomie (np. dalsze kafelki karuzeli)
    if (r.bottom < -vh || r.top > vh * 2) return null;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || Number(st.opacity) === 0) return null;
    // Na ekranie: środek nie może być zasłonięty innym elementem (np. oknem dialogowym).
    if (r.top >= 0 && r.bottom <= vh) {
      const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1);
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
        const c = clickableFrom(hit);
        if (c !== el) return null;
      }
    }
    return r;
  }

  function candidates() {
    const vw = innerWidth;
    const vh = innerHeight;
    const found = new Set();
    for (const el of document.querySelectorAll(FOCUSABLE)) found.add(el);
    // Siatka trafień: znajduje też elementy „klikane” bez roli (div z obsługą kliknięcia).
    for (let y = 12; y < vh; y += 36) {
      for (let x = 12; x < vw; x += 36) {
        const c = clickableFrom(document.elementFromPoint(x, y));
        if (c) found.add(c);
      }
    }
    const list = [];
    for (const el of found) {
      if (el === ring) continue;
      const r = usable(el, vw, vh);
      if (r) list.push({ el, r });
    }
    // Zagnieżdżone o podobnej wielkości (odnośnik i jego przycisk) – zostaje zewnętrzny.
    return list.filter(({ el, r }) => !list.some((o) => o.el !== el && o.el.contains(el)
      && r.width * r.height > 0.6 * o.r.width * o.r.height));
  }

  // ---------- odtwarzacz ----------

  function playerMode() {
    if (document.fullscreenElement) return true;
    // Strona, którą da się przewijać, to katalog ze zwiastunem w tle, a nie odtwarzacz.
    const sc = document.scrollingElement;
    if (sc && sc.scrollHeight > innerHeight + 60) return false;
    const vw = innerWidth;
    const vh = innerHeight;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      // Prawdziwy odtwarzacz zajmuje (prawie) całe okno; zwiastun w tle strony głównej – nie.
      if (r.width * r.height > vw * vh * 0.8 && v.readyState > 0) return true;
    }
    return false;
  }

  // ---------- ramka ----------

  function drawRing() {
    raf = 0;
    if (!enabled || !cur || !cur.isConnected || playerMode()) {
      if (ring) ring.style.opacity = '0';
      return;
    }
    if (!ring || !ring.isConnected) {
      ring = document.createElement('div');
      ring.setAttribute('aria-hidden', 'true');
      ring.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:3px solid #fff;'
        + 'border-radius:10px;box-shadow:0 0 0 3px rgba(10,15,27,.6),0 0 22px rgba(0,245,255,.55),0 0 44px rgba(124,77,255,.45);'
        + 'transition:left .12s,top .12s,width .12s,height .12s,opacity .12s;';
      document.documentElement.appendChild(ring);
    }
    const r = cur.getBoundingClientRect();
    Object.assign(ring.style, {
      opacity: '1', left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 2}px`, height: `${r.height + 2}px`,
    });
  }

  function scheduleRing() {
    if (!raf && enabled && cur) raf = requestAnimationFrame(drawRing);
  }
  window.addEventListener('scroll', scheduleRing, { capture: true, passive: true });
  window.addEventListener('resize', scheduleRing, { passive: true });
  document.addEventListener('fullscreenchange', scheduleRing);

  function select(el) {
    cur = el;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', inline: 'nearest' });
    else if (r.left < 0 || r.right > innerWidth) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // Najechanie „myszą” – strony pokazują wtedy strzałki karuzel, opisy itp.
    const n = el.getBoundingClientRect();
    send({ type: 'hover', x: Math.round(n.left + n.width / 2), y: Math.round(n.top + n.height / 2) });
    scheduleRing();
  }

  function clear() {
    cur = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    ring?.remove();
    ring = null;
  }

  // ---------- ruch ----------

  function move(dir) {
    const all = candidates();
    if (!all.length) return scrollPage(dir);
    const here = cur && all.find((c) => c.el === cur);
    if (!here) {
      // Pierwsze naciśnięcie: element najbliżej środka ekranu – treść, a nie logo w rogu.
      const onScreen = all.filter((c) => c.r.top >= 0 && c.r.bottom <= innerHeight);
      const pool = onScreen.length ? onScreen : all;
      const dist = (c) => Math.hypot(c.r.left + c.r.width / 2 - innerWidth / 2, c.r.top + c.r.height / 2 - innerHeight / 2);
      pool.sort((a, b) => dist(a) - dist(b));
      return select(pool[0].el);
    }
    const a = here.r;
    const ca = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
    let best = null;
    let bestScore = Infinity;
    for (const { el, r: b } of all) {
      if (el === cur) continue;
      const cb = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      const dx = cb.x - ca.x;
      const dy = cb.y - ca.y;
      let primary;
      let ortho;
      if (dir === 'left') { if (dx >= 0) continue; primary = a.left - b.right; ortho = Math.abs(dy); }
      if (dir === 'right') { if (dx <= 0) continue; primary = b.left - a.right; ortho = Math.abs(dy); }
      if (dir === 'up') { if (dy >= 0) continue; primary = a.top - b.bottom; ortho = Math.abs(dx); }
      if (dir === 'down') { if (dy <= 0) continue; primary = b.top - a.bottom; ortho = Math.abs(dx); }
      if ((dir === 'left' || dir === 'right') && (b.bottom <= a.top + 4 || b.top >= a.bottom - 4)) continue;
      const score = Math.max(primary, 0) + ortho * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) select(best);
    else scrollPage(dir);
  }

  function scrollPage(dir) {
    const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
    window.scrollBy({ left: d[0] * innerWidth * 0.6, top: d[1] * innerHeight * 0.6, behavior: 'smooth' });
  }

  function activate() {
    if (!cur || !cur.isConnected) return false;
    const r = cur.getBoundingClientRect();
    send({ type: 'click', x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
    return true;
  }

  // ---------- klawisze ----------

  const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

  function inTextField() {
    const e = document.activeElement;
    return e && (e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && TEXT_INPUT.test(e.type || 'text')));
  }

  window.addEventListener('keydown', (e) => {
    if (!enabled || !e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
    if (playerMode()) {
      // Strzałki przewijają film (obsługuje je odtwarzacz). Enter na pilocie = spacja, czyli pauza –
      // nie każdy serwis reaguje na sam Enter.
      if (e.key === 'Enter' && !inTextField()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        send({ type: 'key', key: 'Space' });
      }
      return;
    }
    const dir = DIRS[e.key];
    if (dir) {
      if (inTextField()) {
        if (dir === 'left' || dir === 'right') return; // kursor w polu tekstowym
        document.activeElement.blur();
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      move(dir);
      return;
    }
    if (e.key === 'Enter' && !inTextField() && activate()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'BrowserBack') && !inTextField()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      history.back();
    }
  }, true);

  // Po zmianie strony (aplikacje jednostronicowe) zaczynamy od nowa, gdy zaznaczenie zniknęło.
  document.addEventListener('visibilitychange', () => { if (document.hidden) cur = null; });

  // ---------- pad ----------

  const pressed = new Map();
  let lastAxis = 0;
  function padKey(key) {
    if (playerMode()) {
      // W odtwarzaczu: krzyżak = strzałki filmu, A = pauza.
      send({ type: 'key', key: { Enter: 'Space', Back: 'Escape' }[key] || key });
      return;
    }
    if (DIRS[key]) move(DIRS[key]);
    else if (key === 'Enter') activate();
    else if (key === 'Back') history.back();
  }
  let padRaf = 0;
  function poll() {
    padRaf = 0;
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    if (!pads.length) return;
    if (enabled && document.hasFocus()) {
      for (const gp of pads) {
        const map = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'Back' };
        for (const [i, k] of Object.entries(map)) {
          const down = !!gp.buttons[i]?.pressed;
          const id = `${gp.index}:${i}`;
          if (down && !pressed.get(id)) padKey(k);
          pressed.set(id, down);
        }
        const [x, y] = gp.axes;
        const now = performance.now();
        if (now - lastAxis > 220) {
          if (Math.abs(x) > 0.6) { padKey(x > 0 ? 'ArrowRight' : 'ArrowLeft'); lastAxis = now; }
          else if (Math.abs(y) > 0.6) { padKey(y > 0 ? 'ArrowDown' : 'ArrowUp'); lastAxis = now; }
        }
      }
    }
    padRaf = requestAnimationFrame(poll);
  }
  window.addEventListener('gamepadconnected', () => { if (!padRaf) padRaf = requestAnimationFrame(poll); });
})();
