import { icon, categoryIcon } from '../category-meta.js';
import { calculateYen, appendKey } from '../utils/calc.js';
import { today, daysInMonth, pad } from '../utils/date.js';
import { escapeHtml, yen } from '../utils/format.js';

const keypad = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '00', '0', '.', '＋'];
const kind = method => method === 'income' ? '収入' : '支出';
const amountOf = row => row.method === 'income' ? row.income : row.expense;
const displayDate = date => date.replace(/-/g, '/');

function recordFields(row, amount) {
  const { method, category, subcategory, memo } = row;
  return {
    method, category, subcategory: method === 'income' ? '-' : subcategory, memo: memo || '',
    income: method === 'income' ? amount : 0,
    expense: method === 'payment' ? amount : 0,
  };
}

export function recentCategories(records, method, master) {
  const current = new Map(master.map(c => [c.name, c.subcategories]));
  const recent = new Map();
  const recency = row => row.updated_at || row.date;
  const sorted = records.filter(r => r.method === method && !r.deleted)
    .sort((a, b) => recency(b).localeCompare(recency(a)) || b.date.localeCompare(a.date));
  for (const { category, subcategory } of sorted) {
    const subs = current.get(category);
    if (!subs || (method === 'payment' && !subs.includes(subcategory))) continue;
    const sub = method === 'income' ? '-' : subcategory;
    recent.set(JSON.stringify([category, sub]), { category, subcategory: sub, method });
    if (recent.size === 8) break;
  }
  return [...recent.values()];
}

// グループ名でまとめた作業用のコピーにだけ、今回の変更を反映する。
export function expandTemplates(templates, selectedDate, current = today()) {
  const [year, month] = current.split('-').map(Number);
  const last = daysInMonth(year, month);
  const groups = new Map();
  for (const t of templates) {
    if (String(t.enabled).toUpperCase() === 'FALSE' || !t.groupName) continue;
    const day = Number(t.defaultDay);
    const date = selectedDate || (Number.isInteger(day) && day >= 1 && day <= 31
      ? current.slice(0, 8) + pad(Math.min(day, last)) : current);
    if (!groups.has(t.groupName)) groups.set(t.groupName, { name: t.groupName, rows: [], date });
    const group = groups.get(t.groupName);
    if (group.date !== date) group.date = '';
    group.rows.push({ ...t, date, checked: true, amount: amountOf(t) });
  }
  return [...groups.values()];
}

export function batchRecords(group) {
  const rows = group.rows.filter(row => row.checked);
  if (!rows.length) throw new Error('登録する明細を選択してください');
  return rows.map(row => {
    const amount = Number(row.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999999999) {
      throw new Error('金額は1円以上、15桁以内の整数で入力してください');
    }
    if (!['payment', 'income'].includes(row.method) || !row.category ||
        (row.method === 'payment' && !row.subcategory)) {
      throw new Error('テンプレートの方法・カテゴリ・内訳を確認してください');
    }
    const date = group.date || row.date;
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)) throw new Error('登録日を確認してください');
    return { date, ...recordFields(row, amount) };
  });
}

function methods(method) {
  return `<div class="entry-method">${['payment', 'income'].map(k => `
    <button data-entry="${k}" aria-pressed="${method === k}">${kind(k)}</button>`).join('')}</div>`;
}

function amountScreen(draft) {
  const { category, subcategory, method } = draft;
  const label = method === 'income' ? category : subcategory;
  return `<section class="entry-keyboard">
    ${methods(method)}
    <div class="entry-display">
      <strong>¥<small>JPY</small></strong>
      <div><small id="entry-expression"></small><output id="entry-value" aria-label="金額"></output></div>
    </div>
    <div class="entry-keys">
      ${keypad.map(k => `<button data-entry="key" data-key="${k}"><span>${k}</span></button>`).join('')}
    </div>
    <div class="entry-actions">
      <button data-entry="categories" aria-label="カテゴリ選択">
        ${category ? categoryIcon(category, method) : icon('category')}
        <span>${escapeHtml(label || 'カテゴリ選択')}</span>
      </button>
      <button class="primary" data-entry="next">次へ</button>
      <button data-entry="erase" aria-label="1文字削除、長押しでクリア">${icon('backspace', 27)}</button>
    </div>
  </section>`;
}

function categoryScreen(method, master, recent, index, showRecent) {
  if (index >= 0) {
    const { name, subcategories } = master[index];
    return `<section class="entry-picker">
      <h2>${categoryIcon(name, method)}${escapeHtml(name)}</h2>
      ${subcategories.map((sub, i) => `<button class="entry-sub" data-entry="sub" data-i="${i}">
        ${escapeHtml(sub)}${icon('chevron-right', 19)}</button>`).join('')}
      ${subcategories.length ? '' : '<p>「カテゴリ」シートに内訳を追加してください。</p>'}
    </section>`;
  }
  return `<section class="entry-picker">
    ${methods(method)}
    <button class="entry-recent-toggle" data-entry="recent-toggle" aria-expanded="${showRecent}">
      最近使った ${icon('chevron-down', 20)}</button>
    <div class="entry-recent" ${showRecent ? '' : 'hidden'}>
      ${recent.map((row, i) => `<button data-entry="recent" data-i="${i}">
        ${categoryIcon(row.category, method, 20)}
        <span>${method === 'payment' ? `<small>${escapeHtml(row.category)}</small>` : ''}
        ${escapeHtml(method === 'income' ? row.category : row.subcategory)}</span></button>`).join('')}
      ${recent.length ? '' : '<p>最近使ったカテゴリはありません</p>'}
    </div>
    <h2>一覧</h2>
    ${master.map((c, i) => `<button class="entry-category" data-entry="category" data-i="${i}">
      ${categoryIcon(c.name, method)}
      <span>${escapeHtml(c.name)}${method === 'payment' ? `<small>${escapeHtml(c.subcategories.join('、'))}</small>` : ''}</span>
      ${icon('chevron-right', 19)}</button>`).join('')}
    ${master.length ? '' : '<p>「カテゴリ」シートを確認して再同期してください。</p>'}
  </section>`;
}

export function copyFields(source, date = today()) {
  return { ...recordFields(source, amountOf(source)), date };
}

function detailsScreen(draft, editing, groups) {
  const { method, category, subcategory, date, amount, addTemplate, group, newGroup, defaultDay } = draft;
  const formatted = yen(amount);
  return `<section class="entry-details">
    <div class="entry-block">
      <button class="entry-total" data-entry="amount">
        <span class="entry-badge ${escapeHtml(method)}">${kind(method)}</span>
        <strong class="${escapeHtml(method)}" style="font-size:${Math.min(25, 340 / formatted.length)}px">${formatted}</strong>${icon('edit', 19)}
      </button>
      <label class="entry-field">${icon('calendar', 22)}日付
        <input type="date" name="date" required min="1000-01-01" max="9999-12-31" value="${escapeHtml(date)}">
      </label>
      <button class="entry-field entry-pick" data-entry="categories">
        ${category ? categoryIcon(category, method, 22) : icon('category', 22)}
        <span>${escapeHtml(category || 'カテゴリを選択')}
        ${method === 'payment' && subcategory ? `<small>${escapeHtml(subcategory)}</small>` : ''}</span>
        ${icon('chevron-right', 19)}
      </button>
      <label class="entry-field entry-memo">${icon('memo', 22)}
        <textarea name="memo" aria-label="メモ" rows="3" maxlength="49999" placeholder="メモ（任意）"></textarea>
      </label>
    </div>
    <div class="entry-block">
      <label class="entry-field entry-switch">この内容をテンプレートにも追加
        <input type="checkbox" name="addTemplate" role="switch" ${addTemplate ? 'checked' : ''}>
      </label>
      <div id="entry-template" ${addTemplate ? '' : 'hidden'}>
        ${groups.length ? `<label class="entry-field">グループ
          <select name="group">
            <option value="">新しいグループ</option>
            ${groups.map(g => `<option value="${escapeHtml(g)}" ${g === group ? 'selected' : ''}>${escapeHtml(g)}</option>`).join('')}
          </select></label>` : ''}
        <label class="entry-field" id="entry-group" ${group ? 'hidden' : ''}>グループ名
          <input name="newGroup" maxlength="49999" placeholder="グループ名を入力" value="${escapeHtml(newGroup)}">
        </label>
        <label class="entry-field">デフォルト日
          <input type="number" name="defaultDay" inputmode="numeric" min="1" max="31" placeholder="空欄なら今日" value="${escapeHtml(defaultDay)}">
        </label>
      </div>
    </div>
    <div class="entry-save-actions">
      ${editing ? `<button data-entry="delete">${icon('trash', 20)} 削除</button>` : ''}
      ${editing ? `<button data-entry="copy">${icon('copy', 20)} コピー</button>` : ''}
      <button class="primary" data-entry="save">${editing ? '更新' : '保存'}</button>
    </div>
  </section>`;
}

function batchSummary(rows) {
  const sum = method => rows.reduce((n, row) => n + (row.method === method ? Number(row.amount) || 0 : 0), 0);
  return `<span>支出 <b>${yen(sum('payment'))}</b></span><span class="income">収入 <b>${yen(sum('income'))}</b></span>`;
}

function batchScreen(groups, reloading) {
  return `<section class="entry-batch">
    <button data-entry="reload" ${reloading ? 'disabled' : ''}>${icon('refresh', 19)}
      ${reloading ? '再読込中…' : 'シートから最新テンプレートを再読込'}</button>
    ${groups.map((group, i) => {
      const rows = group.rows.filter(row => row.checked);
      return `<article class="entry-block" data-group="${i}">
        <h2>${escapeHtml(group.name)}<small data-count>${rows.length}件</small></h2>
        <div class="entry-summary">${batchSummary(rows)}</div>
        <button data-entry="expand" aria-expanded="${!!group.expanded}">
          詳細を確認・調整して登録 ${icon('chevron-down', 18)}
        </button>
        ${group.expanded ? `<div class="entry-adjust">
          <label class="entry-field">登録日
            <input type="date" min="1000-01-01" max="9999-12-31" name="batchDate" value="${escapeHtml(group.date)}">
          </label>
          <small ${group.date ? 'hidden' : ''}>日付が空欄の場合は各明細の日付で登録します。</small>
          ${group.rows.map((r, j) => `<div class="entry-adjust-row" data-row="${j}">
            <label><input type="checkbox" name="include" ${r.checked ? 'checked' : ''}>
              <span>${escapeHtml(r.category)}${r.method === 'payment' ? ` / ${escapeHtml(r.subcategory)}` : ''}
              ${r.memo ? `<small>${escapeHtml(r.memo)}</small>` : ''}
              <small class="row-date" ${group.date ? 'hidden' : ''}>${escapeHtml(displayDate(r.date))}</small></span>
            </label>
            <label class="${r.method === 'income' ? 'income' : 'payment'}">${kind(r.method)}
              <input type="number" name="batchAmount" min="1" max="999999999999999" inputmode="numeric"
                aria-label="${escapeHtml(r.category)}の${kind(r.method)}額" value="${escapeHtml(String(r.amount ?? ''))}" ${r.checked ? '' : 'disabled'}>
            </label>
          </div>`).join('')}
        </div>` : ''}
        <button class="primary" data-entry="register" ${rows.length && !reloading ? '' : 'disabled'}>1タップで一括登録</button>
      </article>`;
    }).join('')}
    ${groups.length ? '' : `<div class="entry-empty">${icon('memo', 36)}<h2>有効なテンプレートがありません</h2>
      <p>手入力の確認画面で「この内容をテンプレートにも追加」をオンにすると、ここからまとめて登録できます。</p></div>`}
  </section>`;
}

export function openEntry({
  date, record, categories, records, templates, onSubmit, onDelete, onReload, onClose, confirm, notify,
}) {
  const root = document.getElementById('entry');
  const app = document.getElementById('app');
  const prevFocus = document.activeElement;
  app.inert = true;
  root.hidden = false;
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'entry-title');
  const events = new AbortController();
  const listen = (name, fn) => root.addEventListener(name, fn, { signal: events.signal });
  const find = selector => root.querySelector(selector);
  const scroll = () => find('.entry-scroll').scrollTop;
  let originalDraft;
  let draft = {
    method: record?.method || 'payment', category: record?.category || '',
    subcategory: record?.subcategory || '', memo: record?.memo || '', date: record?.date || date || today(),
    amount: record ? amountOf(record) : 0, expression: record ? String(amountOf(record)) : '',
    addTemplate: false, group: '', newGroup: '', defaultDay: '',
  };
  let manual = record ? 'details' : 'amount';
  let page = manual;
  let amountSnapshot;
  let replaceDigits = false;
  let pickerMethod, pickerScroll, recent, categoryIndex;
  let showRecent;
  let groups = expandTemplates(templates, date);
  let reloading = false;
  let eraseTimer, cleared;

  function close() {
    clearTimeout(eraseTimer);
    events.abort();
    root.hidden = true;
    root.replaceChildren();
    app.inert = false;
    prevFocus?.focus({ preventScroll: true });
    onClose();
  }

  function back() {
    if (page === 'categories') {
      if (categoryIndex >= 0) {
        categoryIndex = -1;
        render(pickerScroll);
        return;
      }
      page = manual;
    } else if (page === 'amount' && amountSnapshot) {
      Object.assign(draft, amountSnapshot);
      amountSnapshot = null;
      page = manual = 'details';
    } else if (page === 'details' && originalDraft) {
      draft = originalDraft;
      originalDraft = null;
    } else if (page === 'details' && !record) {
      page = manual = 'amount';
    } else {
      close();
      return;
    }
    render();
  }

  function render(position = 0) {
    clearTimeout(eraseTimer);
    let title = originalDraft ? '明細のコピー' : record ? '明細の編集' : '新規入力';
    let body;
    if (page === 'categories') {
      title = categoryIndex >= 0 ? '内訳の選択' : 'カテゴリの選択';
      body = categoryScreen(pickerMethod, categories[pickerMethod], recent, categoryIndex, showRecent ?? recent.length > 0);
    } else if (page === 'details') {
      if (!record) title = '入力内容の確認';
      body = detailsScreen(draft, !!record && !originalDraft, [...new Set(templates.map(t => t.groupName).filter(Boolean))]);
    } else if (page === 'batch') {
      body = batchScreen(groups, reloading);
    } else {
      body = amountScreen(draft);
    }
    root.innerHTML = `<header class="topbar">
      <button class="icon-btn" data-entry="back" aria-label="戻る">${icon('back')}</button>
      <h1 id="entry-title">${title}</h1></header>
      ${record || page === 'categories' || amountSnapshot ? '' : `<div class="tabs">
        <button data-entry="manual" class="${page !== 'batch' ? 'active' : ''}">手入力</button>
        <button data-entry="batch" class="${page === 'batch' ? 'active' : ''}">一括登録</button></div>`}
      <div class="entry-scroll">${body}</div>`;
    if (page === 'amount') paintAmount();
    if (page === 'details') find('[name="memo"]').value = draft.memo;
    find('.entry-scroll').scrollTop = position;
    root.focus({ preventScroll: true });
  }

  function paintAmount() {
    const expr = draft.expression;
    const computing = /[＋−×÷]/.test(expr);
    const formula = find('#entry-expression');
    const output = find('#entry-value');
    const grouped = (expr || '0').replace(/(^|[＋−×÷])(\d+)/g, (_, op, n) =>
      op + n.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    formula.textContent = computing ? grouped : '';
    formula.scrollLeft = formula.scrollWidth;
    let text = grouped;
    if (computing) {
      try {
        text = calculateYen(expr.replace(/[＋−×÷]$/, '')).toLocaleString('ja-JP');
      } catch {
        text = '—';
      }
    }
    output.textContent = text;
    output.style.fontSize = `${Math.max(20, Math.min(42, 440 / text.length))}px`;
    output.scrollLeft = output.scrollWidth;
  }

  function type(key) {
    if (key === 'erase') draft.expression = draft.expression.slice(0, -1);
    else if (key === 'clear') draft.expression = '';
    else draft.expression = appendKey(replaceDigits && /[\d.]/.test(key) ? '' : draft.expression, key);
    replaceDigits = false;
    paintAmount();
  }

  function next() {
    try {
      draft.amount = calculateYen(draft.expression);
    } catch (error) {
      notify(error.message);
      return;
    }
    amountSnapshot = null;
    page = manual = 'details';
    render();
  }

  function pick(method) {
    page = 'categories';
    pickerMethod = method;
    categoryIndex = -1;
    recent = recentCategories(records, method, categories[method]);
    render();
  }

  function choose(category, subcategory = '-') {
    Object.assign(draft, { method: pickerMethod, category, subcategory });
    page = manual;
    render();
  }

  function save() {
    if (!find('[name="date"]').reportValidity()) return;
    if (!draft.category || !draft.subcategory) {
      pick(draft.method);
      return;
    }
    const fields = recordFields(draft, draft.amount);
    let template = null;
    if (draft.addTemplate) {
      const groupName = (draft.group || draft.newGroup).trim();
      if (!groupName) {
        notify('グループ名を入力してください');
        find('[name="newGroup"]').focus();
        return;
      }
      if (!find('[name="defaultDay"]').reportValidity()) return;
      template = { ...fields, groupName, enabled: true, defaultDay: Number(draft.defaultDay) || null };
    }
    const source = originalDraft ? undefined : record;
    if (onSubmit({ ...source, ...fields, date: draft.date }, template, source)) close();
  }

  async function reload() {
    if (reloading) return;
    reloading = true;
    render(scroll());
    try {
      templates = await onReload();
      if (events.signal.aborted) return;
      groups = expandTemplates(templates, date);
      if (!groups.some(group => group.name === draft.group)) draft.group = '';
      notify('テンプレートを再読込しました');
    } catch (error) {
      if (!events.signal.aborted) notify(error.message || 'テンプレートを再読込できませんでした');
    } finally {
      reloading = false;
      if (!events.signal.aborted && page === 'batch') render();
    }
  }

  async function register(group, article) {
    const picker = article.querySelector('[name="batchDate"]');
    if (picker && !picker.reportValidity()) return;
    let batch;
    try {
      batch = batchRecords(group);
    } catch (error) {
      notify(error.message);
      return;
    }
    const dates = [...new Set(batch.map(row => displayDate(row.date)))].join('、');
    const total = field => yen(batch.reduce((n, row) => n + row[field], 0));
    const message = `「${group.name}」の${batch.length}件を登録しますか？\n${dates}\n支出 ${total('expense')}　収入 ${total('income')}`;
    if (await confirm(message) && !events.signal.aborted && onSubmit(batch, null)) close();
  }

  listen('click', async event => {
    const button = event.target.closest('[data-entry]');
    if (!button) return;
    const { entry, key, i } = button.dataset;
    const article = button.closest('[data-group]');
    const group = article && groups[article.dataset.group];
    switch (entry) {
      case 'back': back(); break;
      case 'manual': page = manual; render(); break;
      case 'batch': page = 'batch'; render(); break;
      case 'income':
      case 'payment':
        if (page === 'categories') pick(entry);
        else if (draft.method !== entry) {
          Object.assign(draft, { method: entry, category: '', subcategory: '' });
          render();
        }
        break;
      case 'amount':
        amountSnapshot = { ...draft };
        replaceDigits = true;
        page = manual = 'amount';
        render();
        break;
      case 'key': type(key); break;
      case 'erase':
        if (!cleared) type('erase');
        cleared = false;
        break;
      case 'next': next(); break;
      case 'categories': pick(draft.method); break;
      case 'recent-toggle':
        showRecent = button.getAttribute('aria-expanded') !== 'true';
        render(scroll());
        break;
      case 'recent': choose(recent[i].category, recent[i].subcategory); break;
      case 'category':
        if (pickerMethod === 'income') choose(categories.income[i].name);
        else {
          categoryIndex = Number(i);
          pickerScroll = scroll();
          render();
        }
        break;
      case 'sub': {
        const c = categories.payment[categoryIndex];
        choose(c.name, c.subcategories[i]);
        break;
      }
      case 'copy': {
        originalDraft = draft;
        const copy = copyFields(record);
        const amount = amountOf(copy);
        draft = { ...copy, amount, expression: String(amount), addTemplate: false,
          group: '', newGroup: '', defaultDay: '' };
        render();
        break;
      }
      case 'save': save(); break;
      case 'delete':
        if (await confirm('この明細を削除しますか？') && !events.signal.aborted && onDelete(record)) close();
        break;
      case 'reload': await reload(); break;
      case 'expand':
        group.expanded = !group.expanded;
        render(scroll());
        break;
      case 'register': await register(group, article); break;
    }
  });

  listen('input', ({ target }) => {
    const { name, value, checked } = target;
    if (page === 'details') {
      if (name === 'addTemplate') {
        draft.addTemplate = checked;
        find('#entry-template').hidden = !checked;
        if (checked) find('#entry-template').scrollIntoView({ block: 'nearest' });
      } else {
        draft[name] = value;
        if (name === 'group') find('#entry-group').hidden = !!value;
      }
    } else if (page === 'batch') {
      const article = target.closest('[data-group]');
      const group = groups[article.dataset.group];
      if (name === 'batchDate') {
        group.date = value;
        article.querySelectorAll('.row-date, .entry-adjust > small').forEach(el => { el.hidden = !!value; });
        return;
      }
      const container = target.closest('[data-row]');
      const row = group.rows[container.dataset.row];
      if (name === 'include') {
        row.checked = checked;
        container.querySelector('[name="batchAmount"]').disabled = !checked;
      } else row.amount = value;
      const active = group.rows.filter(r => r.checked);
      article.querySelector('[data-count]').textContent = `${active.length}件`;
      article.querySelector('.entry-summary').innerHTML = batchSummary(active);
      article.querySelector('[data-entry="register"]').disabled = !active.length || reloading;
    }
  });

  listen('pointerdown', event => {
    if (!event.target.closest('[data-entry="erase"]')) return;
    cleared = false;
    eraseTimer = setTimeout(() => {
      cleared = true;
      type('clear');
    }, 520);
  });
  for (const name of ['pointerup', 'pointercancel', 'pointerleave']) listen(name, () => clearTimeout(eraseTimer));
  listen('contextmenu', event => {
    if (event.target.closest('[data-entry="erase"]')) event.preventDefault();
  });
  listen('keydown', event => {
    if (page !== 'amount' || event.ctrlKey || event.altKey || event.metaKey) return;
    const map = { '*': '×', '/': '÷', '-': '−', '+': '＋', Backspace: 'erase', Delete: 'clear' };
    if (event.key === 'Enter' && event.target === root) next();
    else if (/^[0-9.]$/.test(event.key) || Object.hasOwn(map, event.key)) type(map[event.key] || event.key);
    else return;
    event.preventDefault();
  });
  render();
  return back;
}
