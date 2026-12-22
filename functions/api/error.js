// POST /api/error: the app reports an error it hit (see src/report.js and server/errors.js).
import { json } from '../../server/content.js';
import { clean, family, record } from '../../server/errors.js';

export async function onRequestPost({ request, env }) {
  if (!env.ERRORS) return new Response(null, { status: 204 });
  const text = await request.text();
  if (text.length > 4000) return json({ error: 'too big' }, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ error: 'body is not JSON' }, { status: 400 }); }
  const report = clean(body);
  if (!report.message) return json({ error: 'no message' }, { status: 400 });
  try { await record(env.ERRORS, report, family(request.headers.get('user-agent') || '')); }
  catch (e) { return json({ error: 'could not store' }, { status: 503 }); }
  return new Response(null, { status: 204 });
}
