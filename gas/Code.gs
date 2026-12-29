// google.script.run から呼べるのは、下記の公開関数だけに限定する。
// 補助関数の末尾の _ は Apps Script の非公開指定。
function doGet() {
  if (!isOwner_()) {
    return HtmlService.createHtmlOutput('所有者の Google アカウントでログインし、初回設定を確認してください。');
  }
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('家計簿')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function doPost(e) {
  let response;
  try {
    const request = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    response = token && token.trim() && request && request.token === token
      ? executeAction_(request.action, request.payload)
      : { ok: false, error: 'UNAUTHORIZED' };
  } catch (error) {
    response = { ok: false, error: 'INVALID_REQUEST' };
  }
  return ContentService.createTextOutput(JSON.stringify(response))
    .setMimeType(ContentService.MimeType.JSON);
}

function runAction(action, payload) {
  if (!isOwner_()) return { ok: false, error: 'UNAUTHORIZED' };
  return executeAction_(action, payload);
}

// ウェブアプリを「自分として実行」すると、匿名のリクエストでも
// getEffectiveUser() はデプロイした本人になる。必ずアクセス者も照合する。
function isOwner_() {
  const email = Session.getActiveUser().getEmail();
  return Boolean(email && email === Session.getEffectiveUser().getEmail()
    && email === PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL'));
}

// 初回のみ、所有者がスクリプトエディタから実行する。
// 紐づけ型でも Web アプリ実行中はアクティブなシートを参照できないため、
// エディタで取得した親ファイルの ID をスクリプトプロパティに記録する。
function migrateMissingIds() {
  const email = Session.getActiveUser().getEmail();
  const props = PropertiesService.getScriptProperties();
  const owner = props.getProperty('OWNER_EMAIL');
  if (!email || email !== Session.getEffectiveUser().getEmail() || (owner && email !== owner)) {
    throw new Error('UNAUTHORIZED');
  }
  const bound = SpreadsheetApp.getActiveSpreadsheet();
  const book = bound || openBook_();
  const bookOwner = book.getOwner();
  if (!bookOwner || bookOwner.getEmail() !== email) throw new Error('UNAUTHORIZED');
  if (bound) props.setProperty('BOUND_SHEET_ID', bound.getId());
  props.setProperty('OWNER_EMAIL', email);
  const result = executeAction_('migrateMissingIds', {});
  if (!result.ok) throw new Error(result.error);
  console.log('採番件数 ' + result.data.migratedCount);
  return result.data;
}

class LedgerError_ extends Error {}

function require_(condition, code) {
  if (!condition) throw new LedgerError_(code);
}

function executeAction_(action, payload) {
  try {
    require_(payload == null || (typeof payload === 'object' && !Array.isArray(payload)), 'INVALID_REQUEST');
    // 読み取り時にも管理列の補完やテンプレートシートの生成が起きる。
    const lock = LockService.getScriptLock();
    require_(lock.tryLock(20000), 'BUSY');
    try {
      const data = dispatch_(openBook_(), action, payload || {});
      return { ok: true, data };
    } finally {
      try {
        SpreadsheetApp.flush();
      } finally {
        lock.releaseLock();
      }
    }
  } catch (error) {
    // スプレッドシート ID やセル内容を含み得る例外を公開 API に流さない。
    return { ok: false, error: error instanceof LedgerError_ ? error.message : 'SERVER_ERROR' };
  }
}

function dispatch_(book, action, payload) {
  switch (action) {
    case 'getBootstrap': {
      const data = {
        categories: readCategories_(book),
        availableYears: listYears_(book),
        records: readYear_(book, payload.year).records,
        templates: [],
        serverTime: new Date().toISOString()
      };
      // 手編集途中のテンプレートがあっても履歴・分析は利用できるようにする。
      try {
        data.templates = readTemplates_(book);
      } catch (error) {
        if (!(error instanceof LedgerError_)) throw error;
        data.templateError = error.message;
      }
      return data;
    }
    case 'getYearData':
      return { year: checkYear_(payload.year), records: readYear_(book, payload.year).records };
    case 'getTemplates':
      return { templates: readTemplates_(book) };
    case 'createRecord':
      return { record: createRecords_(book, [payload])[0] };
    case 'createRecordsBatch':
      return { records: createRecords_(book, payload.records) };
    case 'updateRecord':
      return { record: updateRecord_(book, payload) };
    case 'deleteRecords':
      return { deletedIds: deleteRecords_(book, payload.items) };
    case 'appendTemplateRow':
      return { templates: appendTemplate_(book, payload) };
    case 'migrateMissingIds':
      return { migratedCount: listYears_(book).reduce((total, year) =>
        total + readYear_(book, year, true).migratedCount, 0) };
    default:
      throw new LedgerError_('UNKNOWN_ACTION');
  }
}
