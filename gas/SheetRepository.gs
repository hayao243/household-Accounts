const YEAR_HEADER_ = ['日付', '方法', 'カテゴリ', 'カテゴリの内訳', 'メモ', '収入', '支出', 'id', 'updated_at', 'deleted'];
const TEMPLATE_HEADER_ = ['グループ名', '有効', '方法', 'カテゴリ', 'カテゴリの内訳', 'メモ', '収入', '支出', 'デフォルト日'];

function openBook_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BOUND_SHEET_ID') || props.getProperty('SPREADSHEET_ID');
  require_(id, 'NOT_CONFIGURED');
  return SpreadsheetApp.openById(id);
}

function listYears_(book) {
  return book.getSheets().map(sheet => sheet.getName())
    .filter(name => /^[1-9]\d{3}$/.test(name)).map(Number).sort((a, b) => a - b);
}

function checkYear_(year) {
  require_(Number.isInteger(year) && year >= 1000 && year <= 9999, 'INVALID_YEAR');
  return year;
}

function readCategories_(book) {
  const sheet = book.getSheetByName('カテゴリ');
  require_(sheet, 'CATEGORY_SHEET_MISSING');
  const size = sheet.getLastRow() - 1;
  const rows = size > 0 ? sheet.getRange(2, 1, size, 5).getDisplayValues() : [];
  function collect(column) {
    const groups = new Map();
    rows.forEach(row => {
      const name = row[column].trim();
      if (!name) return;
      if (!groups.has(name)) groups.set(name, new Set());
      const sub = row[column + 1].trim();
      if (column === 0 && sub) groups.get(name).add(sub);
    });
    return Array.from(groups, ([name, values]) => ({ name, subcategories: Array.from(values) }));
  }
  return { payment: collect(0), income: collect(3) };
}

function table_(book, name, header, create) {
  let sheet = book.getSheetByName(name);
  if (!sheet && !create) return null;
  if (!sheet) sheet = book.insertSheet(name);
  const width = sheet.getMaxColumns();
  if (width < header.length) sheet.insertColumnsAfter(width, header.length - width);
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    sheet.setFrozenRows(1);
  } else if (header === YEAR_HEADER_) {
    // A～G は既存の表記や書式を維持。管理列に別の用途の見出しがあれば停止。
    const titles = sheet.getRange(1, 1, 1, header.length).getValues()[0];
    require_(!(titles[0] instanceof Date) && !/^\d{4}[-/]/.test(titles[0]), 'SHEET_FORMAT');
    const admin = titles.slice(7);
    require_(admin.every((value, i) => value === '' || value === header[7 + i]), 'SHEET_FORMAT');
    if (admin.includes('')) sheet.getRange(1, 8, 1, 3).setValues([header.slice(7)]);
  } else {
    const titles = sheet.getRange(1, 1, 1, header.length).getValues()[0];
    require_(titles[0] === header[0] && titles[2] === header[2], 'SHEET_FORMAT');
  }
  return sheet;
}

function yearSheet_(book, year, create) {
  return table_(book, String(checkYear_(year)), YEAR_HEADER_, create);
}

function reserveRows_(sheet, count) {
  const last = sheet.getLastRow();
  const max = sheet.getMaxRows();
  if (last + count > max) sheet.insertRowsAfter(max, last + count - max);
  return last + 1;
}

function normalizeDate_(value, zone) {
  if (value instanceof Date) return Utilities.formatDate(value, zone, 'yyyy-MM-dd');
  const parts = String(value).trim().match(/^([1-9]\d{3})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!parts) return null;
  const iso = parts[1] + '-' + parts[2].padStart(2, '0') + '-' + parts[3].padStart(2, '0');
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

function timestamp_(value) {
  return value instanceof Date ? value.toISOString() : String(value);
}

function deleted_(value) {
  return value === true || String(value).trim().toUpperCase() === 'TRUE';
}

// 連続した対象行だけをまとめて更新し、間の行の数式や既存値を保つ。
function contiguous_(changes) {
  const runs = [];
  changes.sort((a, b) => a.row - b.row);
  for (let i = 0; i < changes.length;) {
    const start = changes[i].row;
    const run = [];
    while (i < changes.length && changes[i].row === start + run.length) {
      run.push(changes[i++]);
    }
    runs.push(run);
  }
  return runs;
}

function writeRuns_(sheet, col, changes) {
  for (const run of contiguous_(changes)) {
    const values = run.map(change => change.values);
    sheet.getRange(run[0].row, col, values.length, values[0].length).setValues(values);
  }
}

function readYear_(book, year, migrateOnly) {
  const sheet = yearSheet_(book, year, false);
  const count = sheet ? sheet.getLastRow() - 1 : 0;
  if (!count) return { records: [], migratedCount: 0 };
  const rows = sheet.getRange(2, 1, count, YEAR_HEADER_.length).getValues();
  const zone = book.getSpreadsheetTimeZone();
  const now = new Date().toISOString();
  const ids = [], times = [], records = [];
  const live = new Set(), dates = new Map();
  rows.forEach((row, i) => {
    if (row[0] === '') return;
    if (row[7] === '') {
      row[7] = Utilities.getUuid();
      ids.push({ row: i + 2, values: [row[7]] });
    }
    if (row[8] === '') {
      row[8] = now;
      times.push({ row: i + 2, values: [now] });
    }
    if (deleted_(row[9])) return;
    const id = String(row[7]);
    require_(!live.has(id), 'CONFLICT');
    live.add(id);
    if (migrateOnly) return;
    const key = row[0] instanceof Date ? row[0].getTime() : row[0];
    if (!dates.has(key)) dates.set(key, normalizeDate_(row[0], zone));
    const date = dates.get(key);
    const detail = readDetail_(row.slice(1, 7));
    require_(date && Number(date.slice(0, 4)) === year &&
      ['payment', 'income'].includes(detail.method) &&
      Number.isFinite(detail.income) && Number.isFinite(detail.expense), 'SHEET_FORMAT');
    records.push({ id, date, ...detail, updated_at: timestamp_(row[8]) });
  });
  writeRuns_(sheet, 8, ids);
  writeRuns_(sheet, 9, times);
  return { records, migratedCount: ids.length };
}

// 年別シートの B～G とテンプレートの C～H は同じ構造。
function readDetail_(cells) {
  const [method, category, subcategory, memo, income, expense] = cells;
  const kind = String(method).trim();
  const amount = value => Number(String(value).replace(/[,¥￥]/g, ''));
  return {
    method: kind, category: String(category).trim(),
    subcategory: kind === 'income' ? '-' : String(subcategory).trim(),
    memo: String(memo), income: amount(income), expense: amount(expense)
  };
}

function validText_(value) {
  return typeof value === 'string' && value.length < 50000 && value.trim() !== '';
}

function normalizeDetail_(row, errorCode) {
  require_(row && (row.method === 'income' || row.method === 'payment'), errorCode);
  const { method, category, subcategory, memo = '', income = 0, expense = 0 } = row;
  const payment = method === 'payment';
  require_(validText_(category) && (!payment || validText_(subcategory)), errorCode);
  require_(typeof memo === 'string' && memo.length < 50000, errorCode);
  const amount = payment ? expense : income;
  require_(Number.isInteger(amount) && amount > 0 && amount < 1e15 &&
    (payment ? income : expense) === 0, errorCode);
  return {
    method, category: category.trim(), subcategory: payment ? subcategory.trim() : '-',
    memo, income, expense
  };
}

function buildRecord_(payload, id) {
  const detail = normalizeDetail_(payload, 'INVALID_RECORD');
  const date = payload.date;
  require_(typeof date === 'string' && normalizeDate_(date) === date, 'INVALID_RECORD');
  return { id, date, ...detail, updated_at: new Date().toISOString() };
}

function cellText_(value) {
  // 数式・数値・日付として解釈され得る入力を文字列のまま保存する。
  return /^\s*(?:[=+@'\d-]|true$|false$)/i.test(value) && value !== '-' ? "'" + value : value;
}

function detailCells_(record) {
  return [record.method, cellText_(record.category), cellText_(record.subcategory),
    cellText_(record.memo), record.income, record.expense];
}

function adminCell_(value) {
  return typeof value === 'string' && /^[=']/.test(value) ? "'" + value : value;
}

function recordCells_(record, zone) {
  const date = Utilities.parseDate(record.date, zone, 'yyyy-MM-dd');
  return [date, ...detailCells_(record), adminCell_(record.id), record.updated_at, ''];
}

function appendPlan_(sheet, values) {
  return { sheet, start: reserveRows_(sheet, values.length), values };
}

function deletionPlans_(sheet, rows, time) {
  return contiguous_(rows).map(previous => ({
    sheet, start: previous[0].row, previous, values: previous.map(() => [time, true])
  }));
}

// 複数の Range にまたがる操作に対して Sheets にはトランザクションがない。
// 途中で失敗した場合、今回の ID・更新時刻が残っている行だけを対象に、
// 追記分は論理削除、削除分は管理列を元に戻す。A～G は消去しない。
function commitPlans_(plans) {
  const applied = [];
  try {
    for (const plan of plans) {
      const { sheet, start, values, previous } = plan;
      sheet.getRange(start, previous ? 9 : 1, values.length, values[0].length).setValues(values);
      applied.push(plan);
      if (plans.length > 1 && !previous) SpreadsheetApp.flush();
    }
    if (plans.length > 1) SpreadsheetApp.flush();
  } catch (error) {
    for (const { sheet, start, values, previous } of applied.reverse()) {
      try {
        const restore = [];
        const admin = sheet.getRange(start, 8, values.length, 2).getValues();
        admin.forEach(([id, time], i) => {
          const expectedId = previous ? previous[i].id : values[i][7];
          const expectedTime = previous ? values[i][0] : values[i][8];
          if (String(id) !== expectedId || timestamp_(time) !== expectedTime) return;
          const data = previous ? [previous[i].time, previous[i].deleted] : [time, true];
          restore.push({ row: start + i, values: data.map(adminCell_) });
        });
        writeRuns_(sheet, 9, restore);
      } catch (rollbackError) {
        console.error('管理列の復旧に失敗しました。シートの状態を確認してください。');
      }
    }
    throw error;
  }
}

function createRecords_(book, payloads) {
  require_(Array.isArray(payloads) && payloads.length, 'INVALID_REQUEST');
  const records = payloads.map(row => buildRecord_(row, Utilities.getUuid()));
  const batches = new Map();
  const zone = book.getSpreadsheetTimeZone();
  for (const record of records) {
    const year = Number(record.date.slice(0, 4));
    if (!batches.has(year)) batches.set(year, []);
    batches.get(year).push(recordCells_(record, zone));
  }
  // 全件の検証と書き込み範囲の確保が完了してから、年単位で一括書き込み。
  const writes = [];
  for (const [year, values] of batches) {
    writes.push(appendPlan_(yearSheet_(book, year, true), values));
  }
  commitPlans_(writes);
  return records;
}

function indexLiveRows_(sheet) {
  const live = new Map();
  const size = sheet ? sheet.getLastRow() - 1 : 0;
  if (!size) return live;
  sheet.getRange(2, 8, size, 3).getValues().forEach(([id, time, deleted], i) => {
    if (id === '' || deleted_(deleted)) return;
    require_(!live.has(String(id)), 'CONFLICT');
    live.set(String(id), { id: String(id), row: i + 2, time: timestamp_(time), deleted });
  });
  return live;
}

function findRow_(live, item) {
  const target = live.get(item.id);
  require_(target, 'NOT_FOUND');
  if (item.expectedUpdatedAt != null) require_(target.time === item.expectedUpdatedAt, 'CONFLICT');
  return target;
}

function updateRecord_(book, payload) {
  const record = buildRecord_(payload, payload.id);
  const source = yearSheet_(book, payload.oldYear, false);
  const target = findRow_(indexLiveRows_(source), payload);
  const year = Number(record.date.slice(0, 4));
  const cells = recordCells_(record, book.getSpreadsheetTimeZone());
  if (year === payload.oldYear) {
    source.getRange(target.row, 1, 1, cells.length).setValues([cells]);
  } else {
    const destination = yearSheet_(book, year, true);
    // 過去に同じ年に存在した削除済みの ID は競合としない。
    require_(!indexLiveRows_(destination).has(record.id), 'CONFLICT');
    commitPlans_([
      appendPlan_(destination, [cells]),
      ...deletionPlans_(source, [target], record.updated_at)
    ]);
  }
  return record;
}

function deleteRecords_(book, items) {
  require_(Array.isArray(items) && items.length, 'INVALID_REQUEST');
  const batches = new Map();
  const deletedIds = new Set();
  const now = new Date().toISOString();
  for (const item of items) {
    require_(item && validText_(item.id), 'INVALID_REQUEST');
    if (!batches.has(item.year)) {
      const sheet = yearSheet_(book, item.year, false);
      batches.set(item.year, { sheet, live: indexLiveRows_(sheet), changes: [] });
    }
    const batch = batches.get(item.year);
    const row = findRow_(batch.live, item);
    require_(!deletedIds.has(item.id), 'CONFLICT');
    batch.changes.push(row);
    deletedIds.add(item.id);
  }
  const plans = [];
  for (const batch of batches.values()) plans.push(...deletionPlans_(batch.sheet, batch.changes, now));
  commitPlans_(plans);
  return Array.from(deletedIds);
}

function templateSheet_(book) {
  return table_(book, 'テンプレート', TEMPLATE_HEADER_, true);
}

function readTemplates_(book) {
  const sheet = templateSheet_(book);
  const count = sheet.getLastRow() - 1;
  if (!count) return [];
  const rows = sheet.getRange(2, 1, count, TEMPLATE_HEADER_.length).getValues();
  return rows.filter(row => String(row[0]).trim()).map(row => {
    const groupName = String(row[0]).trim();
    const enabled = row[1] === '' || String(row[1]).trim().toUpperCase() === 'TRUE';
    const defaultDay = row[8] === '' ? null : Number(row[8]);
    const detail = readDetail_(row.slice(2, 8));
    if (enabled) {
      normalizeDetail_(detail, 'INVALID_TEMPLATE');
      checkDay_(defaultDay);
    }
    return { groupName, enabled, ...detail, defaultDay };
  });
}

function checkDay_(day) {
  require_(day === null || (Number.isInteger(day) && day >= 1 && day <= 31), 'INVALID_TEMPLATE');
}

function appendTemplate_(book, payload) {
  const detail = normalizeDetail_(payload, 'INVALID_TEMPLATE');
  require_(validText_(payload.groupName), 'INVALID_TEMPLATE');
  const groupName = payload.groupName.trim();
  const defaultDay = payload.defaultDay == null || payload.defaultDay === '' ? null : payload.defaultDay;
  checkDay_(defaultDay);
  const templates = readTemplates_(book);
  const sheet = templateSheet_(book);
  const values = [cellText_(groupName), true, ...detailCells_(detail), defaultDay || ''];
  sheet.getRange(reserveRows_(sheet, 1), 1, 1, values.length).setValues([values]);
  templates.push({ groupName, enabled: true, ...detail, defaultDay });
  return templates;
}
