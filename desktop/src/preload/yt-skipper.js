// SPDX-License-Identifier: GPL-3.0-or-later
// Druga linia obrony na YouTube: jeśli reklama przejdzie przez filtry, wycisz ją, przewiń
// do końca i kliknij „Pomiń”. Działa tylko na YouTube z włączonym blokowaniem reklam.
'use strict';

(async () => {
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) return;
  // Preload jest wspólny dla sesji serwisów – działa tylko, gdy blokada YouTube jest włączona.
  let enabled = false;
  try {
    enabled = await require('electron').ipcRenderer.invoke('wmv/adblock-enabled');
  } catch {
    /* brak odpowiedzi = wyłączone */
  }
  if (!enabled) return;
  let pl = false;
  try {
    pl = (await require('electron').ipcRenderer.invoke('wmv/ui-lang')) === 'pl';
  } catch { /* angielski */ }

  const SKIP = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-modern',
    'button[id^="skip-button"]',
  ].join(',');
  const OVERLAYS = ['.ytp-ad-overlay-close-button', '.ytp-ad-overlay-close-container'].join(',');

  let mutedByUs = false;
  let adSince = 0;
  const reloads = new Map(); // videoId -> liczba przeładowań (ochrona przed pętlą)

  // Reklama, której wideo zablokowały filtry, potrafi „wisieć” kilka sekund. Wtedy przeładowujemy
  // film przez API odtwarzacza w świecie strony (webFrame omija CSP YouTube).
  function reloadVideo() {
    const id = new URLSearchParams(location.search).get('v');
    if (!id || (reloads.get(id) || 0) >= 1) return;
    reloads.set(id, (reloads.get(id) || 0) + 1);
    const start = parseInt(new URLSearchParams(location.search).get('t') || '0', 10) || 0;
    require('electron').webFrame.executeJavaScript(
      `(() => { const p = document.getElementById('movie_player');
        if (p && p.loadVideoById) p.loadVideoById({ videoId: ${JSON.stringify(id)}, startSeconds: ${start} }); })()`,
    ).catch(() => {});
  }

  // Gdy reklamy są blokowane, YouTube potrafi przytrzymać film na czarnym ekranie mniej więcej
  // przez czas reklamy (po stronie serwera – nie da się tego ominąć). Odświeżenie zaczyna czekanie
  // od nowa, więc mówimy wprost, co się dzieje.
  let waitSince = 0; // od kiedy stoi film waitVideo
  let waitVideo = null;
  let note = null;
  function showWait(player, video) {
    const id = new URLSearchParams(location.search).get('v');
    const stalled = id && location.pathname === '/watch' && video && video.currentTime === 0 && !video.ended &&
      Number.isFinite(video.duration) && video.duration > 0 && !video.paused;
    if (!stalled) {
      waitVideo = null;
      note?.remove();
      note = null;
      return;
    }
    if (waitVideo !== id) {
      waitVideo = id;
      waitSince = Date.now();
    }
    const secs = Math.round((Date.now() - waitSince) / 1000);
    if (secs < 3) return;
    if (!note) {
      note = document.createElement('div');
      note.setAttribute('style', 'position:absolute;left:50%;bottom:18%;transform:translateX(-50%);z-index:70;' +
        'background:rgba(0,0,0,.72);color:#fff;font:500 15px/1.4 Roboto,Arial,sans-serif;padding:10px 16px;' +
        'border-radius:10px;text-align:center;pointer-events:none;max-width:80%');
    }
    if (note.parentNode !== player) player.append(note);
    const text = pl
      ? `Reklama zablokowana – YouTube przytrzymuje film na czas reklamy (${secs} s). Nie odświeżaj, ruszy sam.`
      : `Ad blocked – YouTube holds the video for the length of the ad (${secs} s). Don’t reload, it will resume on its own.`;
    // Tylko przy zmianie – każda zmiana DOM budzi MutationObserver, który znowu woła tick().
    if (note.textContent !== text) note.textContent = text;
  }

  function tick() {
    const player = document.querySelector('#movie_player, .html5-video-player');
    if (!player) return;
    const video = player.querySelector('video');
    const ad = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
    showWait(player, ad ? null : video);

    document.querySelectorAll(OVERLAYS).forEach((b) => b.click());
    if (!ad || !video) {
      adSince = 0;
      if (mutedByUs && video) {
        video.muted = false;
        mutedByUs = false;
      }
      return;
    }
    if (!adSince) adSince = Date.now();
    else if (Date.now() - adSince > 1500) {
      adSince = Date.now();
      reloadVideo();
      return;
    }
    const skip = document.querySelector(SKIP);
    if (skip) skip.click();
    if (!video.muted) {
      video.muted = true;
      mutedByUs = true;
    }
    if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.2) {
      video.currentTime = video.duration - 0.1;
    }
    video.playbackRate = 16;
    // Zatrzymana reklama (np. bez autoodtwarzania) nie skończy się sama – wyciszoną wolno wznowić.
    if (video.paused) video.play().catch(() => {});
  }

  const start = () => {
    new MutationObserver(tick).observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
    });
    setInterval(tick, 500);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
