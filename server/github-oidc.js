// Who may call /api/admin/*: only GitHub Actions runs of this repository, proven with the
// short-lived OIDC token GitHub gives a workflow (permissions: id-token: write). No shared
// secret is stored anywhere. Production accepts only the named workflows running on main;
// preview deployments (claude/* branches) accept this repository's runs on any branch.
const ISSUER = 'https://token.actions.githubusercontent.com';
export const AUDIENCE = 'tilemoth';
export const REPO_ID = '1502552693'; // Goudla/Tilemoth; the id survives a rename, the name doesn't

let jwks = null, jwksAt = 0;
async function signingKeys(fetchImpl) {
  if (!jwks || Date.now() - jwksAt > 3600e3) {
    const res = await fetchImpl(ISSUER + '/.well-known/jwks');
    if (!res.ok) throw new Error('could not read GitHub signing keys');
    jwks = (await res.json()).keys || []; jwksAt = Date.now();
  }
  return jwks;
}
export function resetKeyCache() { jwks = null; jwksAt = 0; }

const b64url = (s) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const text = (s) => new TextDecoder().decode(b64url(s));

// Returns the token's claims, or throws with a reason. `workflows` lists the workflow files
// allowed to call this endpoint in production, e.g. ['publish.yml'].
export async function verifyGitHubRun(request, env, { workflows, now = Date.now(), fetchImpl = fetch } = {}) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('no token');
  const head = JSON.parse(text(parts[0]));
  if (head.alg !== 'RS256') throw new Error('wrong algorithm');
  let jwk = (await signingKeys(fetchImpl)).find((k) => k.kid === head.kid);
  // GitHub rotates keys now and then; an unknown key id may refetch, but at most every 5 minutes
  if (!jwk && Date.now() - jwksAt > 300e3) { resetKeyCache(); jwk = (await signingKeys(fetchImpl)).find((k) => k.kid === head.kid); }
  if (!jwk) throw new Error('unknown signing key');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad signature');
  const c = JSON.parse(text(parts[1]));
  const sec = Math.floor(now / 1000);
  if (c.iss !== ISSUER) throw new Error('wrong issuer');
  if (c.aud !== AUDIENCE) throw new Error('wrong audience');
  if (!(c.exp > sec) || (c.nbf && c.nbf > sec + 60)) throw new Error('token expired');
  if (String(c.repository_id) !== REPO_ID) throw new Error('wrong repository');
  // only runs started by a push, by hand or on a schedule: never pull_request_target or workflow_run,
  // which also carry ref main but can run someone else's code
  // (previews also take pull_request, so a pull request can try the pipeline against its own preview;
  // GitHub gives no OIDC token to pull requests from forks)
  const events = env.TM_ENV === 'preview' ? ['push', 'workflow_dispatch', 'schedule', 'pull_request'] : ['push', 'workflow_dispatch', 'schedule'];
  if (!events.includes(c.event_name)) throw new Error('event not allowed');
  if (env.TM_ENV !== 'preview') {
    if (c.ref !== 'refs/heads/main') throw new Error('only main may change production');
    const file = String(c.workflow_ref || '').split('@')[0].split('/').pop();
    if (!workflows || !workflows.includes(file)) throw new Error('workflow not allowed');
  }
  return c;
}
