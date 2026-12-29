import { escapeHtml, yen } from './format.js';

const TURN = 2 * Math.PI;

// 真上から時計回り。外半径118、内半径62、ラベルは半径90の位置に置く。
function point(radius, angle) {
  const x = 120 + radius * Math.sin(angle);
  const y = 120 - radius * Math.cos(angle);
  return [x.toFixed(3), y.toFixed(3)];
}

function ringSegment(start, end, color, fullCircle) {
  if (fullCircle) {
    // 始点と終点が一致すると円弧が消えるので単一項目は円で描く。
    return `<circle cx="120" cy="120" r="90" fill="none" stroke="${color}" stroke-width="56"/>`;
  }
  // 100%に近い区画でも端点の丸めで消えないよう各円弧を二分する。
  const mid = (start + end) / 2;
  const path = `M${point(118, start)} A118 118 0 0 1 ${point(118, mid)} 118 118 0 0 1 ${point(118, end)}
    L${point(62, end)} A62 62 0 0 0 ${point(62, mid)} 62 62 0 0 0 ${point(62, start)} Z`;
  const gap = Math.min(0.65, 16 * (end - start));
  return `<path d="${path}" fill="${color}" stroke="white" stroke-width="${gap}"/>`;
}

// 全角・半角の概算幅を使い、文字の途中で切らずに省略する。
function shortLabel(name, limit) {
  let width = 0;
  let prefix = '';
  for (const letter of name) {
    width += letter.codePointAt(0) < 128 ? 0.6 : 1;
    if (width > limit) return prefix.trimEnd() + '...';
    if (width <= limit - 0.9) prefix += letter;
  }
  return name;
}

export function svgDonut(parts, title, total, chartTotal = total) {
  let consumed = 0;
  const positiveCount = parts.filter(p => p.amount > 0).length;
  const segments = parts.map(({ name, amount, color }, index) => {
    if (amount <= 0) return '';
    const start = TURN * consumed / chartTotal;
    consumed += amount;
    const end = TURN * consumed / chartTotal;
    const ratio = amount / chartTotal;
    const [x, y] = point(90, (start + end) / 2);
    const label = ratio >= 0.08
      ? `<text x="${x}" y="${y}" dy=".35em" class="donut-label">${escapeHtml(shortLabel(name, Math.min(4.1, ratio * 40)))}</text>`
      : '';
    const description = `${escapeHtml(name)} ${yen(amount)}`;
    return `<g role="button" tabindex="0" data-part="${index}" aria-label="${description}">
        <title>${description}</title>
        ${ringSegment(start, end, escapeHtml(color), positiveCount === 1)}
        ${label}
      </g>`;
  }).join('');

  const amount = yen(total);
  const size = Math.min(18, 182 / amount.length);
  return `<svg class="analysis-donut" viewBox="0 0 240 240" role="group"
      aria-label="${escapeHtml(title)} ${amount}" text-anchor="middle">
    ${segments || ringSegment(0, TURN, 'var(--line)', true)}
    <text x="120" y="115" font-size="15">${escapeHtml(title)}</text>
    <text x="120" y="137" font-size="${size}" font-weight="700">${amount}</text>
  </svg>`;
}
