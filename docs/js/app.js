import { isGas, request } from './api-adapter.js';
import { LedgerStore, storageFor } from './cache-store.js';
import { icon } from './category-meta.js';
import { renderHistory, openSearch } from './views/history-view.js';
import { renderAnalysis } from './views/analysis-view.js';
import { openEntry } from './views/entry-modal.js';
import { notify, panel, confirmAction, connection, menu } from './views/dialogs.js';
import { today, yearOf } from './utils/date.js';
import { csv } from './utils/format.js';

const $ = id => document.getElementById(id);
const root = $('content');
const inGas = isGas();
const demo = Boolean(globalThis.__HOUSEHOLD_DEMO__);
const scope = demo ? 'preview' : inGas ? 'gas' : new URL('.', location.href).pathname;
const storage = storageFor(scope, notify);
let config = inGas ? null : storage.read('config');
const connected = () => inGas || Boolean(config);
const [year, month] = today().split('-').map(Number);
const h = {
  year, month, mode: storage.read('mode') === 'calendar' ? 'calendar' : 'list',
  filter: {}, selection: new Set(), day: null
};
const analysis = {year, month, method: 'payment', category: null, annual: false};
const emptyCategories = {payment: [], income: []};
let tab = 'history';
let entryBack;
let store;
let errors;
let requested;
let visibleYears = new Set([year]);
let writes = 0;

function resetStore() {
  const settings = config;
  errors = new Map();
  requested = new Set();
  // A late response from the previous connection must not populate the new cache.
  const current = new LedgerStore({
    read: storage.read,
    write: (key, value) => { if (store === current) storage.write(key, value); }
  }, (action,payload) => request(action, payload, settings), () => {
    if (store === current) render();
  });
  store = current;
}

function currentYear() {
  return tab === 'history' ? h.year : analysis.year;
}

function historyYears() {
  if (h.mode === 'calendar') return [...visibleYears];
  const {from, to} = h.filter;
  if (!from && !to) return [h.year];
  const first = Number((from || to).slice(0,4));
  const last = Number((to || from).slice(0,4));
  return [...new Set([first, ...(store.meta?.availableYears || []).filter(y => y > first && y < last), last])];
}

function activeYears() {
  return tab === 'analysis' ? [analysis.year] : historyYears();
}

function status() {
  let message = '';
  if (!connected()) message = '家計簿に接続してください';
  else if (!navigator.onLine) message = 'オフラインです。保存済みの明細を表示しています。';
  else if (activeYears().some(y => errors.has(y))) message = '同期に失敗しました';
  else if (tab === 'analysis' && store.base(analysis.year) === null) message = '読み込み中…';
  const setup = !connected() || activeYears().some(y => errors.get(y)?.code === 'UNAUTHORIZED');
  $('status').hidden = !message;
  $('status').innerHTML = message && message !== '読み込み中…' ?
    message + `<button>${setup ? '接続設定' : '再同期'}</button>` : message;
  $('status').onclick = setup ? settings : resync;
}

function load(target, full = false, force = false) {
  if (!connected() || (!force && requested.has(target))) return;
  requested.add(target);
  const current = store;
  return store.refresh(target, full).then(() => {
    if (store !== current) return;
    errors.delete(target);
    if (full && store.meta.templateError) notify('テンプレートの列・金額・日付を確認して再読込してください。');
    status();
  }, err => {
    if (store !== current) return;
    errors.set(target, err);
    notify(err.message);
    render();
  });
}

async function resync() {
  if (!connected()) return settings();
  const target = currentYear();
  requested.clear();
  await load(target, true, true);
  if (!errors.has(target) && !store.meta?.templateError) notify('同期しました');
}

function needsIdle() {
  if (!writes) return false;
  notify('保存が完了してから操作してください。');
  return true;
}

function settings() {
  if (inGas) {
    panel('接続設定', `<p>${demo ? 'ローカルデモを使用中です。データはサーバー終了時に消えます。' :
      'Googleアカウントで接続しています。接続先はApps Scriptプロジェクトで設定します。'}</p>
      <div class="actions"><button class="primary">閉じる</button></div>`, () => {}, {symbol:'link'});
    return;
  }
  if (needsIdle()) return;
  connection(config, async next => {
    const target = currentYear();
    const data = await request('getBootstrap', {year: target}, next);
    if (!data.records || !data.categories || !data.templates) throw new Error('データ形式を確認してください。');
    storage.clear('data/');
    config = next;
    storage.write('config', config);
    h.filter = {};
    h.day = analysis.category = null;
    resetStore();
    requested.add(target);
    store.bootstrap(target, data);
    notify(data.templateError ? 'テンプレートの内容を確認してください。' : '接続しました');
  }, () => {
    storage.clear();
    config = null;
    h.filter = {};
    h.day = analysis.category = null;
    resetStore();
    render(true);
    notify('この端末の接続情報とキャッシュを削除しました');
  });
}

function clearCache() {
  if (needsIdle()) return;
  panel('キャッシュクリア', '<p>端末に保存した明細とマスターを消去します。シートと接続設定は残ります。</p>' +
    '<div class="actions"><button type="button" data-close>キャンセル</button><button class="primary">クリア</button></div>',
  () => {
    storage.clear('data/');
    resetStore();
    load(currentYear(), true);
    render(true);
  });
}

function exportCsv() {
  if (needsIdle()) return;
  const target = currentYear();
  const records = store.records(target);
  if (!records.length || store.base(target) === null) return notify('書き出す明細がありません。');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv(records)], {type:'text/csv;charset=utf-8'}));
  link.download = '家計簿-' + target + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function showMenu() {
  menu([
    ['refresh', '手動再同期', resync],
    ['link', '接続設定', settings],
    ['trash', 'キャッシュクリア', clearCache],
    ['export', 'CSVエクスポート（' + currentYear() + '年）', exportCsv],
    ['memo', 'テンプレート再読込', async () => {
      if (!store.meta) return resync();
      try {
        await store.templates();
        notify('テンプレートを再読込しました');
      } catch (e) { notify(e.message); }
    }]
  ]);
}

function changeHistory(patch, reset = false) {
  Object.assign(h, patch);
  if (patch.mode) storage.write('mode', patch.mode);
  if (reset) {
    h.day = null;
    h.selection.clear();
    visibleYears = new Set([h.year]);
  }
  render(reset);
}

function changeAnalysis(patch) {
  if (patch.year && (patch.year < 1000 || patch.year > 9999)) return;
  Object.assign(analysis, patch);
  render(true);
}

function renderHeader() {
  const isHistory = tab === 'history';
  const count = isHistory && h.selection.size;
  const title = count ? count + '件選択中' : isHistory ? '履歴' : '分析';
  const first = count ? 'close' : 'menu';
  const action = count ? 'trash' : 'search';
  const label = count ? '選択した明細を削除' : '履歴を検索';
  $('header').innerHTML = `<div class="topbar">
    <button class="icon-btn" aria-label="${count ? '選択解除' : 'メニュー'}">${icon(first)}</button>
    <h1>${title}</h1>
    ${isHistory ? `<button class="icon-btn" aria-label="${label}">${icon(action)}</button>` :
      `<button aria-label="月別・年別の切替">${analysis.annual ? '年別' : '月別'}</button>`}
    </div>
    ${isHistory && !count ? `<div class="tabs">
      <button data-mode="list" class="${h.mode === 'list' ? 'active' : ''}">一覧</button>
      <button data-mode="calendar" class="${h.mode === 'calendar' ? 'active' : ''}">カレンダー</button>
    </div>` : ''}`;
  $('header').querySelector('.topbar button').onclick = count ? clearSelection : showMenu;
  $('header').querySelector('.topbar button:last-child').onclick = count ? deleteSelection :
    isHistory ? () => openSearch(historyParams()) :
    () => changeAnalysis({annual: !analysis.annual, category: null});
  for (const button of $('header').querySelectorAll('[data-mode]')) {
    button.onclick = () => changeHistory({mode:button.dataset.mode}, true);
  }
  $('fab').hidden = Boolean(count || (isHistory && h.day));
  for (const button of $('nav').children) {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  }
}

function historyParams() {
  return {
    state:h, records:historyYears().flatMap(y => store.records(y)), categories: store.meta?.categories || emptyCategories,
    panel, onChange:changeHistory, onSelect:select, onAdd:date => entry(date), onEdit:r => entry(undefined, r),
    emptyText: !connected() ? '接続すると明細が表示されます' :
      errors.has(h.year) && !store.base(h.year) ? '明細を取得できませんでした' :
      store.base(h.year) === null ? '読み込み中…' : 'この年の明細はありません',
    onPeriod(period, years) {
      const changed = [...years].some(y => !visibleYears.has(y));
      Object.assign(h, period);
      visibleYears = years;
      if (changed) {
        for (const y of years) load(y);
        // Show cached adjacent-year amounts without waiting for the network.
        queueMicrotask(() => { if (tab === 'history' && h.mode === 'calendar') render(); });
      }
      status();
    }
  };
}

function render(reset = false) {
  if (reset) root.scrollTop = 0;
  watchBack();
  renderHeader();
  status();
  for (const y of activeYears()) load(y);
  root.className = tab === 'history' ? 'history' : 'analysis-tab';
  if (tab === 'history') renderHistory(root, historyParams(), reset);
  else {
    root.onclick = null;
    renderAnalysis(root, {...analysis, records:store.records(analysis.year), categories: store.meta?.categories,
      onChange:changeAnalysis, onEdit: r => entry(undefined, r)});
  }
}

function clearSelection() {
  h.selection.clear();
  render();
}

function select(record) {
  if (record.pending) return notify('この明細を保存中です。');
  if (!h.selection.delete(record.id)) h.selection.add(record.id);
  render();
}

async function deleteSelection() {
  const rows = historyParams().records.filter(r => h.selection.has(r.id));
  if (!rows.length) return clearSelection();
  if (await confirmAction(rows.length + '件の明細を削除しますか？')) {
    if (remove(rows)) clearSelection();
  }
}

function write(action, payload, removed, added, template) {
  if (!navigator.onLine) {
    notify('オフラインです。接続後にもう一度お試しください。');
    return false;
  }
  for (const target of new Set(added.map(yearOf))) load(target, false, errors.has(target));
  writes++;
  store.mutate(action, payload, removed, added).then(async () => {
    if (template) {
      try { await store.templates(template); }
      catch (e) { return notify('明細は保存済みです。テンプレート追加に失敗しました。' + e.message); }
    }
    notify(action === 'deleteRecords' ? '削除しました' : '保存しました');
  }, e => {
    notify('端末の表示を元に戻しました。' + e.message + ' 再入力前に再同期してください。');
    for (const r of [...removed, ...added]) errors.set(yearOf(r), e);
    status();
  }).finally(() => { writes--; });
  return true;
}

function remove(rows) {
  const items = rows.map(r => ({id:r.id, year:yearOf(r), expectedUpdatedAt:r.updated_at}));
  return write('deleteRecords', {items}, rows, []);
}

function entry(date, record) {
  if (!connected()) return settings();
  if (!store.meta) return notify('先にメニューから再同期してください。');
  if (record?.pending) return notify('この明細を保存中です。');
  entryBack = openEntry({
    date, record, categories:store.meta.categories, templates:store.meta.templates,
    records:[...store.years.keys()].flatMap(y => store.records(y)),
    onSubmit(input, template, source) {
      if (Array.isArray(input)) return write('createRecordsBatch', {records:input}, [], input);
      if (source) {
        const payload = {...input, oldYear:yearOf(source), expectedUpdatedAt:source.updated_at};
        return write('updateRecord', payload, [source], [input], template);
      }
      return write('createRecord', input, [], [input], template);
    },
    onDelete: r => remove([r]), onReload:() => store.templates(), notify, confirm:confirmAction,
    onClose() { entryBack = null; watchBack(); }
  });
  watchBack();
}

function back() {
  if ($('modal').open) $('modal').dispatchEvent(new Event('cancel'));
  else if (entryBack) entryBack();
  else if (h.selection.size) clearSelection();
  else if (tab === 'history' && h.day) changeHistory({day:null});
  else if (tab === 'analysis' && analysis.category) changeAnalysis({category:null});
}

// Android の戻るジェスチャーを、入力・選択・内訳の各画面の戻る操作に合わせる。
let watcher;
function watchBack() {
  if (!('CloseWatcher' in window)) return;
  const needed = entryBack || h.selection.size || h.day || (tab === 'analysis' && analysis.category);
  if (needed && !watcher) {
    watcher = new CloseWatcher();
    watcher.onclose = () => {
      watcher = null;
      back();
      watchBack();
    };
  } else if (!needed && watcher) {
    watcher.destroy();
    watcher = null;
  }
}

$('fab').innerHTML = icon('edit',24);
$('fab').onclick = () => entry();
$('nav').innerHTML = `<button data-tab="history">${icon('history',21)}履歴</button>
  <button data-tab="analysis">${icon('analysis',21)}分析</button>`;
$('nav').onclick = event => {
  const button = event.target.closest('button');
  if (!button || button.dataset.tab === tab) return;
  tab = button.dataset.tab;
  h.selection.clear();
  h.day = null;
  if (tab === 'analysis') Object.assign(analysis, {year:h.year, month:h.month, category:null});
  render(true);
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('modal').open) {
    event.preventDefault();
    back();
  }
});
window.addEventListener('online', resync);
window.addEventListener('offline', status);
window.addEventListener('storage', e => {
  if (!inGas && e.key === 'ledger:v1:' + scope + ':config') location.reload();
});
resetStore();
load(year, true);
render(true);
if (!connected()) settings();
if (!inGas && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => notify('オフライン起動を準備できませんでした。'));
}
