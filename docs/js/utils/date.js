export function pad(value) {
  return String(value).padStart(2, '0');
}

export function today(now = new Date()) {
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function shiftMonth(year, month, offset) {
  const next = new Date(year, month - 1 + offset, 1);
  return {year: next.getFullYear(), month: next.getMonth() + 1};
}

export function weekday(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).getDay();
}

export function yearOf(record) {
  return Number(record.date.slice(0, 4));
}
