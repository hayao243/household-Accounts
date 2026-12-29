import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateYen, appendKey } from '../docs/js/utils/calc.js';
import { batchRecords, copyFields, expandTemplates, recentCategories } from '../docs/js/views/entry-modal.js';

test('支出と収入を別の日にコピーしても元の行と管理情報を引き継がない', () => {
  for (const method of ['payment', 'income']) {
    const fields = {method, category:'テスト', subcategory:method === 'income' ? '-' : '内訳',
      memo:'メモ', income:method === 'income' ? 200 : 0, expense:method === 'payment' ? 100 : 0};
    const source = Object.freeze({...fields, date:'2026-12-31', id:'old', updated_at:'old', deleted:false});
    assert.deepEqual(copyFields(source, '2027-01-01'), {...fields, date:'2027-01-01'});
  }
});

test('電卓は掛け算・割り算を優先し、同順位なら左から計算する', () => {
  assert.equal(calculateYen('1200＋35×3−210÷2'), 1200);
  assert.equal(calculateYen('240/3/2*4+2-1'), 161);
  assert.equal(calculateYen('2−7＋9'), 4);
  assert.equal(calculateYen('00100'), 100);
});

test('小数の計算は金額確定時にだけ1円単位で四捨五入する', () => {
  assert.equal(calculateYen('0.29×50'), 15);
  assert.equal(calculateYen('1÷3×150'), 50);
  assert.equal(calculateYen('749×1.1'), 824);
  assert.equal(calculateYen('100÷3'), 33);
  assert.equal(calculateYen('.5'), 1);
  assert.equal(calculateYen('999999999999999'), 999999999999999);
});

test('空欄・不正な式・ゼロ除算・範囲外は受け付けない', () => {
  for (const expr of ['', '0', '0.49', '3-4', '9÷0', '1÷0.00', '1+', '1.2.3', '1e2',
    '2^4', '1+2*', '2++2', '0x10', '1+Date.now()', '1;throw 1', '1000000000000000',
    '1'.repeat(129)]) assert.throws(() => calculateYen(expr), Error, expr);
});

test('キー入力で連続演算子を差し替え、二重小数点と余計な先頭ゼロを防ぐ', () => {
  assert.equal(['＋', '00', '2', '00', '×', '÷', '.', '5', '.', '＋', '3'].reduce(appendKey, ''), '200÷0.5＋3');
  assert.equal(appendKey('0.0', '00'), '0.000');
  assert.equal(appendKey('1'.repeat(127), '00').length, 127);
});

const base = {
  groupName: 'グループA', enabled: true, method: 'payment', category: '分類1',
  subcategory: '項目1', memo: '', income: 0, expense: 230, defaultDay: 1,
};
const income = {
  ...base, method: 'income', subcategory: '*', income: 500, expense: 0, defaultDay: null,
};
const current = '2040-02-16';

test('テンプレートは有効行だけをシートの順序でまとめ、当月末を超える日は末日にする', () => {
  const templates = [
    base, { ...base, enabled: false }, { ...income, groupName: 'グループB', defaultDay: 31 },
    { ...income, enabled: '' }, { ...base, enabled: 'FALSE' },
  ];
  const groups = expandTemplates(templates, undefined, current);
  assert.deepEqual(groups.map(g => g.name), ['グループA', 'グループB']);
  const batch = batchRecords(groups[0]);
  assert.deepEqual(batch.map(r => r.date), ['2040-02-01', '2040-02-16']);
  assert.equal(batch[1].subcategory, '-');
  assert.equal(batch[0].expense, 230);
  assert.equal(batch[1].income, 500);
  assert.equal(batchRecords(groups[1])[0].date, '2040-02-29');
  assert.equal(expandTemplates([templates[2]], null, '2041-02-10')[0].date, '2041-02-28');
});

test('選択日を優先し、今回だけの日付・除外・金額変更で元のテンプレートを変更しない', () => {
  const [group] = expandTemplates([base, income], '2039-11-23', current);
  assert.deepEqual(batchRecords(group).map(r => r.date), ['2039-11-23', '2039-11-23']);
  group.rows[1].checked = false;
  group.rows[0].amount = '410';
  group.date = '2043-03-01';
  assert.deepEqual(batchRecords(group), [{
    date: group.date, method: base.method, category: base.category, subcategory: base.subcategory,
    memo: '', income: 0, expense: 410,
  }]);
  assert.equal(base.expense, 230);
  assert.equal(income.enabled, true);
});

test('一括登録で未選択、整数でない金額、内訳なしの支出を検出する', () => {
  const [group] = expandTemplates([base], null, current);
  for (const amount of [0, 1.2, -20, 'abc', '', 1e15]) {
    group.rows[0].amount = amount;
    assert.throws(() => batchRecords(group), /金額/);
  }
  group.rows[0].checked = false;
  assert.throws(() => batchRecords(group), /選択/);
  const [bad] = expandTemplates([{ ...base, subcategory: '' }], null, current);
  assert.throws(() => batchRecords(bad), /内訳/);
});

test('最近使った内訳は更新日時と日付順で最大8件、重複・廃止項目・削除済みを除く', () => {
  const subcategories = Array.from({ length: 10 }, (_, i) => String(i));
  const master = [{ name: base.category, subcategories }];
  const records = subcategories.map((subcategory, i) => ({
    ...base, date: `2032-01-${String(i + 1).padStart(2, '0')}`, subcategory, updated_at: '2039-05-15',
  }));
  records.push(
    { ...records[0], updated_at: current }, { ...records[0], updated_at: current },
    { ...records[1], updated_at: current, deleted: true }, { ...records[2], subcategory: '廃止', updated_at: current },
  );
  const recent = recentCategories(records, 'payment', master);
  assert.deepEqual(recent.map(row => row.subcategory), ['0','9','8','7','6','5','4','3']);
});
