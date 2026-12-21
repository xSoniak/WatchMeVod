// SPDX-License-Identifier: GPL-3.0-or-later
// Ochrona przed zapytaniami serwera do sieci lokalnej (SSRF): adresy z panelu www (ikona własnej strony)
// mogą prowadzić tylko do publicznego internetu – nie do NAS-a, routera ani usług w kontenerach.
'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');

function privateV4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivate(ip) {
  if (net.isIPv4(ip)) return privateV4(ip);
  const v6 = ip.toLowerCase();
  const mappedDec = /^(?:0*:){0,5}ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mappedDec) return privateV4(mappedDec[1]);
  // Node.js URL.hostname kanonizuje ::ffff:127.0.0.1 do postaci hex ::ffff:7f00:1
  const mappedHex = /^(?:0*:){0,5}ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v6);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return privateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return v6 === '::' || v6 === '::1' ||
    /^::ffff:/i.test(v6) ||
    /^::[0-9a-f.:]+$/i.test(v6) || // ::/96 (deprecated IPv4-compatible)
    /^f[cd]/i.test(v6) || // ULA fc00::/7
    /^fe[89ab]/i.test(v6) || // link-local fe80::/10
    /^fe[cdef]/i.test(v6) || // deprecated site-local fec0::/10
    /^ff/i.test(v6) || // multicast
    /^2002:/i.test(v6) || // 6to4
    /^100::/i.test(v6) || // discard-only
    v6.startsWith('64:ff9b:');
}

// Rzuca wyjątkiem, gdy adres nie jest publicznym http(s).
async function publicUrl(url, { lookup = dns.lookup } = {}) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('bad_url');
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) throw new Error('bad_port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error('private_address');
}

module.exports = { publicUrl, isPrivate };
