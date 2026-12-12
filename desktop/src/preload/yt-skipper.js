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
    if (!id || (reloads.get(id) || 0) >= 3) return;
    reloads.set(id, (reloads.get(id) || 0) + 1);
    const start = parseInt(new URLSearchParams(location.search).get('t') || '0', 10) || 0;
    require('electron').webFrame.executeJavaScript(
      `(() => { const p = document.getElementById('movie_player');
        if (p && p.loadVideoById) p.loadVideoById({ videoId: ${JSON.stringify(id)}, startSeconds: ${start} }); })()`,
    ).catch(() => {});
  }

  function tick() {
    const player = document.querySelector('#movie_player, .html5-video-player');
    if (!player) return;
    const video = player.querySelector('video');
    const ad = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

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
