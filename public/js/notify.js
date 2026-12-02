// Phone notifications: service worker registration and the settings card.
import { api, isStandalone } from './passkey.js';

export function registerServiceWorker(onOpen) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open' && typeof e.data.url === 'string') onOpen(e.data.url);
  });
}

export function clearBadge() {
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function support() {
  const has = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!has) return isIOS() && !isStandalone() ? 'need-home-screen' : 'unsupported';
  if (isIOS() && !isStandalone()) return 'need-home-screen';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

const toKey = (b64url) => {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

const PREF_LABELS = [
  ['done', '對方完成項目時', '例如「Simon 幫咕咕梳毛了」，連續打勾會合成一則'],
  ['nightly', '每晚 8 點提醒', '有超過天數沒做的項目才會通知'],
];

// Controller for the 通知 card on the settings screen.
export function createNotifyCard({ toast }) {
  let info = null; // { publicKey, prefs }
  let subscribed = false;

  async function load() {
    const state = support();
    if (state === 'ok') {
      info = await api('/api/push');
      subscribed = !!(await currentSubscription());
    }
    return state;
  }

  function html(state) {
    if (state === 'need-home-screen') {
      return `<p class="hint">要從<strong>主畫面的「Habits Together」圖示</strong>打開，才能開啟通知（iOS 16.4 以上）。</p>
        <ol class="steps small"><li>在 Safari 按「分享」→「加入主畫面」</li><li>「以網頁 App 開啟」要打開</li><li>從主畫面打開，再回到這裡</li></ol>`;
    }
    if (state === 'unsupported') return '<p class="hint">這個瀏覽器不支援通知。</p>';
    if (state === 'denied') return '<p class="hint">通知被關閉了。請到 iPhone 的「設定 → 通知 → Habits Together」打開「允許通知」。</p>';
    if (!info?.publicKey) return '<p class="hint">通知功能還沒設定好。</p>';
    if (!subscribed) {
      return `<p class="hint">開啟後，對方打勾完成項目、或每晚 8 點有項目超過天數時，會通知這支手機。</p>
        <button class="btn primary" data-act="push-enable">開啟通知</button>`;
    }
    return `<p class="ok-line">這支手機已開啟通知 ✅</p>
      ${PREF_LABELS.map(([k, label, sub]) => `
        <label class="toggle-row">
          <div>${label}<small>${sub}</small></div>
          <span class="switch"><input type="checkbox" data-pref="${k}" ${info.prefs[k] ? 'checked' : ''}><span></span></span>
        </label>`).join('')}
      <button class="btn" data-act="push-test">傳送測試通知</button>
      <button class="btn danger" data-act="push-disable">關閉這支手機的通知</button>`;
  }

  async function render() {
    const el = document.getElementById('push-body');
    if (!el) return;
    try {
      el.innerHTML = html(await load());
    } catch (e) {
      el.innerHTML = `<p class="hint">${e.message}</p>`;
    }
  }

  async function act(action) {
    try {
      if (action === 'push-enable') {
        // Ask first, inside the tap: iPhone only shows the prompt for a direct user action.
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          toast('沒有允許通知');
          return render();
        }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(info.publicKey) });
        const j = sub.toJSON();
        await api('/api/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, keys: j.keys } });
        toast('通知已開啟');
      } else if (action === 'push-disable') {
        const sub = await currentSubscription();
        if (sub) {
          await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } });
          await sub.unsubscribe();
        }
        toast('已關閉這支手機的通知');
      } else if (action === 'push-test') {
        await api('/api/push/test', { method: 'POST' });
        toast('已送出，幾秒內會收到');
        return;
      }
    } catch (e) {
      toast(e.message || '設定失敗，請再試一次');
    }
    render();
  }

  async function setPref(key, value) {
    try {
      const r = await api('/api/push/prefs', { method: 'PATCH', body: { [key]: value } });
      info.prefs = r.prefs;
    } catch (e) {
      toast(e.message);
      render();
    }
  }

  return { render, act, setPref };
}
