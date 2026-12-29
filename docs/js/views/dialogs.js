import { icon } from '../category-meta.js';
import { escapeHtml } from '../utils/format.js';
import { validEndpoint } from '../api-adapter.js';

const modal = document.getElementById('modal');
let toastTimer;

export function notify(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

export function panel(title, content, submit, options = {}) {
  const {symbol, cancel} = options;
  modal.innerHTML = `<form>
    <header>
      ${symbol ? '<span class="brand">' + icon(symbol, 21) + '</span>' : ''}
      <h2 id="modal-title">${escapeHtml(title)}</h2>
      <button type="button" class="icon-btn" aria-label="閉じる" data-close>${icon('close',21)}</button>
    </header>
    ${content}
    <p class="error" role="alert"></p>
  </form>`;
  const form = modal.querySelector('form');
  let waiting = false;
  function close() {
    if (waiting) return;
    modal.close();
    cancel?.();
  }
  modal.oncancel = event => { event.preventDefault(); close(); };
  modal.onclick = event => {
    if (event.target === modal || event.target.closest('[data-close]')) close();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (waiting) return;
    const values = Object.fromEntries(new FormData(form));
    const button = event.submitter;
    const label = button?.textContent;
    const error = form.querySelector('.error');
    error.textContent = '';
    waiting = true;
    if (button) {
      button.disabled = true;
      if (options.busy) button.textContent = options.busy;
    }
    try {
      await submit(values, button);
      modal.close();
      modal.replaceChildren();
    } catch (err) {
      waiting = false;
      error.textContent = err.message;
      if (button) {
        button.disabled = false;
        button.textContent = label;
      }
    }
  };
  modal.showModal();
  modal.tabIndex = -1;
  modal.focus({preventScroll: true});
  return form;
}

export function confirmAction(message) {
  const deletion = message.includes('削除');
  return new Promise(resolve => panel('確認', `
    <p>${escapeHtml(message)}</p>
    <div class="actions">
      <button type="button" data-close>キャンセル</button>
      <button class="primary ${deletion ? 'danger' : ''}">${deletion ? '削除する' : '登録する'}</button>
    </div>`, () => resolve(true), {cancel: () => resolve(false)}));
}

export function connection(config, connect, disconnect) {
  const form = panel('接続設定', `
    <p>Google スプレッドシートの家計簿に接続します。</p>
    <label>GAS WebアプリURL
      <input type="url" name="url" required inputmode="url" spellcheck="false" autocomplete="off" autocapitalize="none"
        placeholder="https://script.google.com/…" value="${escapeHtml(config?.url)}">
    </label>
    <label for="token">APIトークン</label>
    <div class="secret">
      <input id="token" name="token" required type="password" spellcheck="false" autocomplete="off"
        placeholder="GASで設定した合言葉" value="${escapeHtml(config?.token)}">
      <button class="icon-btn" type="button" aria-label="トークンを表示" aria-pressed="false">${icon('eye',20)}</button>
    </div>
    <p class="hint">${icon('lock',16)}接続情報と明細はこのブラウザに保存されます。自分専用の端末でお使いください。</p>
    <div class="actions">
      ${config ? '<button type="button" data-forget>接続を解除</button>' : ''}
      <button class="primary">接続して保存</button>
    </div>`,
  async ({url, token}) => {
    if (!validEndpoint(url.trim())) throw new Error('末尾が /exec のGAS WebアプリURLを入力してください。');
    if (!token.trim()) throw new Error('APIトークンを入力してください。');
    form.querySelector('[data-forget]')?.setAttribute('disabled','');
    try { await connect({url: url.trim(), token: token.trim()}); }
    finally { form.querySelector('[data-forget]')?.removeAttribute('disabled'); }
  }, {symbol: 'link', busy: '接続中…'});
  const eye = form.querySelector('.secret button');
  eye.onclick = () => {
    const field = form.elements.token;
    field.type = field.type === 'password' ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(field.type === 'text'));
  };
  if (config) form.querySelector('[data-forget]').onclick = () => {
    modal.close();
    disconnect();
  };
}

export function menu(options) {
  const form = panel('メニュー', options.map(([name,title], i) => `
    <button type="button" class="menu-row" data-action="${i}">${icon(name,21)}${title}${icon('chevron-right',17)}</button>
  `).join(''), () => {});
  form.addEventListener('click', e => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    modal.close();
    options[target.dataset.action][2]();
  });
}
