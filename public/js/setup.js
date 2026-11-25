import { api, createPasskey, isStandalone, passkeyErrorMessage, passkeysSupported } from './passkey.js';

const $ = (id) => document.getElementById(id);
const views = ['loading-view', 'denied-view', 'setup-view', 'done-view'];

function show(view) {
  for (const v of views) $(v).hidden = v !== view;
}

function setMessage(text, kind = 'error') {
  const el = $('message');
  el.textContent = text || '';
  el.dataset.kind = kind;
  el.hidden = !text;
}

async function load() {
  try {
    const me = await api('/setup/api/me');
    if (!me.allowed) {
      $('denied-email').textContent = me.email;
      return show('denied-view');
    }
    $('google-email').textContent = me.email;
    $('name').value = me.name || '';
    $('passkey-count').textContent = me.passkeys;
    $('session-count').textContent = me.sessions;
    show('setup-view');
  } catch (e) {
    show('loading-view');
    $('loading-text').textContent = '';
    setMessage(e.message);
  }
}

async function register() {
  setMessage('');
  if (!passkeysSupported()) return setMessage('這個瀏覽器不支援 Face ID。');
  const name = $('name').value.trim();
  if (!name) return setMessage('請先輸入你的名字。');
  const btn = $('register-btn');
  btn.disabled = true;
  try {
    const options = await api('/setup/api/register/options', { method: 'POST', body: { name } });
    const credential = await createPasskey(options);
    await api('/setup/api/register/verify', { method: 'POST', body: credential });
    show('done-view');
  } catch (e) {
    setMessage(e instanceof DOMException ? passkeyErrorMessage(e) : e.message);
  } finally {
    btn.disabled = false;
  }
}

async function logoutAll() {
  setMessage('');
  if (!confirm('確定要登出你在所有裝置上的登入嗎？')) return;
  try {
    const r = await api('/setup/api/logout-all', { method: 'POST' });
    setMessage(`已登出 ${r.count} 個裝置。`, 'ok');
    $('session-count').textContent = '0';
  } catch (e) {
    setMessage(e.message);
  }
}

if (isStandalone()) $('standalone-warning').hidden = false;
$('register-btn').addEventListener('click', register);
$('logout-all-btn').addEventListener('click', logoutAll);
load();
