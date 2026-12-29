import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request, validEndpoint } from '../docs/js/api-adapter.js';
import { LedgerStore } from '../docs/js/cache-store.js';
import { matchRecords, groupDays } from '../docs/js/views/history-view.js';
import { today, shiftMonth, weekday } from '../docs/js/utils/date.js';
import { escapeHtml, csv } from '../docs/js/utils/format.js';

function fixture(send) {
  const saved = new Map();
  const storage = {
    read: key => saved.get(key),
    write: (key, value) => saved.set(key, structuredClone(value))
  };
  const store = new LedgerStore(storage, send, () => {});
  store.bootstrap(2028, {records: [], categories:{}, templates:[], availableYears:[2028]});
  return {store, storage};
}

const row = {date: '2028-02-29', method: 'payment', category: 'テスト', subcategory:'A', expense: 1900, income:0, memo:'ＡＢＣ'};

test('日付はブラウザのローカル日付を使い、年境界と閏日を扱う', () => {
  assert.equal(today(new Date(2040, 1, 29, 0, 30)), '2040-02-29');
  assert.equal(weekday('2028-02-29'), 2);
  assert.deepEqual(shiftMonth(2040, 12, 1), {year:2041, month:1});
});

test('メモの全半角・大小文字、金額、日付、カテゴリと日別集計', () => {
  const records = [row, {...row, income:3300, expense:0, method:'income'}, {...row, date:'2029-01-01'}];
  const filtered = matchRecords(records, {from:row.date, to:row.date, keyword:'abc', method:'payment',
    category:'テスト', min:1900, max:1900});
  assert.deepEqual(filtered, [row]);
  const result = groupDays(records);
  assert.equal(result.size, 2);
  assert.equal(result.get(row.date).income, 3300);
  assert.equal(result.get(row.date).expense, 1900);
});

test('メモとCSVのエスケープ、数式扱いの抑止', () => {
  assert.equal(escapeHtml('<b>&"'), '&lt;b&gt;&amp;&quot;');
  const data = csv([{...row, memo:'=1+"2",\n値'}]);
  assert.ok(data.startsWith('\uFEFF'));
  assert.ok(data.includes(`"'=1+""2"",\n値"`));
  assert.equal(data.includes('updated_at'), false);
});

test('同時の楽観更新は失敗した差分のみ戻し、確定した ID で再開する', async () => {
  const {store, storage} = fixture(async (action, item) => {
    if (item.expense === 1) throw new Error('通信エラー');
    return {record:{...item, id: 'saved'}};
  });
  const bad = {...row, expense:1};
  const a = store.mutate('createRecord', bad, [], [bad]);
  const b = store.mutate('createRecord', row, [], [row]);
  assert.equal(store.records(2028).length, 2);
  assert.equal(storage.read('data/2028').records.length, 2);
  assert.equal(new LedgerStore(storage).base(2028), null);
  await assert.rejects(a, /通信エラー/);
  await b;
  assert.deepEqual(new LedgerStore(storage).records(2028), [{...row,id:'saved'}]);
});

test('同期中の一括登録は読み込みの応答で消えない', async () => {
  const {store} = fixture(async (action, payload) => {
    if (action === 'getYearData') return {records:[{...row, id:'old'}]};
    return {records:payload.records.map(r => ({...r, id:randomUUID()}))};
  });
  const refresh = store.refresh(2028);
  const records = [row, row];
  const batch = store.mutate('createRecordsBatch', {records}, [], records);
  await refresh;
  assert.equal(store.records(2028).length, 3);
  await batch;
  assert.equal(store.records(2028).length, 3);
  assert.equal(store.records(2028).some(r => r.pending), false);
});

test('年越し編集と削除のロールバックは両年のキャッシュを復元する', async () => {
  const {store, storage} = fixture(async () => { throw new Error('失敗'); });
  const src = {...row, id:randomUUID()};
  const dst = {...src, date:'2041-01-03'};
  store.bootstrap(2028, {records:[src], availableYears:[2028, 2041]});
  store.bootstrap(2041, {records:[], availableYears:[2028, 2041]});
  const edit = store.mutate('updateRecord', dst, [src], [dst]);
  assert.equal(store.records(2028).length, 0);
  assert.equal(store.records(2041).length, 1);
  await assert.rejects(edit);
  assert.deepEqual(store.records(2041), []);
  assert.deepEqual(storage.read('data/2028').records, [src]);
  const del = store.mutate('deleteRecords', {}, [src], []);
  assert.deepEqual(store.records(2028), []);
  await assert.rejects(del);
  assert.deepEqual(store.records(2028), [src]);
});

test('静的モードは検証済みURLに text/plain POST、認証エラーは日本語で返す', async t => {
  const url = new URL('/macros/s/' + randomUUID() + '/exec', 'https://script.google.com').href;
  const token = randomUUID();
  assert.equal(validEndpoint(url + '?redirect'), false);
  assert.equal(validEndpoint(url.replace('google.com','google.com.example')), false);
  const fetch = t.mock.method(globalThis, 'fetch', async (endpoint, init) => {
    assert.equal(url, endpoint);
    assert.equal(init.method,'POST');
    assert.equal(init.headers['Content-Type'],'text/plain;charset=utf-8');
    assert.deepEqual(JSON.parse(init.body), {action:'getYearData', token, payload:{year:2041}});
    return Response.json({ok:false, error:'UNAUTHORIZED'});
  });
  await assert.rejects(request('getYearData', {year:2041}, {url,token}), /認証/);
  await assert.rejects(request('getYearData', {}, {url:'http://localhost/',token}), /接続設定/);
  assert.equal(fetch.mock.callCount(),1);
});

test('GASモードはURLなしで google.script.run に切り替わる', async () => {
  globalThis.google = {script:{run:{
    withSuccessHandler(fn) {this.success = fn; return this;},
    withFailureHandler(fn) {this.failure = fn; return this;},
    runAction(action, payload) {this.success({ok:true, data:{action, payload}});}
  }}};
  try {
    assert.deepEqual(await request('getTemplates'), {action:'getTemplates',payload:{}});
  } finally {
    delete globalThis.google;
  }
});
