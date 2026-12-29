const symbols = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => symbols[c]);
}

const numbers = new Intl.NumberFormat('ja-JP');
export function yen(amount) {
  return '¥ ' + numbers.format(amount);
}

export function csv(records) {
  const header = ['日付','方法','カテゴリ','カテゴリの内訳','メモ','収入','支出'];
  const rows = records.map(r => [r.date, r.method, r.category, r.subcategory, r.memo, r.income, r.expense]);
  function cell(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && (/^\s*[=+@\-＝＋＠－]/.test(text) || /^[\t\r\n]/.test(text)) && text !== '-') {
      text = "'" + text;
    }
    return '"' + text.replace(/"/g, '""') + '"';
  }
  return '\uFEFF' + [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
