import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sandbox } from './support/sheets.mjs';

const payment = {
  method: 'payment', category: 'テスト用支出', subcategory: 'テスト用内訳',
  income: 0, expense: 100, date: '2026-12-31', memo: ''
};
const income = { method: 'income', category: 'テスト用収入', income: 300, expense: 0, date: '2040-02-29' };
const header = ['日付', '方法', 'カテゴリ', '内訳', 'メモ', '収入', '支出'];

test('GAS の本人確認と POST トークンは独立し、どちらも未設定なら拒否する', () => {
  const { context, user, properties, post, reads } = sandbox();
  const action = 'getYearData', payload = { year: 2026 };
  const denied = { ok: false, error: 'UNAUTHORIZED' };
  assert.equal(context.doGet(), 'denied');
  assert.deepEqual(post({ action, payload }), denied);
  assert.deepEqual(post({ action, payload, token: null }), denied);
  context.migrateMissingIds();
  assert.equal(context.doGet(), 'index');
  user.bound = false;
  const token = randomUUID();
  properties.set('API_TOKEN', token);
  for (const active of ['', randomUUID()]) {
    user.active = active;
    assert.equal(context.doGet(), 'denied');
    assert.throws(() => context.migrateMissingIds(), /UNAUTHORIZED/);
    assert.equal(context.runAction(action, payload).error, 'UNAUTHORIZED');
    assert.deepEqual(post({ action, payload, token: randomUUID() }), denied);
  }
  assert.equal(reads.length, 0);
  assert.deepEqual(post({ action, payload, token }), { ok: true, data: { year: 2026, records: [] } });
  assert.equal(post({ action: 'constructor', token }).error, 'UNKNOWN_ACTION');
  user.locked = true;
  assert.equal(post({ action, payload, token }).error, 'BUSY');
  assert.equal(user.locked, true);
});

test('移行は A～G と既存の ID を維持し、追加した行は通常読込時に採番する', () => {
  const { context, call, addSheet, properties, bookId, user, reads } = sandbox();
  const oldId = randomUUID();
  const year = addSheet('2026', [
    [...header],
    ['2026/1/2', 'payment', 'A', 'a', '', 0, 10],
    [],
    [new Date('2026-01-02T15:00:00Z'), 'income', 'B', '*', '', 50, 0, oldId],
    ['2026/1/4', 'payment', 'C', 'c', '', 0, 20, randomUUID(), '', true]
  ]);
  const oldData = structuredClone(year.rows.map(row => row.slice(0, 7)));
  const other = addSheet('2025', [[...header], ['2025/12/1', 'income', 'B', '-', '', 200, 0]]);
  addSheet('カテゴリ', [
    ['支出カテゴリ', '内訳', '', '収入カテゴリ', '内訳'],
    ['A', 'a', '', 'B', '*'], ['A', 'a'], ['A', 'b'], ['__proto__', 'x']
  ]);
  assert.equal(context.migrateMissingIds().migratedCount, 2);
  assert.equal(context.migrateMissingIds().migratedCount, 0);
  assert.equal(properties.get('BOUND_SHEET_ID'), bookId);
  assert.deepEqual(year.rows.map(row => row.slice(0, 7)), oldData);
  assert.deepEqual(year.rows[0].slice(7), ['id', 'updated_at', 'deleted']);
  assert.equal(year.rows[3][7], oldId);
  assert.match(year.rows[1][7], /^[a-f0-9-]{14}4[a-f0-9-]{21}$/);
  assert.match(other.rows[1][8], /Z$/);
  reads.length = 0;
  user.bound = false;
  year.insertRowsAfter(5, 1);
  year.rows.push(['2026/2/1', 'payment', 'A', 'b', '', 0, 15]);
  const result = call('getBootstrap', { year: 2026 });
  assert.equal(reads.includes('2025'), false);
  assert.deepEqual(result.availableYears, [2025, 2026]);
  assert.deepEqual(result.records.map(r => r.date), ['2026-01-02', '2026-01-03', '2026-02-01']);
  assert.equal(result.records[1].subcategory, '-');
  assert.equal(result.records[2].id, year.rows[5][7]);
  assert.ok(year.rows[5][7]);
  assert.deepEqual(result.categories, {
    payment: [{ name: 'A', subcategories: ['a', 'b'] }, { name: '__proto__', subcategories: ['x'] }],
    income: [{ name: 'B', subcategories: [] }]
  });
  assert.deepEqual(result.templates, []);
});

test('年をまたぐ一括登録は全件検証後に各年1回書き込み、返却順は入力順', () => {
  const { context, call, user, properties, bookId, sheets, writes } = sandbox();
  user.bound = false;
  properties.set('SPREADSHEET_ID', bookId);
  context.migrateMissingIds();
  assert.deepEqual(call('getYearData', { year: 2040 }).records, []);
  for (const invalid of [{ date: '2041-02-29' }, { expense: 1.2 }, { income: 10 }, { category: ' ' }]) {
    const records = [income, { ...payment, ...invalid }];
    assert.equal(context.runAction('createRecordsBatch', { records }).error, 'INVALID_RECORD');
  }
  assert.equal(sheets.size, 0);
  const records = [payment, income, { ...payment, memo: '=1+2' }];
  const result = call('createRecordsBatch', { records });
  assert.deepEqual(result.records.map(row => row.date), records.map(row => row.date));
  assert.deepEqual(writes.filter(([, row]) => row > 1), [['2026', 2, 1, 2, 10], ['2040', 2, 1, 1, 10]]);
  assert.equal(sheets.get('2040').rows[0].length, 10);
  assert.deepEqual(call('getYearData', { year: 2040 }).records[0], result.records[1]);
  assert.equal(call('getYearData', { year: 2026 }).records[1].memo, '=1+2');
});

test('年跨ぎ編集・元の年への再移動・古い版の競合・一括論理削除', () => {
  const { context, call, sheets } = sandbox();
  context.migrateMissingIds();
  const { record: first } = call('createRecord', payment);
  const { record: second } = call('createRecord', income);
  const edit = { ...first, date: '2040-01-01', oldYear: 2026, expectedUpdatedAt: first.updated_at };
  assert.equal(context.runAction('updateRecord', { ...edit, expectedUpdatedAt: 'old' }).error, 'CONFLICT');
  const moved = call('updateRecord', edit).record;
  assert.equal(moved.id, first.id);
  assert.equal(context.runAction('updateRecord', edit).error, 'NOT_FOUND');
  assert.equal(sheets.get('2026').rows[1][9], true);
  assert.equal(call('getYearData', { year: 2040 }).records.length, 2);
  call('updateRecord', { ...first, oldYear: 2040 });
  call('updateRecord', { ...first, oldYear: 2026, expense: 150 });
  assert.equal(sheets.get('2026').rows[1][6], 100);
  assert.equal(sheets.get('2026').rows[2][6], 150);
  const items = [{ id: first.id, year: 2026 }, { id: second.id, year: 2040 }];
  assert.equal(context.runAction('deleteRecords', {
    items: [items[0], { id: first.id, year: 2040 }]
  }).error, 'NOT_FOUND');
  assert.equal(call('getYearData', { year: 2026 }).records.length, 1);
  assert.deepEqual(call('deleteRecords', { items }).deletedIds, [first.id, second.id]);
  for (const year of [2026, 2040]) {
    assert.deepEqual(call('getYearData', { year }).records, []);
    assert.equal(sheets.get(String(year)).rows.length, 3);
  }
});

test('テンプレートは手編集の順序、空欄の有効化、停止、日付と文字列を維持', () => {
  const { context, call, sheets } = sandbox();
  context.migrateMissingIds();
  const row = { ...payment, memo: '=1+1', groupName: '001', defaultDay: 31 };
  assert.equal(context.runAction('appendTemplateRow', { ...row, defaultDay: 32 }).error, 'INVALID_TEMPLATE');
  const first = call('appendTemplateRow', row).templates[0];
  const sheet = sheets.get('テンプレート');
  sheet.insertRowsAfter(2, 2);
  sheet.rows.push(['B', '', 'income', 'C', '*', '', 12, '', ''], ['C', false, '', '', '', '', '', '', '']);
  const { templates } = call('getTemplates');
  assert.deepEqual(templates[0], first);
  assert.deepEqual(templates.map(t => t.enabled), [true, true, false]);
  assert.equal(templates[1].defaultDay, null);
  assert.equal(templates[1].subcategory, '-');
  assert.equal(templates[1].expense, 0);
});

test('年跨ぎ追記・移動・削除の後半が失敗しても、確定した明細は重複・消失しない', () => {
  const { context, call, user } = sandbox();
  context.migrateMissingIds();
  const { record: a } = call('createRecord', payment);
  const { record: b } = call('createRecord', income);
  const check = () => {
    assert.deepEqual(call('getYearData', { year: 2026 }).records, [a]);
    assert.deepEqual(call('getYearData', { year: 2040 }).records, [b]);
  };
  user.failWrite = name => name === '2040';
  assert.equal(context.runAction('createRecordsBatch', { records: [payment, income] }).error, 'SERVER_ERROR');
  check();
  const items = [{ id: a.id, year: 2026 }, { id: b.id, year: 2040 }];
  assert.equal(context.runAction('deleteRecords', { items }).error, 'SERVER_ERROR');
  check();
  user.failWrite = name => name === '2026';
  assert.equal(context.runAction('updateRecord', {
    ...a, oldYear: 2026, date: income.date
  }).error, 'SERVER_ERROR');
  check();
});

test('テンプレートの手編集途中の不整合は通知し、履歴の読込は続行する', () => {
  const { context, call, addSheet } = sandbox();
  addSheet('カテゴリ', [['支出カテゴリ', '内訳', '', '収入カテゴリ', '内訳']]);
  addSheet('テンプレート', [
    ['グループ名', '有効', '方法', 'カテゴリ', 'カテゴリの内訳', 'メモ', '収入', '支出', 'デフォルト日'],
    ['A', true, 'payment', 'A', 'a', '', 0, 1, 32]
  ]);
  context.migrateMissingIds();
  const { record } = call('createRecord', payment);
  const result = call('getBootstrap', { year: 2026 });
  assert.equal(result.templateError, 'INVALID_TEMPLATE');
  assert.deepEqual(result.templates, []);
  assert.deepEqual(result.records, [record]);
  assert.equal(context.runAction('getTemplates').error, 'INVALID_TEMPLATE');
});
