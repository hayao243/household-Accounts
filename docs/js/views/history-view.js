import { icon, categoryIcon, categoryColor } from '../category-meta.js';
import { pad, today, weekday, daysInMonth, shiftMonth } from '../utils/date.js';
import { escapeHtml, yen } from '../utils/format.js';

const days = '日月火水木金土';
const dayClass = i => i === 0 ? 'sun' : i === 6 ? 'sat' : '';
const shortDate = date => date.split('-').slice(1).map(Number);
const monthText = (year, month) => year + '年' + month + '月';
const normalize = value => value.normalize('NFKC').toLowerCase();

export function matchRecords(records, filter) {
  const {keyword, method, category, min, max, from, to} = filter;
  const term = normalize(keyword || '').trim();
  return records.filter(r => {
    const amount = r.method === 'income' ? r.income : r.expense;
    return !r.deleted && (!method || method === r.method) && (!category || category === r.category)
      && (!min || amount >= Number(min)) && (!max || amount <= Number(max))
      && (!from || r.date >= from) && (!to || r.date <= to)
      && (!term || normalize([r.category, r.subcategory, r.memo].join(' ')).includes(term));
  });
}

export function groupDays(records) {
  const byDate = new Map();
  for (const record of records) {
    const day = byDate.get(record.date) || {income: 0, expense: 0, rows: []};
    day.income += record.income;
    day.expense += record.expense;
    day.rows.push(record);
    byDate.set(record.date, day);
  }
  return byDate;
}

function options(categories, records, filter) {
  let html = '<option value="">すべて</option>';
  for (const method of ['payment','income']) {
    const kind = method === 'income' ? '収入' : '支出';
    const names = new Set(categories[method].map(c => c.name));
    records.filter(r => r.method === method).forEach(r => names.add(r.category));
    html += `<option value="${method}" ${method === filter.method && !filter.category ? 'selected' : ''}>${kind}のみ</option>`;
    html += '<optgroup label="' + kind + 'カテゴリ">';
    for (const name of names) {
      const selected = method === filter.method && name === filter.category;
      html += `<option value="${method}:${escapeHtml(name)}" ${selected ? 'selected' : ''}>${escapeHtml(name)}</option>`;
    }
    html += '</optgroup>';
  }
  return html;
}

function categoryFilter(value) {
  const [method, ...name] = value.split(':');
  return {method, category: name.join(':')};
}

export function openSearch({state, categories, records, panel, onChange}) {
  const f = state.filter;
  panel('履歴を検索', `
    <label>キーワード<input name="keyword" type="search" placeholder="カテゴリ・内訳・メモ" value="${escapeHtml(f.keyword)}"></label>
    <label>カテゴリ<select name="category">${options(categories, records, f)}</select></label>
    <fieldset><legend>金額（円）</legend>
      <input aria-label="最小金額" name="min" type="number" inputmode="numeric" min="0" placeholder="下限なし" value="${f.min || ''}">
      <span>〜</span>
      <input aria-label="最大金額" name="max" type="number" inputmode="numeric" min="0" placeholder="上限なし" value="${f.max || ''}">
    </fieldset>
    <fieldset><legend>期間（指定なしで${state.year}年）</legend>
      <input aria-label="開始日" name="from" type="date" min="1000-01-01" max="9999-12-31" value="${f.from || ''}">
      <span>〜</span>
      <input aria-label="終了日" name="to" type="date" min="1000-01-01" max="9999-12-31" value="${f.to || ''}">
    </fieldset>
    <div class="actions" style="flex-direction:row-reverse"><button class="primary">検索する</button><button value="reset" formnovalidate>条件をクリア</button></div>`,
  (values, submitter) => {
    if (submitter?.value === 'reset') return onChange({filter: {}}, true);
    const {keyword, category, min, max, from, to} = values;
    if (min && max && +min > +max) throw new Error('金額の範囲を確認してください。');
    if (from && to && from > to) throw new Error('期間の開始日と終了日を確認してください。');
    const filter = {keyword: keyword.trim(), min, max, from, to, ...categoryFilter(category)};
    const anchor = to || from;
    const period = anchor ? {year: +anchor.slice(0,4), month: +anchor.slice(5,7)} : {};
    onChange({...period, filter, mode: 'list'}, true);
  });
}

function jump({state, panel, onChange}) {
  const {year, month, mode} = state;
  const calendar = mode === 'calendar';
  const value = calendar ? year + '-' + pad(month) : year;
  panel(calendar ? '年月を選択' : '年を選択', `
    <label>${calendar ? '表示する年月' : '表示する年'}
      <input type="${calendar ? 'month' : 'number'}" name="period" value="${value}" required
        min="${calendar ? '1000-01' : '1000'}" max="${calendar ? '9999-12' : '9999'}">
    </label>
    <div class="actions"><button value="now">${calendar ? '今月' : '今年'}</button><button class="primary">移動する</button></div>`,
  ({period}, submitter) => {
    const value = submitter?.value === 'now' ? today().slice(0,7) : period;
    const [y, m] = value.split('-').map(Number);
    if (y < 1000 || y > 9999 || (calendar && !(m >= 1 && m <= 12))) throw new Error('年月を確認してください。');
    onChange({year: y, month: m || month, filter: {...state.filter, from:'', to:''}}, true);
  });
}

function totals(day) {
  return `<div class="day-totals"><span>支出 ${yen(day?.expense || 0)}</span>
    ${day?.income ? '<span class="income">収入 ' + yen(day.income) + '</span>' : ''}</div>`;
}

function addButton(date) {
  const [m,d] = shortDate(date);
  return `<button class="icon-btn" aria-label="${m}月${d}日に追加" data-add="${date}">${icon('plus')}</button>`;
}

function cards(rows, selection) {
  return rows.map(r => {
    const active = selection?.has(r.id);
    const id = escapeHtml(r.id);
    const income = r.method === 'income';
    const name = r.subcategory && r.subcategory !== '-' ? r.subcategory : r.category;
    const symbol = active ? icon('check', 22) : categoryIcon(r.category, r.method, 19);
    const style = 'background:' + (active ? 'var(--blue)' : categoryColor(r.category, r.method));
    return `<div class="transaction${active ? ' selected' : ''}${r.pending ? ' pending' : ''}">
      ${selection ? `<button class="marker" aria-pressed="${!!active}" aria-label="${escapeHtml(name)}を選択" data-select="${id}" style="${style}">${symbol}</button>`
        : `<span class="marker" style="${style}">${symbol}</span>`}
      <button class="record" data-edit="${id}">
        <strong class="${income ? 'income' : ''}">${yen(income ? r.income : r.expense)}</strong>
        <span>${escapeHtml(name)}</span>
        ${r.memo ? `<span class="record-memo">${icon('memo', 15)}${escapeHtml(r.memo)}</span>` : ''}
      </button>
    </div>`;
  }).join('');
}

function list(byDate, selection, crossYear, dates, prev = '') {
  return dates.map(date => {
    const year = date.slice(0,4);
    const [m,d] = shortDate(date);
    const w = weekday(date);
    const data = byDate.get(date);
    const yearTitle = crossYear && prev !== year ? '<h2>' + year + '年</h2>' : '';
    prev = year;
    return `${yearTitle}<section class="day-list">
      <time datetime="${date}" class="${dayClass(w)}">${m}/${d}<small>（${days[w]}）</small></time>
      <div class="timeline">
        <div class="day-title">${totals(data)}${addButton(date)}</div>
        ${cards(data.rows, selection)}
      </div>
    </section>`;
  }).join('');
}

function calendarAmount(value, className) {
  if (!value) return '';
  const text = value.toLocaleString('ja-JP');
  const width = Math.min(1, 7 / text.length);
  return `<strong class="${className}" style="transform:scaleX(${width})">${text}</strong>`;
}

function calendarMonth({year, month}, byDate, selected, current) {
  const key = year + '-' + pad(month) + '-';
  const start = weekday(key + '01');
  const end = daysInMonth(year,month);
  let cells = '';
  for (let d = 1; d <= end; d++) {
    const date = key + pad(d);
    const data = byDate.get(date);
    cells += `<button data-date="${date}" aria-label="${month}月${d}日 支出${data?.expense || 0}円 収入${data?.income || 0}円"
        class="${date === current ? 'today' : ''}" aria-pressed="${date === selected}" ${d === 1 ? 'style="grid-column:' + (start + 1) + '"' : ''}>
        <span>${d}</span>${calendarAmount(data?.expense, '')}${calendarAmount(data?.income, 'income')}
      </button>`;
  }
  return `<section class="cal-month" data-year="${year}" data-month="${month}">
      <h2>${monthText(year, month)}</h2>
      <div class="weekday">${[...days].map((day,i) => `<span class="${dayClass(i)}">${day}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
    </section>`;
}

function daySheet(date, day) {
  const [month, d] = shortDate(date);
  return `<aside class="day-sheet" aria-label="日別明細">
    <button class="handle" aria-label="日別明細を閉じる" data-dismiss></button>
    <div class="sheet-summary"><div>${month}月${d}日${totals(day)}</div>${addButton(date)}</div>
    <div class="timeline">${day ? cards(day.rows) : '<p>この日の明細はありません</p>'}</div>
  </aside>`;
}

// Keep just the nearby month grids mounted. Inserting a month above the viewport
// preserves its anchor, including when crossing a December/January boundary.
function continuous(scroll, params, byDate, anchor) {
  const {state, onPeriod} = params;
  function grid(period) {
    return calendarMonth(period, byDate, state.day, today());
  }
  function at(node) {
    return {year: +node.dataset.year, month: +node.dataset.month};
  }
  function extend(previous) {
    const edge = at(previous ? scroll.firstElementChild : scroll.lastElementChild);
    const next = shiftMonth(edge.year, edge.month, previous ? -1 : 1);
    if (next.year < 1000 || next.year > 9999) return;
    const before = scroll.scrollHeight;
    scroll.insertAdjacentHTML(previous ? 'afterbegin' : 'beforeend', grid(next));
    if (previous) scroll.scrollTop += scroll.scrollHeight - before;
    if (scroll.childElementCount > 11) {
      const old = scroll.scrollHeight;
      (previous ? scroll.lastElementChild : scroll.firstElementChild).remove();
      if (!previous) scroll.scrollTop -= old - scroll.scrollHeight;
    }
  }
  for (let i = -2; i <= 3; i++) {
    const period = shiftMonth(state.year, state.month, i);
    if (period.year >= 1000 && period.year <= 9999) scroll.insertAdjacentHTML('beforeend', grid(period));
  }
  const target = scroll.querySelector(`[data-year="${state.year}"][data-month="${state.month}"]`);
  scroll.scrollTop = target.offsetTop + anchor;
  const label = scroll.parentNode.querySelector('[data-jump] span');
  function sync() {
    if (scroll.scrollTop < 300) extend(true);
    if (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 300) extend(false);
    const visible = [...scroll.children].filter(node => node.offsetTop + node.offsetHeight > scroll.scrollTop + 1
      && node.offsetTop < scroll.scrollTop + scroll.clientHeight);
    if (!visible.length) return;
    const period = at(visible[0]);
    label.textContent = monthText(period.year, period.month);
    onPeriod(period, new Set(visible.map(node => at(node).year)));
  }
  scroll.addEventListener('scroll', sync, {passive:true});
  sync();
}

export function renderHistory(root, params, reset) {
  const {state, categories, records, onChange, onAdd, onEdit, onSelect} = params;
  const {filter, mode, day, selection, year} = state;
  const cal = mode === 'calendar';
  const isFiltered = Object.values(filter).some(Boolean);
  const rows = matchRecords(records, filter);
  const byDate = groupDays(rows);
  const dates = cal ? [] : [...byDate.keys()].sort().reverse();
  const old = root.querySelector('.history-scroll');
  const previousDay = old?.querySelector('[data-date][aria-pressed=true]')?.dataset.date;
  let rendered = reset ? 32 : Math.max(32, Number(old?.dataset.rendered) || 0);
  const top = reset ? 0 : old?.scrollTop || 0;
  const month = old?.querySelector(`[data-year="${year}"][data-month="${state.month}"]`);
  const anchor = !reset && month ? top - month.offsetTop : 0;
  const crossYear = filter.from || filter.to;
  const label = crossYear ? '検索結果' : year + '年';
  const filterName = filter.category || (filter.method === 'payment' ? '支出のみ' : filter.method ? '収入のみ' : 'すべて');
  root.innerHTML = `<div class="history-bar">
      <button data-jump><span>${label}</span>${icon('chevron-down', 16)}</button>
      ${isFiltered ? `<button class="clear-search" data-reset>絞り込み解除${icon('close', 14)}</button>` : ''}
      ${cal ? `<label>${icon('filter', 19)}<span>${escapeHtml(filterName)}</span>
        <select aria-label="表示を絞り込む">${options(categories, records, filter)}</select></label>` : ''}
    </div>
    <div class="history-scroll ${cal ? 'cal-scroll' : 'list-scroll'}">${cal ? '' : list(byDate, selection, crossYear, dates.slice(0, rendered)) ||
      `<div class="empty">${icon(isFiltered ? 'search' : 'history', 38)}
      <p>${isFiltered ? '条件に合う明細はありません' : params.emptyText}</p></div>`}</div>
    ${cal && day ? daySheet(day, byDate.get(day)) : ''}`;

  const scroll = root.querySelector('.history-scroll');
  if (cal) {
    continuous(scroll, params, byDate, anchor);
    if (day && previousDay !== day) {
      const cell = scroll.querySelector(`[data-date="${day}"]`);
      const sheet = root.querySelector('.day-sheet');
      if (cell) {
        const overlap = cell.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
        if (overlap > 0) scroll.scrollTop += overlap + 4;
      }
    }
    root.querySelector('select').onchange = e => onChange({filter: {...filter,...categoryFilter(e.target.value)}, day:null});
  } else {
    // Render older days only as they approach the viewport.
    scroll.dataset.rendered = rendered;
    scroll.scrollTop = top;
    scroll.addEventListener('scroll', () => {
      if (rendered >= dates.length || scroll.scrollTop + scroll.clientHeight + 650 < scroll.scrollHeight) return;
      const previous = dates[rendered - 1].slice(0,4);
      const more = list(byDate, selection, crossYear, dates.slice(rendered, rendered + 32), previous);
      scroll.insertAdjacentHTML('beforeend', more);
      rendered += 32;
      scroll.dataset.rendered = rendered;
    }, {passive:true});
  }
  const handle = root.querySelector('.handle');
  if (handle) {
    let start;
    handle.onpointerdown = e => { start = e.clientY; handle.setPointerCapture(e.pointerId); };
    handle.onpointerup = e => { if (e.clientY - start > 24) onChange({day: null}); };
  }
  root.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    if ('jump' in d) jump(params);
    if ('reset' in d) onChange({filter:{}, day:null}, true);
    if ('dismiss' in d) onChange({day:null});
    if (d.date) onChange({day: day === d.date ? null : d.date});
    if (d.add) onAdd(d.add);
    if (d.edit || d.select) {
      const record = rows.find(r => r.id === (d.edit || d.select));
      if (d.select || selection.size) onSelect(record);
      else onEdit(record);
    }
  };
}
