import { api, getPasskey, passkeyErrorMessage, passkeysSupported } from './passkey.js';

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SWATCH_NAMES = ['奶茶', '鼠尾草', '霧藍', '乾燥玫瑰', '燕麥', '薰衣草'];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

let state = null; // latest data from the server
let busy = false; // a tick is on its way to the server

function showOnly(id) {
  for (const v of ['loading-view', 'login-view', 'app-view']) $(v).hidden = v !== id;
}

function setMessage(elId, text, kind = 'error') {
  const el = $(elId);
  el.textContent = text || '';
  el.dataset.kind = kind;
  el.hidden = !text;
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2200);
}

// ---------- dates (all YYYY-MM-DD in Taiwan time) ----------
const twDate = (unixSeconds) => new Date(unixSeconds * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const twTime = (unixSeconds) => new Date(unixSeconds * 1000 + 8 * 3600 * 1000).toISOString().slice(11, 16);

function prettyToday(d) {
  const [y, m, day] = d.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return `${m} 月 ${day} 日 星期${WEEKDAYS[wd]}`;
}

// ---------- data helpers ----------
const key = (taskId, catId) => `${taskId}:${catId}`;
const userById = (id) => state.users.find((u) => u.id === id);
const userName = (id) => userById(id)?.name ?? '已移除的人';
// Each person gets a colour for their little badge: the first account rose, the second sage.
const userTone = (id) => (state.users.findIndex((u) => u.id === id) % 2 === 0 ? 'tone-a' : 'tone-b');
const initial = (name) => [...(name || '?')][0];

const activeCats = () => state.cats.filter((c) => !c.archived);
const activeTasks = (kind) => state.tasks.filter((t) => t.kind === kind && !t.archived);

// Where an item stands today: done (and by whom), or how long since it was last done.
function status(task, cat) {
  const k = key(task.id, cat ? cat.id : 0);
  const todayLog = state.todayLogs.find((l) => key(l.task_id, l.cat_id) === k);
  if (todayLog) return { done: true, by: todayLog.user_id, at: todayLog.created_at };

  const last = state.last.find((l) => key(l.task_id, l.cat_id) === k);
  // Never done yet: count from when the item (or cat) was added, so a new app isn't all red.
  const since = last
    ? last.done_date
    : twDate(Math.max(task.created_at, cat ? cat.created_at : 0));
  const days = daysBetween(since, state.today);
  return {
    done: false,
    days,
    lastBy: last?.user_id ?? null,
    hasLast: !!last,
    due: days >= task.interval_days,
    overdue: days > task.interval_days,
  };
}

// ---------- Today screen ----------
function renderToday() {
  const cats = activeCats();
  const catTasks = activeTasks('cat');
  const chores = activeTasks('chore');

  const catCards = cats.length
    ? cats
        .map((cat) => {
          const chips = catTasks
            .map((t) => {
              const s = status(t, cat);
              const cls = s.done ? 'done' : s.overdue ? 'overdue' : '';
              const badge = s.done
                ? `<span class="who ${userTone(s.by)}" aria-label="${esc(userName(s.by))}做的">${esc(initial(userName(s.by)))}</span>`
                : s.overdue
                  ? `<span class="late" aria-hidden="true">${s.days > 99 ? '99+' : s.days}天</span>`
                  : '';
              const label = `${t.name}${s.done ? `，${userName(s.by)}做了` : s.overdue ? `，已 ${s.days} 天沒做` : ''}`;
              return `<button class="chip ${cls}" data-act="tick" data-task="${t.id}" data-cat="${cat.id}" aria-pressed="${s.done}" aria-label="${esc(label)}">
                <span class="chip-ico" aria-hidden="true">${esc(t.icon)}</span><span class="chip-name">${esc(t.name)}</span>${badge}
              </button>`;
            })
            .join('');
          return `<section class="card cat-card">
            <h3 class="cat-head"><span class="avatar sw${cat.color}" aria-hidden="true">${esc(initial(cat.name))}</span>${esc(cat.name)}</h3>
            <div class="chips">${chips || '<p class="muted">還沒有照顧項目，可以到設定新增。</p>'}</div>
          </section>`;
        })
        .join('')
    : `<section class="card empty">
        <p>還沒有貓咪資料 🐱</p>
        <button class="btn primary" data-act="add-cat">新增貓咪</button>
      </section>`;

  const choreRows = chores
    .map((t) => {
      const s = status(t, null);
      let sub;
      if (s.done) sub = `<span class="who ${userTone(s.by)}" aria-hidden="true">${esc(initial(userName(s.by)))}</span>${esc(userName(s.by))} · ${twTime(s.at)}`;
      else if (s.overdue) sub = s.days > 99 ? '很久沒做了' : `已 ${s.days} 天沒做`;
      else if (s.due) sub = '今天該做了';
      else if (s.hasLast) sub = `${s.days === 0 ? '今天' : `${s.days} 天前`} · ${esc(userName(s.lastBy))}`;
      else sub = `每 ${t.interval_days} 天`;
      const cls = s.done ? 'done' : s.overdue ? 'overdue' : s.due ? 'due' : '';
      return `<button class="row ${cls}" data-act="tick" data-task="${t.id}" data-cat="0" aria-pressed="${s.done}">
        <span class="row-ico" aria-hidden="true">${esc(t.icon)}</span>
        <span class="row-text"><span class="row-name">${esc(t.name)}</span><span class="row-sub">${sub}</span></span>
        <span class="check" aria-hidden="true">${s.done ? '✓' : ''}</span>
      </button>`;
    })
    .join('');

  $('screen').innerHTML = `
    <header class="top">
      <img src="/icons/icon-192.png" alt="" class="logo">
      <div>
        <h1>毛孩與我們</h1>
        <p class="sub">${prettyToday(state.today)}</p>
      </div>
    </header>
    <h2 class="section-title">貓咪</h2>
    ${catCards}
    <h2 class="section-title">家事</h2>
    <section class="card list">${choreRows || '<p class="muted">還沒有家事項目。</p>'}</section>
    <p class="hint center">點一下打勾，再點一次取消。紅色是超過天數還沒做的。</p>`;
}

async function tick(el) {
  if (busy) return;
  const taskId = Number(el.dataset.task);
  const catId = Number(el.dataset.cat);
  const done = el.getAttribute('aria-pressed') !== 'true';
  busy = true;
  el.classList.add('pending');
  try {
    state = await api('/api/logs', { method: 'POST', body: { taskId, catId, done } });
    render();
    if (!done) toast('已取消打勾');
  } catch (e) {
    el.classList.remove('pending');
    handleError(e);
  } finally {
    busy = false;
  }
}

// ---------- Settings screen ----------
function renderSettings() {
  const cats = state.cats;
  const catRows = cats
    .filter((c) => !c.archived)
    .map(
      (c) => `<button class="row" data-act="edit-cat" data-id="${c.id}">
        <span class="avatar sw${c.color}" aria-hidden="true">${esc(initial(c.name))}</span>
        <span class="row-text"><span class="row-name">${esc(c.name)}</span></span>
        <span class="chev" aria-hidden="true">›</span>
      </button>`
    )
    .join('');
  const archivedCats = cats.filter((c) => c.archived);

  const taskRows = (kind) =>
    activeTasks(kind)
      .map(
        (t) => `<button class="row" data-act="edit-task" data-id="${t.id}">
          <span class="row-ico" aria-hidden="true">${esc(t.icon)}</span>
          <span class="row-text"><span class="row-name">${esc(t.name)}</span><span class="row-sub">每 ${t.interval_days} 天</span></span>
          <span class="chev" aria-hidden="true">›</span>
        </button>`
      )
      .join('');
  const hiddenTasks = state.tasks.filter((t) => t.archived);

  const restoreList = (items, act, label) =>
    items.length
      ? `<details class="hidden-list"><summary>${label}（${items.length}）</summary>
          ${items
            .map(
              (x) => `<div class="restore-row"><span>${esc(x.icon ?? '🐱')} ${esc(x.name)}</span>
                <button class="btn small" data-act="${act}" data-id="${x.id}">恢復</button></div>`
            )
            .join('')}
        </details>`
      : '';

  $('screen').innerHTML = `
    <header class="top"><div><h1>設定</h1><p class="sub">兩個人改的設定會同步</p></div></header>
    <p id="app-message" class="message" hidden></p>

    <section class="card">
      <h3>我的名字</h3>
      <p class="muted small">打勾時會顯示是誰做的。</p>
      <div class="inline-form">
        <input id="my-name" type="text" maxlength="20" value="${esc(state.me.name)}" autocomplete="nickname" aria-label="我的名字">
        <button class="btn small primary" data-act="save-name">儲存</button>
      </div>
    </section>

    <h2 class="section-title">貓咪</h2>
    <section class="card list">
      ${catRows || '<p class="muted pad">還沒有貓咪。</p>'}
      <button class="row add" data-act="add-cat"><span class="row-ico" aria-hidden="true">＋</span><span class="row-text"><span class="row-name">新增貓咪</span></span></button>
      ${restoreList(archivedCats, 'restore-cat', '已移除的貓咪')}
    </section>

    <h2 class="section-title">每隻貓都要做的</h2>
    <section class="card list">
      ${taskRows('cat')}
      <button class="row add" data-act="add-task" data-kind="cat"><span class="row-ico" aria-hidden="true">＋</span><span class="row-text"><span class="row-name">新增照顧項目</span></span></button>
    </section>

    <h2 class="section-title">家事</h2>
    <section class="card list">
      ${taskRows('chore')}
      <button class="row add" data-act="add-task" data-kind="chore"><span class="row-ico" aria-hidden="true">＋</span><span class="row-text"><span class="row-name">新增家事</span></span></button>
      ${restoreList(hiddenTasks, 'restore-task', '已隱藏的項目')}
    </section>

    <section class="card">
      <h3>登出</h3>
      <button class="btn" data-act="logout">登出這支手機</button>
      <button class="btn danger" data-act="logout-all">登出我所有的裝置</button>
    </section>`;
}

// ---------- bottom sheet editor ----------
function openSheet(html) {
  $('sheet').innerHTML = html;
  $('sheet').hidden = false;
  $('sheet-backdrop').hidden = false;
  // Only pop the keyboard up when adding something new.
  const first = $('sheet').querySelector('input[type=text]');
  if (first && !first.value) first.focus();
}
function closeSheet() {
  $('sheet').hidden = true;
  $('sheet-backdrop').hidden = true;
  $('sheet').innerHTML = '';
}

function catSheet(cat) {
  const color = cat ? cat.color : activeCats().length % SWATCH_NAMES.length;
  const swatches = SWATCH_NAMES.map(
    (n, i) =>
      `<label class="swatch sw${i}"><input type="radio" name="color" value="${i}" ${i === color ? 'checked' : ''}><span class="visually-hidden">${n}</span></label>`
  ).join('');
  openSheet(`
    <h3>${cat ? '編輯貓咪' : '新增貓咪'}</h3>
    <p id="sheet-message" class="message" hidden></p>
    <label class="field"><span>名字</span><input id="cat-name" type="text" maxlength="20" value="${esc(cat?.name ?? '')}" placeholder="例如：咪咪"></label>
    <fieldset class="field"><legend>代表色</legend><div class="swatches">${swatches}</div></fieldset>
    <button class="btn primary" data-act="save-cat" data-id="${cat?.id ?? ''}">儲存</button>
    ${cat ? `<button class="btn danger" data-act="remove-cat" data-id="${cat.id}">移除這隻貓咪</button>` : ''}
    <button class="btn ghost" data-act="close-sheet">取消</button>`);
}

function taskSheet(task, kind) {
  const k = task ? task.kind : kind;
  openSheet(`
    <h3>${task ? '編輯項目' : k === 'cat' ? '新增照顧項目' : '新增家事'}</h3>
    <p class="muted small">${k === 'cat' ? '每隻貓都會有這個項目。' : '整個家做一次就好。'}</p>
    <p id="sheet-message" class="message" hidden></p>
    <div class="two-col">
      <label class="field icon-field"><span>圖示</span><input id="task-icon" type="text" maxlength="8" value="${esc(task?.icon ?? '')}" placeholder="${k === 'cat' ? '🐾' : '🏠'}"></label>
      <label class="field"><span>名稱</span><input id="task-name" type="text" maxlength="10" value="${esc(task?.name ?? '')}" placeholder="例如：${k === 'cat' ? '剪指甲' : '澆花'}"></label>
    </div>
    <div class="field"><span>多久做一次</span>
      <div class="stepper">
        <button class="btn small" data-act="step" data-d="-1" aria-label="少一天">−</button>
        <span>每 <strong id="task-days">${task?.interval_days ?? 1}</strong> 天</span>
        <button class="btn small" data-act="step" data-d="1" aria-label="多一天">＋</button>
      </div>
      <p class="muted small">超過這個天數沒做，就會變紅色提醒。</p>
    </div>
    <button class="btn primary" data-act="save-task" data-id="${task?.id ?? ''}" data-kind="${k}">儲存</button>
    ${task ? `<button class="btn danger" data-act="hide-task" data-id="${task.id}">隱藏這個項目</button>` : ''}
    <button class="btn ghost" data-act="close-sheet">取消</button>`);
}

// A remove button asks to be tapped twice instead of popping up a dialog.
function confirmTwice(el, text) {
  if (el.dataset.armed) return true;
  el.dataset.armed = '1';
  el.textContent = text;
  setTimeout(() => {
    if (el.isConnected) delete el.dataset.armed;
  }, 4000);
  return false;
}

async function save(path, method, body, done) {
  try {
    state = await api(path, { method, body });
    closeSheet();
    render();
    if (done) toast(done);
  } catch (e) {
    if (!$('sheet').hidden) setMessage('sheet-message', e.message);
    else handleError(e);
  }
}

// ---------- actions ----------
const actions = {
  tick: (el) => tick(el),
  'add-cat': () => {
    go('settings');
    catSheet(null);
  },
  'edit-cat': (el) => catSheet(state.cats.find((c) => c.id === Number(el.dataset.id))),
  'save-cat': (el) => {
    const name = $('cat-name').value.trim();
    if (!name) return setMessage('sheet-message', '請輸入貓咪的名字。');
    const color = Number($('sheet').querySelector('input[name=color]:checked')?.value ?? 0);
    const id = el.dataset.id;
    save(id ? `/api/cats/${id}` : '/api/cats', id ? 'PATCH' : 'POST', { name, color }, '已儲存');
  },
  'remove-cat': (el) => {
    if (!confirmTwice(el, '再按一次確認移除（紀錄會保留）')) return;
    save(`/api/cats/${el.dataset.id}`, 'PATCH', { archived: true }, '已移除');
  },
  'restore-cat': (el) => save(`/api/cats/${el.dataset.id}`, 'PATCH', { archived: false }, '已恢復'),
  'add-task': (el) => taskSheet(null, el.dataset.kind),
  'edit-task': (el) => taskSheet(state.tasks.find((t) => t.id === Number(el.dataset.id))),
  step: (el) => {
    const n = Math.min(60, Math.max(1, Number($('task-days').textContent) + Number(el.dataset.d)));
    $('task-days').textContent = n;
  },
  'save-task': (el) => {
    const name = $('task-name').value.trim();
    if (!name) return setMessage('sheet-message', '請輸入項目名稱。');
    const body = { name, intervalDays: Number($('task-days').textContent) };
    const icon = $('task-icon').value.trim();
    if (icon) body.icon = icon;
    const id = el.dataset.id;
    if (!id) body.kind = el.dataset.kind;
    save(id ? `/api/tasks/${id}` : '/api/tasks', id ? 'PATCH' : 'POST', body, '已儲存');
  },
  'hide-task': (el) => {
    if (!confirmTwice(el, '再按一次確認隱藏（紀錄會保留）')) return;
    save(`/api/tasks/${el.dataset.id}`, 'PATCH', { archived: true }, '已隱藏');
  },
  'restore-task': (el) => save(`/api/tasks/${el.dataset.id}`, 'PATCH', { archived: false }, '已恢復'),
  'save-name': () => {
    const name = $('my-name').value.trim();
    if (!name) return setMessage('app-message', '請輸入名字。');
    save('/api/me', 'PATCH', { name }, '名字已更新');
  },
  'close-sheet': () => closeSheet(),
  logout: () => logout(),
  'logout-all': (el) => {
    if (!confirmTwice(el, '再按一次確認登出所有裝置')) return;
    logoutAll();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) {
    e.preventDefault();
    actions[el.dataset.act](el);
  }
});
$('sheet-backdrop').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sheet').hidden) closeSheet();
});

// ---------- tabs ----------
const currentTab = () => (location.hash === '#settings' ? 'settings' : 'today');
function go(tab) {
  if (currentTab() !== tab) history.replaceState(null, '', tab === 'today' ? location.pathname : '#settings');
  render();
}
for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => go(b.dataset.tab));
window.addEventListener('hashchange', () => state && render());

function render() {
  if (!state) return;
  const tab = currentTab();
  for (const b of document.querySelectorAll('.tabbar button')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  if (tab === 'settings') renderSettings();
  else renderToday();
}

function handleError(e) {
  if (e.status === 401) return showLogin('登入已過期，請重新登入。');
  toast(e.message);
}

// ---------- login ----------
function showLogin(message = '', kind = 'error') {
  state = null;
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
    handleError(e);
  }
}

async function logoutAll() {
  try {
    const r = await api('/api/logout-all', { method: 'POST' });
    showLogin(`已登出 ${r.count} 個裝置。`, 'ok');
  } catch (e) {
    handleError(e);
  }
}

$('login-btn').addEventListener('click', login);

// ---------- coming back to the app ----------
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

// Don't throw away something half typed or a sheet that is open.
const isBusy = () =>
  !$('sheet').hidden || (document.activeElement?.matches?.('input, textarea') && document.activeElement.value);

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || isBusy()) return;
  const v = await fetchVersion();
  if (v && loadedVersion && v !== loadedVersion) return location.reload();
  // Pick up what the other person ticked meanwhile (and a new day after midnight).
  if (state && !$('app-view').hidden) {
    try {
      state = await api('/api/state');
      render();
    } catch (e) {
      handleError(e);
    }
  }
});

// ---------- start ----------
async function start() {
  try {
    state = await api('/api/state');
  } catch (e) {
    if (e.status === 401) return showLogin();
    $('loading-text').textContent = e.message;
    return showOnly('loading-view');
  }
  showOnly('app-view');
  render();
}

start();
