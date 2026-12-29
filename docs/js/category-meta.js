// カテゴリ名はシートから取得する。ここでは表示用の色と図柄だけを定義。
const themes = new Map([
  ['食費', ['#D9383A','category']],
  ['Daily & Special goods', ['#5BB775','brush']],
  ['交際費', ['#4262C8','messages']],
  ['趣味', ['#DE8C1E','music']],
  ['教育・教養', ['#9B6342','cap']],
  ['交通', ['#9044D4','train']],
  ['Lifeline', ['#F2C200','bulb']],
  ['住まい', ['#84C419','house']],
  ['investment', ['#43565F','bars']],
  ['税金', ['#E5CE4B','receipt']],
  ['Fashion & Beauty', ['#48A068','shirt']],
  ['Health & Medical', ['#E85C84','hospital']],
  ['保険', ['#E97CA0','cross']],
  ['クルマ', ['#2E7CC9','car']],
  ['Other for myself', ['#607D8B','person']],
  ['Other for others', ['#78909C','gift']]
]);

const paths = {
  copy: 'M8 8h12v14H8zM4 17H3V2h12v2',
  back: 'M20 12H4m7-7-7 7 7 7',
  'chevron-left': 'm14.5 6-6 6 6 6',
  'chevron-right': 'm9.5 6 6 6-6 6',
  'chevron-down': 'm6 9 6 6 6-6',
  plus: 'M12 4v16M4 12h16',
  check: 'm4 12 5 5L20 6',
  close: 'M5 5l14 14M5 19 19 5',
  menu: 'M3 6h18M3 12h18M3 18h18',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  filter: 'M3 6h3m4 0h11M7 3v6m-4 3h11m4 0h3m-5-3v6M3 18h5m4 0h9m-11-3v6',
  refresh: 'M20 10a8.2 8.2 0 1 0-.8 6M20 4v6h-6',
  trash: 'M3.5 6h17M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
  history: 'M5 4.5h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2v-13q0-2 2-2ZM7 2v4m10-4v4M3 9h18M7 13h.2m3.8 0h6M7 17h.2m3.8 0h6',
  analysis: 'M10 2.3A9.8 9.8 0 1 0 21.7 14h-5.2A4.9 4.9 0 1 1 10 7.5ZM14 2.3a10 10 0 0 1 7.7 7.7h-5.2A5 5 0 0 0 14 7.5ZM5 19l3-3',
  memo: 'M8 5H5v16h14V5h-3M9 3h6v4H9zm-1 9h8m-8 4h6',
  backspace: 'M8 5h13v14H8l-6-7Zm3 4 6 6m0-6-6 6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  link: 'm10 13 4-4m-1-3 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-5 0m-1 4-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 5 0',
  lock: 'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
  eye: 'M2 12Q12-3 22 12 12 27 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  offline: 'M2 8q1-1 3-2m4-1q7-1 13 3M5 12q6-5 14 0M9 16q3-2 6 0m-3 3v.1M3 3l18 18',
  yen: 'M5 4l7 9 7-9M6 12h12M6 16h12m-6-3v7',
  brush: 'M3 21 19 5m-5 2 3 3m-5-1 3 3m1-7 3 3m-1-5 3 3M4 21l6-6',
  gift: 'M4 11h16v10H4Zm-1-4h18v4H3Zm9 0v14m0-14C4 7 5 2 8 2q3 0 4 5c8 0 7-5 4-5q-3 0-4 5',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21q0-8 8-8t8 8Z',
  tag: 'M3 3h9l10 10-9 9L3 12Zm5 5h.1'
};

const solids = {
  edit: 'M3 17 16 4l4 4L7 21H3Zm14-14 1-1q1-1 2 0l2 2q1 1 0 2l-1 1Z',
  category: 'M3 2h1.4l.5 6h1l.4-6h1.4L8 8h1l.6-6H11v7q0 3-2.8 3.5V22H5.7v-9.5Q3 12 3 9Zm15 12h-4C14 8 16 2 20 2h1v20h-3Z',
  messages: 'M2 3h16v12H6l-4 4Zm7 14h11V7h2v15l-5-3H9Z',
  music: 'M11 2q9 2 9 8l-1 2q0-4-5-5v10a5 4.5 0 1 1-3-4.2Z',
  cap: 'M1 9 12 3l11 6-11 6Zm4 4 7 4 7-4v4l-7 4-7-4Zm16-3h2v7h-2Z',
  train: 'M4 6Q4 2 12 2t8 4v10q0 3-4 3l3 3h-3l-2-2h-4l-2 2H5l3-3q-4 0-4-3Zm2 0v6h5V6Zm7 0v6h5V6Zm-4 9.5a1.4 1.4 0 1 0-2.8 0 1.4 1.4 0 0 0 2.8 0Zm9 0a1.4 1.4 0 1 0-2.8 0 1.4 1.4 0 0 0 2.8 0Z',
  bulb: 'M9 18q0-2-2-4a6.5 6.5 0 1 1 10 0q-2 2-2 4ZM9 19h6v2l-2 1h-2l-2-1ZM1 9h3v2H1Zm19 0h3v2h-3ZM3 3l1-1 2 2-1 1ZM18 4l2-2 1 1-2 2Z',
  house: 'M1 12 12 2l11 10h-3v9h-6v-7h-4v7H4v-9Z',
  bars: 'M3 3h18v18H3Zm4 8v7h2v-7Zm4-5v12h2V6Zm4 8v4h2v-4Z',
  receipt: 'M4 2l2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2v20l-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2Zm3 5v2h10V7Zm0 4v2h10v-2Zm0 4v2h7v-2Z',
  shirt: 'M1 8 7 3h2q3 5 6 0h2l6 5-3 4-3-2v11H7V10l-3 2Z',
  hospital: 'M2 21V9h5V2h10v7h5v12h-8v-5h-4v5ZM11 4v2H9v2h2v2h2V8h2V6h-2V4ZM5 12v2h2v-2Zm12 0v2h2v-2Z',
  cross: 'M8 2h8v6h6v8h-6v6H8v-6H2V8h6Z',
  car: 'M2 11 5 4h14l3 7v9h-3v-2H5v2H2Zm3-1h14l-2-4H7Zm3 4a1.5 1.5 0 1 0-3 0 1.5 1.5 0 1 0 3 0Zm11 0a1.5 1.5 0 1 0-3 0 1.5 1.5 0 1 0 3 0Z'
};

export function icon(name, size = 24) {
  const solid = Object.hasOwn(solids, name);
  const attr = solid ? 'fill="currentColor" fill-rule="evenodd"' :
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" ${attr}><path d="${solid ? solids[name] : paths[name] || paths.tag}"/></svg>`;
}

function theme(category, method) {
  return method === 'income' ? ['#2E9E44','yen'] : themes.get(category) || ['#607D8B','tag'];
}

export function categoryColor(category, method) {
  return theme(category, method)[0];
}

export function categoryIcon(category, method, size = 24) {
  const [color, name] = theme(category, method);
  return icon(name, size).replace('<svg ', `<svg color="${color}" `);
}
