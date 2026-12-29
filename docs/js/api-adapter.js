export function isGas() {
  return Boolean(globalThis.google?.script?.run);
}

export function validEndpoint(url) {
  return /^https:\/\/script\.google\.com\/(?:a\/[\w.-]+\/)?macros\/s\/[\w-]+\/exec$/.test(url);
}

const messages = {
  UNAUTHORIZED: '認証できません。アカウントまたはAPIトークンを確認してください。',
  NOT_CONFIGURED: 'GASのエディタで migrateMissingIds を実行してください。',
  CATEGORY_SHEET_MISSING: '「カテゴリ」シートが見つかりません。',
  INVALID_REQUEST: 'リクエストの内容を確認してください。',
  INVALID_RECORD: '明細の日付・カテゴリ・金額を確認してください。',
  INVALID_YEAR: '年は4桁で指定してください。',
  INVALID_TEMPLATE: 'テンプレートの内容を確認してください。',
  SHEET_FORMAT: 'シートの見出しやデータ形式を確認してください。',
  NOT_FOUND: '明細が見つかりません。再同期してください。',
  CONFLICT: '明細に変更があります。再同期してください。',
  BUSY: '他の処理が進行中です。少し待って再試行してください。',
  SERVER_ERROR: 'GASでエラーが発生しました。実行履歴と権限を確認してください。',
  UNKNOWN_ACTION: 'GASのデプロイを更新してください。',
  NETWORK: '接続できません。通信状態とGASの公開設定を確認してください。',
  RESPONSE: 'GASの応答が不正です。URLと公開設定を確認してください。',
  CONFIG: '接続設定を確認してください。'
};

function failure(code) {
  return Object.assign(new Error(messages[code] || messages.SERVER_ERROR), {code});
}

export async function request(action, payload = {}, config) {
  let response;
  if (isGas()) {
    response = await new Promise((resolve, reject) => {
      globalThis.google.script.run.withSuccessHandler(resolve)
        .withFailureHandler(() => reject(failure('SERVER_ERROR'))).runAction(action, payload);
    });
  } else {
    if (!validEndpoint(config?.url) || !config.token) throw failure('CONFIG');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const result = await fetch(config.url, {
        method: 'POST', credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({token: config.token, action, payload}),
        signal: controller.signal
      });
      if (!result.ok) throw failure('RESPONSE');
      response = await result.json();
    } catch (err) {
      throw failure(err instanceof SyntaxError || err.code === 'RESPONSE' ? 'RESPONSE' : 'NETWORK');
    } finally {
      clearTimeout(timer);
    }
  }
  if (response?.ok !== true || !response.data) throw failure(response?.error || 'RESPONSE');
  return response.data;
}
