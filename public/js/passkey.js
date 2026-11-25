// Browser side of passkeys (Face ID): converts between the server's JSON and the WebAuthn API.

const toBuf = (b64url) => {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
};

const toB64url = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const passkeysSupported = () =>
  typeof window.PublicKeyCredential === 'function' && !!navigator.credentials;

export async function createPasskey(options) {
  const publicKey = {
    ...options,
    challenge: toBuf(options.challenge),
    user: { ...options.user, id: toBuf(options.user.id) },
    excludeCredentials: (options.excludeCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })),
  };
  const cred = await navigator.credentials.create({ publicKey });
  const r = cred.response;
  return {
    id: cred.id,
    rawId: toB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: {
      clientDataJSON: toB64url(r.clientDataJSON),
      attestationObject: toB64url(r.attestationObject),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : undefined,
    },
  };
}

export async function getPasskey(options) {
  const publicKey = {
    ...options,
    challenge: toBuf(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })),
  };
  const cred = await navigator.credentials.get({ publicKey });
  const r = cred.response;
  return {
    id: cred.id,
    rawId: toB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: {
      clientDataJSON: toB64url(r.clientDataJSON),
      authenticatorData: toB64url(r.authenticatorData),
      signature: toB64url(r.signature),
      userHandle: r.userHandle ? toB64url(r.userHandle) : undefined,
    },
  };
}

// Plain-language messages for errors thrown by the browser.
export function passkeyErrorMessage(e, context) {
  if (e?.name === 'NotAllowedError' && context === 'login')
    return '沒有完成 Face ID 登入。如果這支手機還沒建立 Face ID，請先用 Safari 開啟設定頁。';
  if (e?.name === 'NotAllowedError') return '已取消，或等待太久逾時了，請再試一次。';
  if (e?.name === 'InvalidStateError') return '這支裝置已經設定過 Face ID 了，可以直接回主畫面登入。';
  if (e?.name === 'SecurityError') return '網址不正確，請從正式網址開啟。';
  return e?.message || '發生未知錯誤。';
}

// JSON fetch to our own API. Throws an Error with the server's message on failure.
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
  } catch {
    throw Object.assign(new Error('連線失敗，請確認網路後再試。'), { network: true });
  }
  // A redirect here means the Google (Access) login expired.
  if (res.type === 'opaqueredirect') throw Object.assign(new Error('登入已過期，請重新整理頁面。'), { status: 401 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `錯誤 ${res.status}`), { status: res.status, data });
  return data;
}

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
