// 途中で小数を丸めないように分数で計算し、最後に 1 円単位で四捨五入する。
export function calculateYen(expression) {
  if (typeof expression !== 'string' || expression.length > 128) {
    throw new Error('計算式が長すぎます');
  }
  const source = expression.replaceAll('×', '*').replaceAll('÷', '/')
    .replaceAll('−', '-').replaceAll('＋', '+');
  const number = /(?:\d+(?:\.\d*)?|\.\d+)/y;
  let pos = 0;

  function readNumber() {
    number.lastIndex = pos;
    const token = number.exec(source)?.[0];
    if (!token) throw new Error('計算式を確認してください');
    pos += token.length;
    const [whole, fraction = ''] = token.split('.');
    return [BigInt(whole + fraction), 10n ** BigInt(fraction.length)];
  }

  function readProduct() {
    let [n, d] = readNumber();
    while (source[pos] === '*' || source[pos] === '/') {
      const divide = source[pos++] === '/';
      const [a, b] = readNumber();
      if (divide && !a) throw new Error('0で割ることはできません');
      n *= divide ? b : a;
      d *= divide ? a : b;
    }
    return [n, d];
  }

  let [n, d] = readProduct();
  while (pos < source.length) {
    const op = source[pos++];
    if (op !== '+' && op !== '-') throw new Error('計算式を確認してください');
    const [a, b] = readProduct();
    n = n * b + (op === '+' ? a : -a) * d;
    d *= b;
  }
  const yen = (n + d / 2n) / d;
  if (yen < 1n) throw new Error('1円以上の金額を入力してください');
  if (yen > 999999999999999n) throw new Error('金額は15桁以内で入力してください');
  return Number(yen);
}

export function appendKey(expression, key) {
  if (expression.length >= 128) return expression;
  const operator = /[＋−×÷]$/;
  if (operator.test(key)) {
    if (!expression) return '';
    return expression.replace(operator, '') + key;
  }
  const operand = expression.split(/[＋−×÷]/).pop();
  if (key === '.') {
    if (operand.includes('.')) return expression;
    return expression + (operand ? '.' : '0.');
  }
  if (!/^([0-9]|00)$/.test(key)) return expression;
  const digits = (operand + key).replace(/^0+(?=\d)/, '');
  const next = expression.slice(0, expression.length - operand.length) + digits;
  return next.length <= 128 ? next : expression;
}
