import { api, getPasskey, passkeyErrorMessage, passkeysSupported } from './passkey.js';
import { clearBadge, createNotifyCard, registerServiceWorker } from './notify.js';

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
// Three sections: care items (per cat), chores, habits. Habits are stored as chores with habit = 1.
const groupOf = (t) => (t.kind === 'cat' ? 'cat' : t.habit ? 'habit' : 'chore');
const activeTasks = (group) => state.tasks.filter((t) => groupOf(t) === group && !t.archived);
const GROUP_LABEL = { cat: '貓咪照顧', chore: '家事', habit: '習慣 Habits' };
// View-only people (viewer) can look but not tick or change settings.
const isViewer = () => !!state?.me?.viewer;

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
    // 非必要 items are never "due" or red.
    due: !task.optional && days >= task.interval_days,
    overdue: !task.optional && days > task.interval_days,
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
              const cls = `${s.done ? 'done' : s.overdue ? 'overdue' : ''}${t.optional ? ' optional' : ''}`;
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

  // Chores and habits share the same row layout.
  const rowsFor = (items) =>
    items
      .map((t) => {
        const s = status(t, null);
        let sub;
        // Timed habits (跑步…) show today's records and open the record form when tapped.
        const entries = t.timed ? state.todayEntries.filter((e) => e.task_id === t.id) : [];
        if (t.timed && entries.length) sub = entrySummary(entries);
        else if (s.done) sub = `<span class="who ${userTone(s.by)}" aria-hidden="true">${esc(initial(userName(s.by)))}</span>${esc(userName(s.by))} · ${twTime(s.at)}`;
        else if (s.overdue) sub = s.days > 99 ? '很久沒做了' : `已 ${s.days} 天沒做`;
        else if (s.due) sub = '今天該做了';
        else if (s.hasLast) sub = `${s.days === 0 ? '今天' : `${s.days} 天前`} · ${esc(userName(s.lastBy))}`;
        else sub = t.optional ? '非必要' : `每 ${t.interval_days} 天`;
        const cls = `${s.done ? 'done' : s.overdue ? 'overdue' : s.due ? 'due' : ''}${t.optional ? ' optional' : ''}`;
        const act = t.timed ? `data-act="entry-sheet" data-date="${state.today}"` : 'data-act="tick" data-cat="0"';
        return `<button class="row ${cls}" ${act} data-task="${t.id}" aria-pressed="${s.done}">
          <span class="row-ico" aria-hidden="true">${esc(t.icon)}</span>
          <span class="row-text"><span class="row-name">${esc(t.name)}${t.timed ? ' <span class="timed-tag">⏱</span>' : ''}</span><span class="row-sub">${sub}</span></span>
          <span class="check" aria-hidden="true">${s.done ? '✓' : t.timed ? '＋' : ''}</span>
        </button>`;
      })
      .join('');
  const choreRows = rowsFor(chores);
  const habitRows = rowsFor(activeTasks('habit'));

  $('screen').innerHTML = `
    <header class="top">
      <img src="/icons/icon-192.png" alt="" class="logo">
      <div>
        <h1>Habits Together</h1>
        <p class="sub">${prettyToday(state.today)}</p>
      </div>
    </header>
    ${isViewer() ? '<p class="message" data-kind="ok">👀 觀看模式：可以看進度，但不能打勾。</p>' : ''}
    <h2 class="section-title">貓咪</h2>
    ${catCards}
    <h2 class="section-title">家事</h2>
    <section class="card list">${choreRows || '<p class="muted pad">還沒有家事項目。</p>'}</section>
    <h2 class="section-title">習慣 Habits</h2>
    <section class="card list">${habitRows || '<p class="muted pad">還沒有習慣，可以到設定新增，例如運動。</p>'}</section>
    <p class="hint center">${isViewer() ? '紅色是超過天數還沒做的，虛線框是非必要項目。' : '點一下打勾，再點一次取消。紅色是超過天數還沒做的，虛線框是非必要項目。'}</p>`;
}

async function tick(el) {
  if (isViewer()) return toast('觀看模式：只能看，不能打勾');
  if (busy) return;
  const taskId = Number(el.dataset.task);
  const catId = Number(el.dataset.cat);
  const done = el.getAttribute('aria-pressed') !== 'true';
  busy = true;
  el.classList.add('pending');
  try {
    state = await api('/api/logs', { method: 'POST', body: { taskId, catId, done } });
    hist.loaded = null; // the calendar needs a fresh read next time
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
          <span class="row-text"><span class="row-name">${esc(t.name)}</span><span class="row-sub">${t.optional ? '非必要（不提醒）' : `每 ${t.interval_days} 天`}</span></span>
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

    ${isViewer() ? `<section class="card"><h3>👀 觀看模式</h3><p class="muted small">你可以看今天的進度、紀錄和統計，也能改自己的名字和通知；貓咪和項目的設定由對方管理。</p></section>` : `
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
    </section>

    <h2 class="section-title">習慣 Habits</h2>
    <section class="card list">
      ${taskRows('habit')}
      <button class="row add" data-act="add-task" data-kind="habit"><span class="row-ico" aria-hidden="true">＋</span><span class="row-text"><span class="row-name">新增習慣</span></span></button>
      ${restoreList(hiddenTasks, 'restore-task', '已隱藏的項目')}
    </section>
    `}

    <h2 class="section-title">通知</h2>
    <section class="card">
      <div id="push-body"><p class="muted small">載入中…</p></div>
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

const TASK_TEXT = {
  cat: { add: '新增照顧項目', note: '每隻貓都會有這個項目。', icon: '🐾', example: '剪指甲' },
  chore: { add: '新增家事', note: '整個家做一次就好。', icon: '🏠', example: '澆花' },
  habit: { add: '新增習慣', note: '自己的好習慣，例如運動、喝水。', icon: '⭐', example: '運動' },
};

function taskSheet(task, group) {
  const g = task ? groupOf(task) : group;
  const text = TASK_TEXT[g];
  const optional = !!task?.optional;
  // Chores and habits can be moved between the two sections.
  const sectionPick =
    g === 'cat'
      ? ''
      : `<fieldset class="field"><legend>放在哪一區</legend><div class="seg">
          <label><input type="radio" name="task-group" value="chore" ${g === 'chore' ? 'checked' : ''}><span>家事</span></label>
          <label><input type="radio" name="task-group" value="habit" ${g === 'habit' ? 'checked' : ''}><span>習慣 Habits</span></label>
        </div></fieldset>`;
  openSheet(`
    <h3>${task ? '編輯項目' : text.add}</h3>
    <p class="muted small">${text.note}</p>
    <p id="sheet-message" class="message" hidden></p>
    <div class="two-col">
      <label class="field icon-field"><span>圖示</span><input id="task-icon" type="text" maxlength="8" value="${esc(task?.icon ?? '')}" placeholder="${text.icon}"></label>
      <label class="field"><span>名稱</span><input id="task-name" type="text" maxlength="10" value="${esc(task?.name ?? '')}" placeholder="例如：${text.example}"></label>
    </div>
    ${sectionPick}
    <label class="toggle-row">
      <div>非必要（不提醒）<small>需要時才做，例如餵藥。不會變紅色、不會在晚上提醒。</small></div>
      <span class="switch"><input type="checkbox" id="task-optional" ${optional ? 'checked' : ''}><span></span></span>
    </label>
    ${
      g === 'cat'
        ? ''
        : `<label class="toggle-row">
      <div>記錄時間 ⏱<small>點開時填開始時間和持續多久，一天可以記很多筆，例如跑步。</small></div>
      <span class="switch"><input type="checkbox" id="task-timed" ${task?.timed ? 'checked' : ''}><span></span></span>
    </label>
    <label class="toggle-row" id="task-distance-row" ${task?.timed ? '' : 'hidden'}>
      <div>也記錄距離<small>例如跑了 5.2 公里，可以不填。</small></div>
      <span class="switch"><input type="checkbox" id="task-distance" ${task?.track_distance ? 'checked' : ''}><span></span></span>
    </label>`
    }
    <div class="field" id="task-interval" ${optional ? 'hidden' : ''}><span>多久做一次</span>
      <div class="stepper">
        <button class="btn small" data-act="step" data-d="-1" aria-label="少一天">−</button>
        <span>每 <strong id="task-days">${task?.interval_days ?? (g === 'habit' ? 2 : 1)}</strong> 天</span>
        <button class="btn small" data-act="step" data-d="1" aria-label="多一天">＋</button>
      </div>
      <p class="muted small">超過這個天數沒做，就會變紅色提醒。</p>
    </div>
    <button class="btn primary" data-act="save-task" data-id="${task?.id ?? ''}" data-kind="${g}">儲存</button>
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
// Things a view-only person can't do (the server refuses them too).
const EDIT_ACTIONS = new Set(['add-cat', 'edit-cat', 'save-cat', 'remove-cat', 'restore-cat', 'add-task', 'edit-task', 'save-task', 'hide-task', 'restore-task', 'day-tick']);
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
    const body = { name, intervalDays: Number($('task-days').textContent), optional: $('task-optional').checked };
    if ($('task-timed')) {
      body.timed = $('task-timed').checked;
      body.trackDistance = body.timed && $('task-distance').checked;
    }
    const icon = $('task-icon').value.trim();
    if (icon) body.icon = icon;
    const id = el.dataset.id;
    const picked = $('sheet').querySelector('input[name=task-group]:checked')?.value;
    if (!id) body.kind = picked || el.dataset.kind;
    else if (picked) body.habit = picked === 'habit';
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
    if (isViewer() && EDIT_ACTIONS.has(el.dataset.act)) return toast('觀看模式：只能看，不能修改');
    actions[el.dataset.act](el);
  }
});
$('sheet-backdrop').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sheet').hidden) closeSheet();
});

// ---------- tabs ----------
const TABS = ['today', 'history', 'settings'];
const currentTab = () => {
  const t = location.hash.slice(1);
  return TABS.includes(t) ? t : 'today';
};
function go(tab) {
  if (currentTab() !== tab) history.replaceState(null, '', tab === 'today' ? location.pathname : `#${tab}`);
  window.scrollTo(0, 0);
  render();
}
for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => go(b.dataset.tab));
window.addEventListener('hashchange', () => state && render());

function render() {
  if (!state) return;
  const tab = currentTab();
  for (const b of document.querySelectorAll('.tabbar button')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  if (tab === 'settings') {
    renderSettings();
    notifyCard.render();
  } else if (tab === 'history') showHistory();
  else renderToday();
}

// ---------- History (紀錄) screen ----------
// hist holds one month of ticks; filter is 'all', 'chore', or a cat id.
const hist = { month: null, logs: [], entries: [], filter: 'all', loading: false };
const thisMonth = () => state.today.slice(0, 7);
const BACKFILL_DAYS = 6; // same rule as the server: today plus the 6 days before

function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

async function loadHistory(month) {
  hist.loading = true;
  try {
    const r = await api(`/api/history?month=${month}`);
    hist.month = r.month;
    hist.logs = r.logs;
    hist.entries = r.entries || [];
  } finally {
    hist.loading = false;
  }
}

async function showHistory() {
  if (!hist.month) hist.month = thisMonth();
  if (!hist.loaded || hist.loaded !== hist.month) {
    $('screen').innerHTML = '<p class="muted center pad">載入中…</p>';
    try {
      await loadHistory(hist.month);
      hist.loaded = hist.month;
    } catch (e) {
      return handleError(e);
    }
  }
  if (currentTab() === 'history') renderHistory();
}

const taskById = (id) => state.tasks.find((t) => t.id === id);

// Does a tick belong to the current filter? ('all', 'chore', 'habit', or a cat id)
function inFilter(log) {
  if (hist.filter === 'all') return true;
  const t = taskById(log.task_id);
  if (hist.filter === 'chore' || hist.filter === 'habit') return log.cat_id === 0 && t && groupOf(t) === hist.filter;
  return log.cat_id === Number(hist.filter);
}

// How many ticks a full day would have for the current filter (active, 必要 items only).
function expectedPerDay() {
  const required = (g) => activeTasks(g).filter((t) => !t.optional).length;
  if (hist.filter === 'all') return activeCats().length * required('cat') + required('chore') + required('habit');
  if (hist.filter === 'chore' || hist.filter === 'habit') return required(hist.filter);
  return required('cat');
}

function renderHistory() {
  const month = hist.month;
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const logs = hist.logs.filter(inFilter);
  // Calendar shading counts 必要 items only, so a day without 餵藥 isn't lighter.
  const perDay = {};
  for (const l of logs) if (!taskById(l.task_id)?.optional) perDay[l.done_date] = (perDay[l.done_date] || 0) + 1;
  const expected = Math.max(1, expectedPerDay());

  const cells = [];
  for (let i = 0; i < firstWeekday; i++) cells.push('<span class="cal-cell blank"></span>');
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const n = perDay[date] || 0;
    const ratio = n / expected;
    const lv = n === 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.8 ? 3 : 4;
    const future = date > state.today;
    const cls = `cal-cell lv${lv}${date === state.today ? ' today' : ''}${future ? ' future' : ''}`;
    cells.push(
      future
        ? `<span class="${cls}" aria-hidden="true">${d}</span>`
        : `<button class="${cls}" data-act="open-day" data-date="${date}" aria-label="${m} 月 ${d} 日，完成 ${n} 項">${d}</button>`
    );
  }

  const filters = [
    ['all', '全部', ''],
    ...activeCats().map((c) => [String(c.id), c.name, `<span class="dot sw${c.color}" aria-hidden="true"></span>`]),
    ['chore', '家事', ''],
    ['habit', '習慣', ''],
  ]
    .map(
      ([v, label, dot]) =>
        `<button class="filter${String(hist.filter) === v ? ' on' : ''}" data-act="filter" data-v="${v}" aria-pressed="${String(hist.filter) === v}">${dot}${esc(label)}</button>`
    )
    .join('');

  $('screen').innerHTML = `
    <header class="top"><div><h1>紀錄</h1><p class="sub">點某一天看明細，7 天內可以補記</p></div></header>
    <div class="filters" role="group" aria-label="篩選">${filters}</div>
    <section class="card">
      <div class="month-nav">
        <button class="btn small" data-act="month" data-by="-1" aria-label="上個月">‹</button>
        <strong>${y} 年 ${m} 月</strong>
        <button class="btn small" data-act="month" data-by="1" aria-label="下個月" ${month >= thisMonth() ? 'disabled' : ''}>›</button>
      </div>
      <div class="cal">
        ${WEEKDAYS.map((w) => `<span class="cal-head">${w}</span>`).join('')}
        ${cells.join('')}
      </div>
      <div class="legend" aria-hidden="true">少<span class="cal-key lv0"></span><span class="cal-key lv1"></span><span class="cal-key lv2"></span><span class="cal-key lv3"></span><span class="cal-key lv4"></span>多</div>
    </section>
    ${renderHabitLog(m)}
    ${renderMonthStats(logs, m)}`;
}

// "12/2（二）"
function shortDate(date) {
  const [y, mo, d] = date.split('-').map(Number);
  return `${mo}/${d}（${WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]}）`;
}

// 習慣紀錄: every habit session this month with its date and time, newest first.
// Habits ticked without details (older ticks, or items that don't record time) are listed too.
function renderHabitLog(m) {
  if (hist.filter !== 'all' && hist.filter !== 'habit') return '';
  const habitIds = new Set(state.tasks.filter((t) => groupOf(t) === 'habit').map((t) => t.id));
  const items = hist.entries
    .filter((e) => habitIds.has(e.task_id))
    .map((e) => ({ date: e.done_date, time: e.start_time, e }));
  const withEntries = new Set(items.map((x) => `${x.e.task_id}:${x.date}`));
  for (const l of hist.logs) {
    if (!habitIds.has(l.task_id) || withEntries.has(`${l.task_id}:${l.done_date}`)) continue;
    const sameDay = twDate(l.created_at) === l.done_date;
    items.push({ date: l.done_date, time: sameDay ? twTime(l.created_at) : '', l });
  }
  items.sort((a, b) => (a.date === b.date ? (b.time || '').localeCompare(a.time || '') : b.date.localeCompare(a.date)));

  const rows = items
    .map((x) => {
      const taskId = x.e ? x.e.task_id : x.l.task_id;
      const t = taskById(taskId);
      const detail = x.e
        ? `${fmtMinutes(x.e.minutes)}${x.e.distance_km ? ` · ${fmtKm(x.e.distance_km)}` : ''}`
        : x.time
          ? '打勾'
          : '補記';
      const when = `<span class="log-when"><span class="log-date">${shortDate(x.date)}</span><span class="log-time">${x.time || '—'}</span></span>`;
      const text = `<span class="row-ico" aria-hidden="true">${esc(t?.icon ?? '•')}</span>
        <span class="row-text"><span class="row-name">${esc(t?.name ?? '已刪除的項目')}</span><span class="row-sub">${esc(detail)}</span></span>`;
      // Records within the last 7 days open their edit form.
      const editable = x.e && !isViewer() && daysBetween(x.date, state.today) <= BACKFILL_DAYS;
      return editable
        ? `<button class="row log-row" data-act="edit-entry" data-id="${x.e.id}" data-task="${taskId}" data-date="${x.date}">${when}${text}<span class="chev" aria-hidden="true">✎</span></button>`
        : `<div class="row log-row">${when}${text}</div>`;
    })
    .join('');

  return `
    <h2 class="section-title">${m} 月習慣紀錄</h2>
    <section class="card list">${rows || '<p class="muted pad">這個月還沒有習慣紀錄。</p>'}</section>`;
}

function renderMonthStats(logs, m) {
  // Who did how much this month.
  const byUser = state.users
    .map((u) => ({ u, n: logs.filter((l) => l.user_id === u.id).length }))
    .filter((x) => x.n > 0 || state.users.length <= 2);
  const maxUser = Math.max(1, ...byUser.map((x) => x.n));
  const people = byUser
    .map(
      ({ u, n }) => `<div class="stat-row">
        <span class="who ${userTone(u.id)}" aria-hidden="true">${esc(initial(u.name))}</span>
        <span class="stat-name">${esc(u.name)}</span>
        <span class="bar"><span class="bar-fill ${userTone(u.id)} w${Math.round((n / maxUser) * 10)}"></span></span>
        <span class="stat-n">${n} 次</span>
      </div>`
    )
    .join('');

  // Each item: how many times this month (per cat for care items).
  const count = (taskId, catId) => logs.filter((l) => l.task_id === taskId && l.cat_id === catId).length;
  const catsShown =
    hist.filter === 'all' ? activeCats() : hist.filter === 'chore' || hist.filter === 'habit' ? [] : activeCats().filter((c) => String(c.id) === String(hist.filter));
  const careRows = catsShown.length
    ? activeTasks('cat')
        .map((t) => {
          const parts = catsShown.map((c) => (catsShown.length > 1 ? `${esc(c.name)} ${count(t.id, c.id)}` : `${count(t.id, c.id)} 次`));
          return `<div class="stat-row"><span class="row-ico" aria-hidden="true">${esc(t.icon)}</span><span class="stat-name">${esc(t.name)}</span><span class="stat-detail">${parts.join('・')}</span></div>`;
        })
        .join('')
    : '';
  // Timed habits: number of sessions, total time and distance this month.
  const timedTotal = (taskId) => {
    const list = hist.entries.filter((e) => e.task_id === taskId);
    if (!list.length) return '0 次';
    const min = list.reduce((a, e) => a + e.minutes, 0);
    const km = list.reduce((a, e) => a + (e.distance_km || 0), 0);
    return esc(`${list.length} 次・共 ${fmtMinutes(min)}${km ? `・${fmtKm(km)}` : ''}`);
  };
  const onceRows = (g) =>
    hist.filter === 'all' || hist.filter === g
      ? activeTasks(g)
          .map(
            (t) =>
              `<div class="stat-row"><span class="row-ico" aria-hidden="true">${esc(t.icon)}</span><span class="stat-name">${esc(t.name)}</span><span class="stat-detail">${t.timed ? timedTotal(t.id) : `${count(t.id, 0)} 次`}</span></div>`
          )
          .join('')
      : '';
  const choreRows = onceRows('chore');
  const habitRows = onceRows('habit');

  return `
    <h2 class="section-title">${m} 月誰做了多少</h2>
    <section class="card">${people || '<p class="muted">這個月還沒有紀錄。</p>'}</section>
    <h2 class="section-title">${m} 月各項目次數</h2>
    <section class="card">
      ${careRows ? `<h3 class="stat-group">貓咪照顧</h3>${careRows}` : ''}
      ${choreRows ? `<h3 class="stat-group">家事</h3>${choreRows}` : ''}
      ${habitRows ? `<h3 class="stat-group">習慣 Habits</h3>${habitRows}` : ''}
    </section>`;
}

// One day's details in the bottom sheet. Within the last 7 days it can be edited like the Today screen.
function renderDaySheet(date) {
  const [y, m, d] = date.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const ago = daysBetween(date, state.today);
  const editable = !isViewer() && ago >= 0 && ago <= BACKFILL_DAYS;
  const dayLogs = hist.logs.filter((l) => l.done_date === date);
  const logFor = (taskId, catId) => dayLogs.find((l) => l.task_id === taskId && l.cat_id === catId);
  // A tick added later (補記) has no real time of day.
  const when = (l) => (twDate(l.created_at) === l.done_date ? twTime(l.created_at) : '補記');

  let body;
  if (editable) {
    const catBlocks = activeCats()
      .map((cat) => {
        const chips = activeTasks('cat')
          .map((t) => {
            const l = logFor(t.id, cat.id);
            const badge = l ? `<span class="who ${userTone(l.user_id)}" aria-hidden="true">${esc(initial(userName(l.user_id)))}</span>` : '';
            return `<button class="chip ${l ? 'done' : ''}${t.optional ? ' optional' : ''}" data-act="day-tick" data-date="${date}" data-task="${t.id}" data-cat="${cat.id}" aria-pressed="${!!l}" aria-label="${esc(`${cat.name} ${t.name}${l ? `，${userName(l.user_id)}做了` : ''}`)}">
              <span class="chip-ico" aria-hidden="true">${esc(t.icon)}</span><span class="chip-name">${esc(t.name)}</span>${badge}
            </button>`;
          })
          .join('');
        return `<h4 class="cat-head small-head"><span class="avatar sw${cat.color}" aria-hidden="true">${esc(initial(cat.name))}</span>${esc(cat.name)}</h4><div class="chips">${chips}</div>`;
      })
      .join('');
    const dayRows = (g) =>
      activeTasks(g)
        .map((t) => {
          const l = logFor(t.id, 0);
          const entries = t.timed ? hist.entries.filter((e) => e.task_id === t.id && e.done_date === date) : [];
          const sub = entries.length
            ? entrySummary(entries)
            : l
              ? `<span class="who ${userTone(l.user_id)}" aria-hidden="true">${esc(initial(userName(l.user_id)))}</span>${esc(userName(l.user_id))} · ${when(l)}`
              : '沒做';
          // Timed habits open the record form for that day instead of ticking.
          const act = t.timed ? 'data-act="entry-sheet"' : 'data-act="day-tick" data-cat="0"';
          return `<button class="row ${l ? 'done' : ''}${t.optional ? ' optional' : ''}" ${act} data-date="${date}" data-task="${t.id}" aria-pressed="${!!l}">
            <span class="row-ico" aria-hidden="true">${esc(t.icon)}</span>
            <span class="row-text"><span class="row-name">${esc(t.name)}</span><span class="row-sub">${sub}</span></span>
            <span class="check" aria-hidden="true">${l ? '✓' : ''}</span>
          </button>`;
        })
        .join('');
    const chores = dayRows('chore');
    const habits = dayRows('habit');
    body = `${catBlocks}
      ${chores ? `<h4 class="small-head">家事</h4><div class="card list flat">${chores}</div>` : ''}
      ${habits ? `<h4 class="small-head">習慣 Habits</h4><div class="card list flat">${habits}</div>` : ''}
      <p class="muted small">${ago === 0 ? '這是今天。' : '點一下補記，再點一次取消。'}</p>`;
  } else {
    const items = dayLogs
      .map((l) => {
        const t = state.tasks.find((x) => x.id === l.task_id);
        const cat = state.cats.find((c) => c.id === l.cat_id);
        // Timed habits list each session with its details.
        const entries = hist.entries.filter((e) => e.task_id === l.task_id && e.done_date === date);
        if (entries.length)
          return entries
            .map(
              (e) => `<div class="stat-row"><span class="row-ico" aria-hidden="true">${esc(t?.icon ?? '•')}</span>
                <span class="stat-name">${esc(t?.name ?? '已刪除的項目')}</span>
                <span class="stat-detail">${esc(entryLine(e))}</span></div>`
            )
            .join('');
        return `<div class="stat-row"><span class="row-ico" aria-hidden="true">${esc(t?.icon ?? '•')}</span>
          <span class="stat-name">${cat ? `${esc(cat.name)} ` : ''}${esc(t?.name ?? '已刪除的項目')}</span>
          <span class="stat-detail"><span class="who ${userTone(l.user_id)}" aria-hidden="true">${esc(initial(userName(l.user_id)))}</span> ${when(l)}</span></div>`;
      })
      .join('');
    body = `${items || '<p class="muted">這天沒有紀錄。</p>'}<p class="muted small">${isViewer() ? '觀看模式只能查看。' : '超過 7 天的紀錄只能查看，不能修改。'}</p>`;
  }

  $('sheet').innerHTML = `
    <h3>${m} 月 ${d} 日 星期${wd}</h3>
    <p id="sheet-message" class="message" hidden></p>
    ${body}
    <button class="btn ghost" data-act="close-sheet">關閉</button>`;
}

function openDay(date) {
  renderDaySheet(date);
  $('sheet').hidden = false;
  $('sheet-backdrop').hidden = false;
  $('sheet').scrollTop = 0;
}

async function dayTick(el) {
  if (busy) return;
  const { date } = el.dataset;
  const done = el.getAttribute('aria-pressed') !== 'true';
  busy = true;
  el.classList.add('pending');
  try {
    state = await api('/api/logs', { method: 'POST', body: { taskId: Number(el.dataset.task), catId: Number(el.dataset.cat), done, date } });
    await loadHistory(hist.month);
    renderDaySheet(date);
    renderHistory();
  } catch (e) {
    el.classList.remove('pending');
    if (e.status === 401) return handleError(e);
    setMessage('sheet-message', e.message);
  } finally {
    busy = false;
  }
}

// ---------- Timed habit records (跑步 07:30 · 45 分鐘 · 5.2 公里) ----------
const fmtMinutes = (m) => (m >= 60 ? `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}` : `${m} 分鐘`);
const fmtKm = (km) => `${Math.round(km * 100) / 100} 公里`;
const entryLine = (e) => `${e.start_time} 開始 · ${fmtMinutes(e.minutes)}${e.distance_km ? ` · ${fmtKm(e.distance_km)}` : ''}`;

// One record: its own line; several: count and totals.
function entrySummary(list) {
  if (list.length === 1) return esc(entryLine(list[0]));
  const min = list.reduce((a, e) => a + e.minutes, 0);
  const km = list.reduce((a, e) => a + (e.distance_km || 0), 0);
  return esc(`${list.length} 次 · 共 ${fmtMinutes(min)}${km ? ` · ${fmtKm(km)}` : ''}`);
}

// Records for a task on a date: today's come with the state, other days with the month's history.
const entriesFor = (taskId, date) =>
  (date === state.today ? state.todayEntries : hist.entries.filter((e) => e.done_date === date)).filter((e) => e.task_id === taskId);

const nowHHMM = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 16);
const QUICK_MINUTES = [15, 30, 45, 60, 90];

// The record form in the bottom sheet. `editing` is a record to change, or null to add a new one.
function entrySheet(taskId, date, editing = null) {
  const t = taskById(taskId);
  const list = entriesFor(taskId, date);
  const [, m, d] = date.split('-').map(Number);
  const rows = list
    .map(
      (e) => `<button class="row entry-row${editing?.id === e.id ? ' editing' : ''}" data-act="edit-entry" data-id="${e.id}" data-task="${taskId}" data-date="${date}">
        <span class="row-text"><span class="row-name">${esc(entryLine(e))}</span><span class="row-sub"><span class="who ${userTone(e.user_id)}" aria-hidden="true">${esc(initial(userName(e.user_id)))}</span>${esc(userName(e.user_id))}</span></span>
        <span class="chev" aria-hidden="true">✎</span>
      </button>`
    )
    .join('');
  const quick = QUICK_MINUTES.map((q) => `<button class="btn small quick" data-act="quick-min" data-v="${q}">${q}</button>`).join('');
  openSheet(`
    <h3>${esc(t.icon)} ${esc(t.name)}<span class="muted small"> · ${date === state.today ? '今天' : `${m} 月 ${d} 日`}</span></h3>
    <p id="sheet-message" class="message" hidden></p>
    ${rows ? `<div class="card list flat">${rows}</div>` : ''}
    <h4 class="small-head">${editing ? '修改這筆紀錄' : rows ? '再記一筆' : '新增紀錄'}</h4>
    <div class="two-col">
      <label class="field"><span>開始時間</span><input id="entry-start" type="time" value="${editing ? editing.start_time : nowHHMM()}"></label>
      <label class="field"><span>持續（分鐘）</span><input id="entry-min" type="number" inputmode="numeric" min="1" max="600" value="${editing?.minutes ?? ''}" placeholder="例如 45"></label>
    </div>
    <div class="quick-row" role="group" aria-label="常用分鐘數">${quick}</div>
    ${t.track_distance ? `<label class="field"><span>距離（公里，可不填）</span><input id="entry-km" type="number" inputmode="decimal" min="0" step="0.1" value="${editing?.distance_km ?? ''}" placeholder="例如 5.2"></label>` : ''}
    <button class="btn primary" data-act="save-entry" data-task="${taskId}" data-date="${date}" data-id="${editing?.id ?? ''}">${editing ? '儲存修改' : '記下來'}</button>
    ${editing ? `<button class="btn danger" data-act="delete-entry" data-id="${editing.id}" data-task="${taskId}" data-date="${date}">刪除這筆</button>` : ''}
    <button class="btn ghost" data-act="close-sheet">關閉</button>`);
}

// After a record changes: today's numbers come back with the state; other days need the month again.
async function afterEntryChange(date, message) {
  hist.loaded = null;
  if (date !== state.today || currentTab() === 'history') {
    await loadHistory(hist.month || thisMonth());
    hist.loaded = hist.month;
  }
  closeSheet();
  render();
  toast(message);
}

async function saveEntry(el) {
  const { task, date, id } = el.dataset;
  const minutes = Number($('entry-min').value);
  if (!$('entry-start').value) return setMessage('sheet-message', '請填開始時間。');
  if (!Number.isInteger(minutes) || minutes < 1) return setMessage('sheet-message', '請填持續幾分鐘。');
  const body = { start: $('entry-start').value, minutes };
  const km = $('entry-km')?.value;
  if (km !== undefined) body.distanceKm = km === '' ? null : Number(km);
  try {
    if (id) state = await api(`/api/entries/${id}`, { method: 'PATCH', body });
    else state = await api('/api/entries', { method: 'POST', body: { ...body, taskId: Number(task), date } });
    await afterEntryChange(date, id ? '已更新' : '已記下來');
  } catch (e) {
    if (e.status === 401) return handleError(e);
    setMessage('sheet-message', e.message);
  }
}

async function deleteEntry(el) {
  if (!confirmTwice(el, '再按一次確認刪除')) return;
  try {
    state = await api(`/api/entries/${el.dataset.id}`, { method: 'DELETE' });
    await afterEntryChange(el.dataset.date, '已刪除');
  } catch (e) {
    if (e.status === 401) return handleError(e);
    setMessage('sheet-message', e.message);
  }
}

Object.assign(actions, {
  'entry-sheet': (el) => entrySheet(Number(el.dataset.task), el.dataset.date),
  'edit-entry': (el) => {
    const e = entriesFor(Number(el.dataset.task), el.dataset.date).find((x) => x.id === Number(el.dataset.id));
    if (e) entrySheet(Number(el.dataset.task), el.dataset.date, e);
  },
  'quick-min': (el) => ($('entry-min').value = el.dataset.v),
  'save-entry': (el) => saveEntry(el),
  'delete-entry': (el) => deleteEntry(el),
});
['entry-sheet', 'edit-entry', 'save-entry', 'delete-entry'].forEach((a) => EDIT_ACTIONS.add(a));

// ---------- notifications ----------
const notifyCard = createNotifyCard({ toast });
document.addEventListener('change', (e) => {
  const key = e.target.dataset?.pref;
  if (key) notifyCard.setPref(key, e.target.checked);
  // 非必要 items have no "every N days".
  if (e.target.id === 'task-optional') $('task-interval').hidden = e.target.checked;
  // Distance only makes sense when time is recorded.
  if (e.target.id === 'task-timed') $('task-distance-row').hidden = !e.target.checked;
});
// Tapping a notification opens the app on the Today screen.
registerServiceWorker(() => {
  if (currentTab() !== 'today') go('today');
});
clearBadge();

Object.assign(actions, {
  'push-enable': () => notifyCard.act('push-enable'),
  'push-disable': () => notifyCard.act('push-disable'),
  'push-test': () => notifyCard.act('push-test'),
  'open-day': (el) => openDay(el.dataset.date),
  'day-tick': (el) => dayTick(el),
  filter: (el) => {
    hist.filter = ['all', 'chore', 'habit'].includes(el.dataset.v) ? el.dataset.v : Number(el.dataset.v);
    renderHistory();
  },
  month: (el) => {
    const next = shiftMonth(hist.month, Number(el.dataset.by));
    if (next > thisMonth()) return;
    hist.month = next;
    showHistory();
  },
});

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
  if (document.visibilityState !== 'visible') return;
  clearBadge();
  if (isBusy()) return;
  const v = await fetchVersion();
  if (v && loadedVersion && v !== loadedVersion) return location.reload();
  // Pick up what the other person ticked meanwhile (and a new day after midnight).
  if (state && !$('app-view').hidden) {
    try {
      state = await api('/api/state');
      hist.loaded = null;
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
