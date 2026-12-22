// Error reports: when the installed app hits an error, it tells the server what broke so it can
// be fixed. A report holds the error message, the top of its stack and the app version, and
// nothing about the player: no names, pictures, progress or ids. At most 3 a session, never the
// same one twice, and only from the real site (the single-file build has no server).
const TM_REPORT = (() => {
  const sent = new Set();
  let left = 3;
  function send(message, stack) {
    try {
      if (typeof window === 'undefined' || !window.TM_SW || !left || !navigator.sendBeacon) return;
      const m = String(message || 'error').slice(0, 300);
      const s = String(stack || '').split('\n').slice(0, 6).join('\n').slice(0, 1200);
      const key = m + '\n' + s.split('\n')[0];
      if (sent.has(key)) return;
      sent.add(key); left--;
      navigator.sendBeacon('api/error', new Blob([JSON.stringify({ m, s, v: window.TM_VERSION || '' })], { type: 'application/json' }));
    } catch (e) { /* reporting must never break the app */ }
  }
  return { send };
})();
if (typeof module !== 'undefined') module.exports = TM_REPORT;
