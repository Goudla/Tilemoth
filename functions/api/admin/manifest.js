// GET /api/admin/manifest: every scheduled picture, future dates included, for the publish step.
import { json, readManifest } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';

export async function onRequestGet({ request, env }) {
  try { await verifyGitHubRun(request, env, { workflows: ['publish.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  return json(await readManifest(env, { fresh: true }));
}
