import { api, getPasskey, passkeyErrorMessage, passkeysSupported } from './passkey.js';

const $ = (id) => document.getElementById(id);

function showOnly(id) {
  for (const v of ['loading-view', 'login-view', 'app-view']) $(v).hidden = v !== id;
}

function setMessage(elId, text, kind = 'error') {
  const el = $(elId);
  el.textContent = text || '';
  el.dataset.kind = kind;
  el.hidden = !text;
}

// ---------- login ----------
function showLogin(message = '', kind = 'error') {
  setMessage('login-message', message, kind);
  showOnly('login-view');
}

async function login() {
  setMessage('login-message', '');
  if (!passkeysSupported()) return setMessage('login-message', '這個瀏覽器不支援 Face ID 登入，請改用 Google 登入。');
  const btn = $('login-btn');
  btn.disabled = true;
  try {
    const options = await api('/api/login/options', { method: 'POST' });
    const credential = await getPasskey(options);
    await api('/api/login/verify', { method: 'POST', body: credential });
    await start();
  } catch (e) {
    setMessage('login-message', e instanceof DOMException ? passkeyErrorMessage(e, 'login') : e.message);
  } finally {
    btn.disabled = false;
  }
}

async function logout() {
  try {
    await api('/api/logout', { method: 'POST' });
    showLogin('已登出這支手機。', 'ok');
  } catch (e) {
    setMessage('app-message', e.message);
  }
}

async function logoutAll() {
  if (!confirm('確定要登出你在所有裝置上的登入嗎？')) return;
  try {
    const r = await api('/api/logout-all', { method: 'POST' });
    showLogin(`已登出 ${r.count} 個裝置。`, 'ok');
  } catch (e) {
    setMessage('app-message', e.message);
  }
}

$('login-btn').addEventListener('click', login);
$('logout-btn').addEventListener('click', logout);
$('logout-all-btn').addEventListener('click', logoutAll);

// ---------- self-update ----------
// iPhone keeps a home-screen app paused in memory, so returning to it never loads new code.
// Each deploy writes /version.json; if it changed since this page loaded, reload once.
let loadedVersion = null;
async function fetchVersion() {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    return r.ok ? (await r.json()).v : null;
  } catch {
    return null;
  }
}
fetchVersion().then((v) => (loadedVersion = v));

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  const v = await fetchVersion();
  if (v && loadedVersion && v !== loadedVersion) location.reload();
});

// ---------- start ----------
async function start() {
  let me;
  try {
    me = await api('/api/me');
  } catch (e) {
    if (e.status === 401) return showLogin();
    $('loading-text').textContent = e.message;
    return showOnly('loading-view');
  }
  $('me-name').textContent = me.user.name;
  $('me-email').textContent = me.user.email;
  $('me-expires').textContent = new Date(me.session.expiresAt * 1000).toLocaleDateString('zh-TW');
  setMessage('app-message', '');
  showOnly('app-view');
}

start();
