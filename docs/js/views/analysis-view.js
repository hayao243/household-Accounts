import { icon, categoryColor, categoryIcon } from '../category-meta.js';
import { daysInMonth, pad, shiftMonth } from '../utils/date.js';
import { escapeHtml, yen } from '../utils/format.js';
import { svgDonut } from '../utils/svg-donut.js';

export function adjacentPeriod({ year, month, annual }, step) {
  return annual ? { year: year + step, month } : shiftMonth(year, month, step);
}

function detailName(record) {
  if (record.subcategory && record.subcategory !== '-') return record.subcategory;
  return record.method === 'income' ? record.category || '未分類' : '内訳なし';
}

function shade(hex, index, count) {
  if (!index) return hex;
  // 同じ大分類の色を基準に、内訳の明度を交互に変える。
  const blend = Math.ceil(index / 2) / Math.floor(count / 2) * 0.34;
  const target = index % 2 ? 0 : 255;
  const rgb = hex.slice(1).match(/../g).map(pair =>
    Math.round(parseInt(pair, 16) * (1 - blend) + target * blend));
  return `rgb(${rgb.join(',')})`;
}

export function aggregateAnalysis(records, { year, month, annual, method, category, categories }) {
  const prefix = annual ? `${year}-` : `${year}-${pad(month)}-`;
  const groups = new Map();
  const details = [];
  let income = 0;
  let expense = 0;
  let total = 0;
  for (const record of records) {
    if (record.deleted === true || !record.date.startsWith(prefix)) continue;
    const amount = Number(record.method === 'income' ? record.income : record.expense);
    if (!Number.isFinite(amount) || !amount) continue;
    if (record.method === 'income') income += amount;
    else expense += amount;
    const main = record.category || '未分類';
    if (record.method !== method || (category && category !== main)) continue;
    const name = category ? detailName(record) : main;
    if (category) details.push(record);
    total += amount;
    groups.set(name, (groups.get(name) || 0) + amount);
  }

  // マスタの並び順を優先し、現在はマスタにない過去の項目も残す。
  const master = categories?.[method] || [];
  const order = category ? master.find(c => c.name === category)?.subcategories || [] : master.map(c => c.name);
  const rank = new Map(order.map((name, i) => [name, i]));
  const parts = [...groups].map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => (rank.get(a.name) ?? order.length) - (rank.get(b.name) ?? order.length) || b.amount - a.amount);
  parts.forEach((part, i) => {
    part.color = category ? shade(categoryColor(category, method), i, parts.length) : categoryColor(part.name, method);
  });
  details.sort((a, b) => b.date.localeCompare(a.date));
  // 既存シートに負の金額があれば合計に反映し、円の面積には正の項目だけを使う。
  const chartTotal = parts.reduce((sum, p) => sum + Math.max(0, p.amount), 0);
  return { total, chartTotal, income, expense, balance: income - expense, parts, details };
}

function periodBar({ year, month, annual }) {
  const period = annual ? `${year}年1月1日 ～ 12月31日` : `${month}月1日 ～ ${daysInMonth(year, month)}日`;
  const unit = annual ? '年' : '月';
  const displayYear = !annual && year !== new Date().getFullYear();
  return `<div class="analysis-period">
    <button class="icon-btn" data-move="-1" aria-label="前${unit}"
      ${year === 1000 && (annual || month === 1) ? 'disabled' : ''}>${icon('chevron-left')}</button>
    <span aria-live="polite">${displayYear ? `${year}年` : ''}${period}</span>
    <button class="icon-btn" data-move="1" aria-label="翌${unit}"
      ${year === 9999 && (annual || month === 12) ? 'disabled' : ''}>${icon('chevron-right')}</button>
  </div>`;
}

function categoryControl({ method, category }) {
  if (category) {
    return `<button class="analysis-back" aria-label="カテゴリに戻る" data-back>
      ${icon('back', 20)}<span>${escapeHtml(category)}の内訳</span></button>`;
  }
  return `<label class="analysis-target">
      <span>カテゴリ ${icon('chevron-down', 16)}</span>
      <select aria-label="分析対象">
        <option value="payment" ${method === 'payment' ? 'selected' : ''}>支出カテゴリ別</option>
        <option value="income" ${method === 'income' ? 'selected' : ''}>収入カテゴリ別</option>
      </select>
    </label>`;
}

function partRow({ name, amount, color }, index, total, { method, category }) {
  const share = amount > 0 ? amount / total * 100 : 0;
  const percent = share === 0 ? '—' : share < 0.1 ? '&lt;0.1%' : share.toFixed(1) + '%';
  const symbol = category ? '<span class="analysis-dot"></span>' : categoryIcon(name, method, 21);
  return `<button type="button" class="analysis-part" data-part="${index}" ${category ? 'aria-pressed="false"' : ''}>
      <span class="analysis-symbol" style="color:${color}">${symbol}</span>
      <span class="analysis-name">${escapeHtml(name)}</span>
      <span class="analysis-share">${percent}</span>
      <strong>${yen(amount)}</strong>
    </button>`;
}

function detailRow(record, index) {
  const [, month, day] = record.date.split('-');
  const income = record.method === 'income';
  return `<button type="button" class="analysis-entry" data-record="${index}">
      <time datetime="${escapeHtml(record.date)}">${Number(month)}/${Number(day)}</time>
      <span class="analysis-name">${escapeHtml(detailName(record))}
        ${record.memo ? `<small>${escapeHtml(record.memo)}</small>` : ''}
      </span>
      <strong class="${income ? 'income' : ''}">${yen(income ? record.income : record.expense)}</strong>
    </button>`;
}

export function renderAnalysis(root, options) {
  const { records, category, method, onChange, onEdit } = options;
  const { balance, total, chartTotal, parts, details } = aggregateAnalysis(records, options);
  const title = method === 'income' ? '収入' : '支出';
  const label = category ? `${escapeHtml(category)}の内訳` : `${title}カテゴリ別`;
  root.innerHTML = `<section class="analysis" aria-label="${label}">
      ${periodBar(options)}
      ${categoryControl(options)}
      ${svgDonut(parts, title, total, chartTotal)}
      <div class="analysis-list">
        ${category ? '' : `<div class="analysis-sum">収支<strong>${yen(balance)}</strong></div>`}
        <div class="analysis-sum">${title}<strong>${yen(total)}</strong></div>
        ${parts.map((part, i) => partRow(part, i, chartTotal, options)).join('')}
        ${parts.length ? '' : `<p class="analysis-empty">この期間の${title}はありません</p>`}
        ${details.length ? `<div class="analysis-sum">明細<button data-clear hidden>すべて表示</button></div>
          <div class="analysis-details">${details.map(detailRow).join('')}</div>` : ''}
      </div>
    </section>`;

  const view = root.firstElementChild;
  function change(patch, nextFocus) {
    const keyboard = view.querySelector(':focus-visible');
    root.scrollTop = 0;
    onChange(patch);
    if (keyboard) root.querySelector(nextFocus)?.focus({ preventScroll: true });
  }

  // ドーナツと一覧のどちらを選んでも、下の明細を同じ条件で絞り込む。
  let selected = null;
  if (category) view.querySelectorAll('g[data-part]').forEach(slice => slice.setAttribute('aria-pressed', 'false'));
  function filterDetails(index) {
    selected = selected === index ? null : index;
    view.querySelectorAll('[data-part]').forEach(element =>
      element.setAttribute('aria-pressed', String(Number(element.dataset.part) === selected)));
    view.querySelector('[data-clear]').hidden = selected === null;
    view.querySelectorAll('[data-record]').forEach((element, i) => {
      element.hidden = selected !== null && detailName(details[i]) !== parts[selected].name;
    });
  }

  view.querySelector('select')?.addEventListener('change', event => change({ method: event.target.value }, 'select'));
  view.addEventListener('click', event => {
    const control = event.target.closest('[data-part], button');
    if (!control) return;
    const data = control.dataset;
    if ('move' in data) change(adjacentPeriod(options, Number(data.move)), `[data-move="${data.move}"]`);
    if ('back' in data) change({ category: null }, 'select');
    if ('part' in data) {
      const index = Number(data.part);
      if (category) filterDetails(index);
      else change({ category: parts[index].name }, '[data-back]');
    }
    if ('clear' in data) filterDetails(null);
    if ('record' in data) onEdit(details[Number(data.record)]);
  });
  view.addEventListener('keydown', event => {
    if (event.target.matches('g[data-part]') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
}
