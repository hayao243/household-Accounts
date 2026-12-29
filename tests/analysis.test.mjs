import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentPeriod, aggregateAnalysis } from '../docs/js/views/analysis-view.js';
import { svgDonut } from '../docs/js/utils/svg-donut.js';

const month = { year: 2040, month: 2, annual: false, method: 'payment' };
const records = [
  { date: '2040-02-02', method: 'payment', category: 'A', subcategory: 'a1', expense: 50 },
  { date: '2040-02-29', method: 'payment', category: 'A', subcategory: 'a2', expense: 250 },
  { date: '2040-02-03', method: 'payment', category: 'A', subcategory: 'a1', expense: 150 },
  { date: '2040-02-01', method: 'payment', category: 'B', subcategory: 'a1', expense: 100 },
  { date: '2040-02-01', method: 'income', category: 'A', subcategory: '-', income: 450 },
  { date: '2040-02-02', method: 'income', category: 'C', subcategory: '-', income: 1, deleted: true },
  { date: '2040-12-31', method: 'income', category: 'D', subcategory: '-', income: 2200 },
  { date: '2041-01-01', method: 'payment', category: 'A', subcategory: 'a2', expense: 1000 },
];

test('分析の期間移動は年をまたぎ、年別では対象月を維持する', () => {
  assert.deepEqual(adjacentPeriod({ ...month, month: 12 }, 1), { year: 2041, month: 1 });
  assert.deepEqual(adjacentPeriod({ ...month, month: 1 }, -1), { year: 2039, month: 12 });
  assert.deepEqual(adjacentPeriod({ ...month, annual: true }, -1), { year: 2039, month: 2 });
});

test('月別集計はうるう日を含め、マスタにない過去のカテゴリも残す', () => {
  const categories = { payment: [{ name: 'B', subcategories: [] }] };
  const result = aggregateAnalysis(records, { ...month, categories });
  assert.equal(result.total, 550);
  assert.equal(result.income, 450);
  assert.equal(result.balance, -100);
  assert.deepEqual(result.parts.map(p => [p.name, p.amount]), [['B', 100], ['A', 450]]);
});

test('年別の収入集計は翌年・論理削除行を除外し、収支には支出を反映する', () => {
  const result = aggregateAnalysis(records, { ...month, annual: true, method: 'income' });
  assert.equal(result.total, 2650);
  assert.equal(result.expense, 550);
  assert.equal(result.balance, 2100);
  assert.deepEqual(result.parts.map(p => p.name), ['D', 'A']);
});

test('内訳の集計は同名の別カテゴリ・別方法を混ぜず、明細は新しい順に返す', () => {
  const result = aggregateAnalysis(records, { ...month, category: 'A' });
  assert.equal(result.total, 450);
  assert.deepEqual(result.parts.map(p => [p.name, p.amount]), [['a2', 250], ['a1', 200]]);
  assert.deepEqual(result.details, [records[1], records[2], records[0]]);
  const income = aggregateAnalysis(records, { ...month, method: 'income', category: 'A' });
  assert.deepEqual(income.details, [records[4]]);
  assert.equal(income.parts[0].name, 'A');
});

test('空データと単一カテゴリは円を描画し、0除算や欠けた円弧を避ける', () => {
  const empty = svgDonut([], '支出', 0);
  assert.match(empty, /<circle/);
  assert.doesNotMatch(empty, /NaN|Infinity|data-part/);
  const single = svgDonut([{ name: 'A', color: '#123456', amount: 1200 }], '収入', 1200);
  assert.match(single, /<circle/);
  assert.match(single, /¥ 1,200/);
  assert.match(single, /data-part="0"/);
});

test('過去の負の金額を合計に反映してもチャートの区画と一覧の位置がずれない', () => {
  const categories = { payment: [{ name: 'B' }, { name: 'A' }] };
  const result = aggregateAnalysis([
    { ...records[3], expense: -50 }, records[0],
  ], { ...month, categories });
  assert.equal(result.total, 0);
  assert.equal(result.chartTotal, 50);
  const chart = svgDonut(result.parts, '支出', result.total, result.chartTotal);
  assert.match(chart, /data-part="1"/);
  assert.doesNotMatch(chart, /NaN|Infinity|data-part="0"/);
});

test('SVG内のラベルは安全にエスケープし、大きい区画だけに省略表示する', () => {
  const chart = svgDonut([
    { name: '<script>test</script>', color: '#123456', amount: 95 },
    { name: 'B', color: '#654321', amount: 5 },
  ], '支出', 100);
  assert.doesNotMatch(chart, /<script>/);
  assert.match(chart, /&lt;script&gt;/);
  assert.equal(chart.match(/<path /g).length, 2);
  assert.equal(chart.match(/class="donut-label"/g).length, 1);
  assert.match(chart, /\.\.\.<\/text>/);
});
