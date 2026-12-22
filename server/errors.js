// Error reports from the app, kept in D1 (binding ERRORS) so they never use the KV allowance the
// picture feed needs. One row per distinct error per day, with a count. Reports carry no player
// data; see src/report.js. Table: see the CREATE TABLE in tools/errors-schema.sql.
export const KEEP_DAYS = 30;
export const DAILY_NEW = 200; // distinct errors stored per day, so junk can't fill the table

const clip = (v, n, lines = false) => String(v == null ? '' : v).replace(lines ? /[\u0000-\u0009\u000b-\u001f]+/g : /[\u0000-\u001f]+/g, ' ').trim().slice(0, n); // eslint-disable-line no-control-regex -- stripping control characters is the point

// browser family only, never the full user agent
export function family(ua = '') {
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'other';
  const engine = /Firefox\//.test(ua) ? 'Firefox' : /(Chrome|CriOS|Edg)\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'other';
  return `${os} ${engine}`;
}

export function clean(body) {
  return { message: clip(body && body.m, 300), stack: clip(body && body.s, 1200, true), version: clip(body && body.v, 20) };
}

async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function record(db, report, browser, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  const hash = await sha([report.message, report.stack.split('\n')[0], report.version, browser].join('\n'));
  const r = await db.prepare('UPDATE errors SET count = count + 1, last_at = ? WHERE day = ? AND hash = ?').bind(now, day, hash).run();
  if (r.meta && r.meta.changes) return 'counted';
  const row = await db.prepare('SELECT count(*) AS n FROM errors WHERE day = ?').bind(day).first();
  if (row && row.n >= DAILY_NEW) return 'full';
  await db.prepare('INSERT OR IGNORE INTO errors (day, hash, message, stack, version, browser, count, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .bind(day, hash, report.message, report.stack, report.version, browser, now, now).run();
  return 'new';
}

export async function recent(db, days, now = Date.now()) {
  await db.prepare('DELETE FROM errors WHERE last_at < ?').bind(now - KEEP_DAYS * 864e5).run();
  const since = now - Math.min(KEEP_DAYS, Math.max(1, days)) * 864e5;
  const { results } = await db.prepare('SELECT day, message, stack, version, browser, count, first_at, last_at FROM errors WHERE last_at >= ? ORDER BY count DESC, last_at DESC LIMIT 50').bind(since).all();
  return results;
}
