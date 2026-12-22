// GET /api/admin/errors?days=1: errors the app reported recently, most frequent first, for the
// daily check in the Release workflow. Only that workflow's runs on main may read it.
import { json } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';
import { recent } from '../../../server/errors.js';

export async function onRequestGet({ request, env }) {
  try { await verifyGitHubRun(request, env, { workflows: ['release.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  if (!env.ERRORS) return json({ errors: [] });
  const days = +new URL(request.url).searchParams.get('days') || 1;
  return json({ errors: await recent(env.ERRORS, days) });
}
