import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { saveChallenge } from '../../../lib/challenge.js';
import { error, json, sameOrigin, siteOrigin } from '../../../lib/util.js';

// Step 1 of Face ID login: no username needed, the iPhone offers the passkey saved for this site.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  siteOrigin(request, env);

  const options = await generateAuthenticationOptions({ rpID: env.RP_ID, userVerification: 'required' });
  const setCookie = await saveChallenge(env, options.challenge, 'login');
  return json(options, 200, { 'set-cookie': setCookie });
}
