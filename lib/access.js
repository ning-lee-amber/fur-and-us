// Identifies the Google account that passed Cloudflare Access on /setup.
// The Access token is verified with Cloudflare's public keys, so a forged header is rejected.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getCookie } from './util.js';

let jwks = null;
let jwksDomain = null;

function allowedEmails(env) {
  return (env.ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

async function verifiedEmail(request, env) {
  const host = new URL(request.url).hostname;
  // Local development only: there is no Access in front of `wrangler pages dev`.
  if (env.DEV_EMAIL && (host === 'localhost' || host === '127.0.0.1')) return env.DEV_EMAIL.toLowerCase();

  const token = request.headers.get('cf-access-jwt-assertion') || getCookie(request, 'CF_Authorization');
  if (!token || !env.ACCESS_AUD || !env.ACCESS_TEAM_DOMAIN) return null;

  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  if (!jwks || jwksDomain !== issuer) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    jwksDomain = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: env.ACCESS_AUD });
    return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Returns { email, allowed } or null when there is no valid Access login.
export async function getAccessIdentity(request, env) {
  const email = await verifiedEmail(request, env);
  if (!email) return null;
  return { email, allowed: allowedEmails(env).includes(email) };
}
