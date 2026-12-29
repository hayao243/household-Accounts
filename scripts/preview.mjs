import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { today } from '../docs/js/utils/date.js';

const { values } = parseArgs({ options: { demo: { type: 'boolean' }, port: { type: 'string' } } });
const port = Number(values.port ?? (values.demo ? 4174 : 4173));
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port にポート番号を指定してください。');
const host = '127.0.0.1';
const base = values.demo ? '/demo/' : '/';
const docs = await realpath(new URL('../docs/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png'
};

// --demo の場合だけ実際の GAS 関数をテスト用のメモリ上のシートで実行する。
async function demoSheets() {
  const { sandbox } = await import('../tests/support/sheets.mjs');
  const db = sandbox();
  db.addSheet('カテゴリ', [
    ['支出カテゴリ', '内訳', '', '収入カテゴリ', '内訳'],
    ['食費', '食料品', '', '給料', '*'], ['食費', '外食', '', 'ボーナス', '*'],
    ['食費', 'カフェ', '', 'その他', '*'], ['Daily & Special goods', '日用品'],
    ['交際費', '贈り物'], ['交際費', '会食'], ['趣味', '映画'], ['趣味', '旅行'],
    ['教育・教養', '書籍'], ['交通', '電車'], ['交通', 'バス'],
    ['Lifeline', '電気'], ['Lifeline', 'インターネット'], ['住まい', '家賃']
  ]);
  db.context.migrateMissingIds();
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = offset => today(new Date(year, month, now.getDate() + offset));
  const payment = (category, subcategory, expense, memo = '') =>
    ({ method: 'payment', category, subcategory, expense, memo, income: 0 });
  const income = amount => ({ method: 'income', category: '給料', subcategory: '-', income: amount, expense: 0 });
  const fixed = [payment('住まい', '家賃', 58000), payment('Lifeline', 'インターネット', 4400)];
  const trip = [payment('交通', '電車', 320), payment('食費', '外食', 980)];
  const recent = [
    [0, '食費', '食料品', 2340], [0, '趣味', '映画', 1900, 'レイトショー'], [0, '交通', '電車', 380],
    [-1, '交際費', '贈り物', 3200, '誕生日の花束'], [-1, '食費', 'カフェ', 540],
    [-2, '教育・教養', '書籍', 1980], [-2, '食費', '外食', 1250, 'ランチ'],
    [-3, 'Daily & Special goods', '日用品', 4260], [-4, '食費', '食料品', 5640],
    [-5, 'Lifeline', '電気', 8280], [-6, '趣味', '旅行', 13800], [-7, '交通', 'バス', 460],
    [-9, '食費', '外食', 4150], [-11, '交際費', '会食', 12500], [-14, '食費', '食料品', 3780],
    [-18, '交通', '電車', 6890], [-21, '食費', '食料品', 6250]
  ];
  const records = recent.map(([offset, ...args]) => ({ date: day(offset), ...payment(...args) }));
  for (const m of [month, month - 1, month - 12]) {
    const date = today(new Date(year, m, 1));
    for (const item of [...fixed, income(248000)]) records.push({ date, ...item });
  }
  db.call('createRecordsBatch', { records });
  for (const row of fixed) db.call('appendTemplateRow', { groupName: '毎月の固定費', defaultDay: 1, ...row });
  for (const row of trip) db.call('appendTemplateRow', { groupName: 'お出かけ', ...row });
  return db.context;
}

// この関数だけをデモ用 HTML に挿入する。配信元の docs/ は編集しない。
function installDemo() {
  window.__HOUSEHOLD_DEMO__ = true;
  document.title = '家計簿（デモ）';
  window.google = { script: {
    get run() {
      return {
        withSuccessHandler(fn) { this.success = fn; return this; },
        withFailureHandler(fn) { this.failure = fn; return this; },
        runAction(action, payload) {
          fetch('/demo/rpc', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, payload })
          }).then(res => res.json()).then(this.success, this.failure);
        }
      };
    }
  } };
}

const demo = values.demo ? await demoSheets() : null;
const server = createServer(async (request, response) => {
  const authority = host + ':' + server.address().port;
  function send(status, body = '', type = 'text/plain; charset=utf-8') {
    response.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'"
    });
    response.end(body);
  }

  if (request.headers.host !== authority) return send(403);
  const path = request.url.split('?')[0];
  try {
    if (demo && path === '/demo/rpc') {
      if (request.method !== 'POST' || request.headers.origin !== 'http://' + authority ||
          request.headers['content-type'] !== 'application/json') return send(403);
      let raw = '';
      request.setEncoding('utf8');
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 512000) return send(413);
      }
      const { action, payload } = JSON.parse(raw);
      if (typeof action !== 'string') return send(400);
      if (!action.startsWith('get')) await sleep(200);
      return send(200, JSON.stringify(demo.runAction(action, payload)), 'application/json');
    }
    if (!['GET', 'HEAD'].includes(request.method)) return send(405);
    if (demo && (path === '/' || path === '/demo')) {
      response.setHeader('Location', base);
      return send(302);
    }
    if (!path.startsWith(base)) return send(404);
    const name = path.slice(base.length) || 'index.html';
    const mime = types[extname(name)];
    if (!mime || !/^(?:[\w-]+\/)*[\w-]+\.\w+$/.test(name) || (demo && name === 'sw.js')) return send(404);
    const file = await realpath(join(docs, name));
    if (!file.startsWith(docs + sep)) return send(404);
    let body = await readFile(file);
    if (demo && name === 'index.html') {
      body = body.toString().replace('<script type="module"', () =>
        `<script>(${installDemo})();</script>\n  <script type="module"`);
    }
    send(200, body, mime);
  } catch (error) {
    send(error.code === 'ENOENT' ? 404 : 400);
  }
});

server.on('error', async error => {
  if (error.code !== 'EADDRINUSE') throw error;
  const url = `http://${host}:${port}${base}`;
  if (demo) {
    try {
      const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(2000)});
      if (response.ok && (await response.text()).includes('window.__HOUSEHOLD_DEMO__ = true')) {
        console.log('デモはすでに起動しています。' + url);
        return;
      }
    } catch { /* Another service may be listening on this port. */ }
  }
  console.error(`ポート ${port} は使用中です。--port で別の番号を指定してください。`);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log(`http://${host}:${server.address().port}${base}`);
  if (demo) console.log('デモ用の架空データです。サーバー終了時にメモリ上のシートは消えます。');
});
