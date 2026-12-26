// SPDX-License-Identifier: GPL-3.0-or-later
// Nawigacja strzałkami / padem między elementami (tryb TV).
'use strict';

(function () {
  // Wyłączone pola pomijamy: focus() na nich nic nie robi i „kursor” utykał w miejscu.
  const SELECTOR = 'button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), select:not([disabled]), [data-focus]';

  function visible(el) {
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // Otwarte okno (np. wybór regionu) zatrzymuje nawigację w sobie.
  // Karta wyniku wyszukiwania jest jednym celem; jej pastylki są osiągalne dopiero po otwarciu (OK),
  // a otwarta karta sama nie jest celem – tylko jej przyciski.
  function reachable(el) {
    const card = el.closest('.result');
    if (!card) return true;
    return el === card ? !card.classList.contains('open') : card.classList.contains('open');
  }

  function candidates() {
    const root = document.querySelector('.modal:not([hidden])') || document;
    return [...root.querySelectorAll(SELECTOR)].filter((el) => visible(el) && reachable(el));
  }

  function closeCards(except) {
    for (const c of document.querySelectorAll('.result.open')) if (c !== except) c.classList.remove('open');
  }

  // OK na karcie: otwiera ją (pozycja tylko z biblioteki ma jeden serwer – od razu go otwiera).
  // Wstecz w otwartej karcie: wraca na całą kartę zamiast zamykać ekran.
  function onCardKey(e) {
    if (!document.body.classList.contains('tv')) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (e.key === 'Enter' && t.classList.contains('result')) {
      e.preventDefault();
      e.stopPropagation();
      const chips = [...t.querySelectorAll('button:not([disabled]), a[href]')].filter(visible);
      if (t.classList.contains('lib-only')) { chips[0]?.click(); return; }
      if (!chips.length) return;
      closeCards(t);
      t.classList.add('open');
      chips[0].focus();
      return;
    }
    const open = t.closest('.result.open');
    if (open && (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack')) {
      e.preventDefault();
      e.stopPropagation();
      open.classList.remove('open');
      open.focus();
    }
  }
  document.addEventListener('keydown', onCardKey, true);
  // Fokus poza otwartą kartą (strzałka na inną kartę, pole wyszukiwania) zamyka ją.
  // Otwarcie okna modalnego (np. siatki odcinków) nie zamyka karty pod spodem, żeby po powrocie fokus został na niej.
  document.addEventListener('focusin', (e) => {
    if (e.target.closest?.('.modal:not([hidden])')) return;
    closeCards(e.target.closest?.('.result.open') || null);
  });

  function center(r) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function move(dir) {
    const all = candidates();
    const cur = document.activeElement && all.includes(document.activeElement) ? document.activeElement : null;
    if (!cur) {
      (document.querySelector('.screen:not([hidden]) [data-focus], .screen:not([hidden]) button') || all[0])?.focus();
      return;
    }
    const a = cur.getBoundingClientRect();
    const ca = center(a);
    let best = null;
    let bestScore = Infinity;
    const vertical = dir === 'up' || dir === 'down';
    const rows = []; // w górę/w dół: najpierw najbliższy rząd, w nim element najbliżej w poziomie
    for (const el of all) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const cb = center(b);
      const dx = cb.x - ca.x;
      const dy = cb.y - ca.y;
      let primary;
      let ortho;
      if (dir === 'left') { primary = a.left - b.right; ortho = Math.abs(dy); if (dx >= 0) continue; }
      if (dir === 'right') { primary = b.left - a.right; ortho = Math.abs(dy); if (dx <= 0) continue; }
      if (dir === 'up') { primary = a.top - b.bottom; ortho = Math.abs(dx); if (dy >= 0) continue; }
      if (dir === 'down') { primary = b.top - a.bottom; ortho = Math.abs(dx); if (dy <= 0) continue; }
      // W lewo/prawo tylko w tym samym rzędzie: na końcu rzędu kursor zostaje, zamiast skakać
      // do zakładek albo w inne miejsce ekranu.
      if ((dir === 'left' || dir === 'right') && (b.bottom <= a.top + 4 || b.top >= a.bottom - 4)) continue;
      if (vertical) {
        // Inny rząd, nie sąsiad z tego samego (kafelki różnią się wysokością o kilka pikseli).
        const otherRow = dir === 'up' ? b.bottom <= a.top + a.height / 2 : b.top >= a.bottom - a.height / 2;
        if (otherRow) rows.push({ el, primary: Math.max(primary, 0), ortho });
        continue;
      }
      const score = Math.max(primary, 0) + ortho * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    // Wcześniej liczył się wynik „odległość + 2× przesunięcie w bok”, więc przycisk z boku przegrywał
    // z dalszym rzędem bliżej środka – strzałka przeskakiwała rzędy (np. kryteria w „Na wieczór”).
    // Pasek u góry jest przyklejony, więc zawsze „blisko”: z treści ekranu idziemy do niego dopiero,
    // gdy w tym kierunku nie ma już nic na ekranie (inaczej pomijało np. pole wyszukiwania nad kafelkami).
    if (vertical && rows.length && !cur.closest('#topbar')) {
      const inMain = rows.filter((r) => !r.el.closest('#topbar'));
      if (inMain.length) rows.splice(0, rows.length, ...inMain);
    }
    if (vertical && rows.length) {
      const near = Math.min(...rows.map((r) => r.primary));
      best = rows.filter((r) => r.primary <= near + 12).sort((x, y) => x.ortho - y.ortho)[0].el;
    }
    if (best) {
      // Wejście z dołu/góry w pasek zakładek trafia na zakładkę otwartą, nie na najbliższą.
      const bar = best.closest('.subtabs, .navpill');
      if (bar && !bar.contains(cur) && (dir === 'up' || dir === 'down')) best = bar.querySelector('button.active') || best;
      best.focus();
      best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

  function onKey(e) {
    if (!document.body.classList.contains('tv')) return;
    const dir = KEYS[e.key];
    if (!dir) return;
    const t = e.target;
    // W polu tekstowym strzałki w lewo/prawo przesuwają kursor, dopóki nie dojdą do krawędzi.
    if (t && t.tagName === 'INPUT' && (dir === 'left' || dir === 'right') && t.type !== 'checkbox') {
      const atStart = t.selectionStart === 0 && t.selectionEnd === 0;
      const atEnd = t.selectionStart === t.value.length;
      if ((dir === 'left' && !atStart) || (dir === 'right' && !atEnd)) return;
    }
    e.preventDefault();
    move(dir);
  }
  document.addEventListener('keydown', onKey);

  // Pad (Gamepad API): krzyżak/gałka = strzałki, A = Enter, B = Wstecz.
  const pressed = new Map();
  let lastAxis = 0;
  function key(k) {
    const el = document.activeElement || document.body;
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    if (k === 'Enter' && !ev.defaultPrevented && el !== document.body) el.click();
  }
  let padRaf = 0;
  function poll() {
    padRaf = 0;
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    if (!pads.length) return;
    if (document.body.classList.contains('tv') && document.hasFocus()) {
      for (const gp of pads) {
        const map = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'Escape' };
        for (const [i, k] of Object.entries(map)) {
          const down = !!gp.buttons[i]?.pressed;
          const id = gp.index + ':' + i;
          if (down && !pressed.get(id)) key(k);
          pressed.set(id, down);
        }
        const [x, y] = gp.axes;
        const now = performance.now();
        if (now - lastAxis > 220) {
          if (Math.abs(x) > 0.6) { key(x > 0 ? 'ArrowRight' : 'ArrowLeft'); lastAxis = now; }
          else if (Math.abs(y) > 0.6) { key(y > 0 ? 'ArrowDown' : 'ArrowUp'); lastAxis = now; }
        }
      }
    }
    padRaf = requestAnimationFrame(poll);
  }
  window.addEventListener('gamepadconnected', () => { if (!padRaf) padRaf = requestAnimationFrame(poll); });

  function focusFirst() {
    // „Na wieczór”: wierzchnia karta talii, a bez talii przycisk „Losuj”.
    const el = document.querySelector('.screen:not([hidden]) .tn-card.top') || document.querySelector('.screen:not([hidden]) .tile, .screen:not([hidden]) .result, .screen:not([hidden]) .subtabs button, .screen:not([hidden]) input, .screen:not([hidden]) #tn-go');
    if (el) el.focus();
    else move('down');
  }

  window.SpatialNav = { move, focusFirst };
})();
