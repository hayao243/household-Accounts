import { yearOf } from './utils/date.js';

// Local storage may be blocked in an embedded frame or full on older devices.
export function storageFor(scope, warn) {
  const prefix = 'ledger:v1:' + scope + ':';
  let warned = false;
  function access(task) {
    try { return task(localStorage); }
    catch {
      if (!warned) warn('端末に保存できません。ブラウザの空き容量と設定を確認してください。');
      warned = true;
    }
  }
  return {
    read: name => access(ls => JSON.parse(ls.getItem(prefix + name) || 'null')),
    write: (name, value) => access(ls => {
      ls.setItem(prefix + name, JSON.stringify(value));
      return true;
    }),
    clear: (part = '') => access(ls => {
      for (const key of Object.keys(ls)) {
        if (key.startsWith(prefix + part)) ls.removeItem(key);
      }
    })
  };
}

function apply(records, { remove, add }, year) {
  const inserted = add.filter(r => yearOf(r) === year);
  const ids = new Set([...remove.map(r => r.id), ...inserted.map(r => r.id)]);
  return [...inserted, ...records.filter(r => !ids.has(r.id))];
}

// Keep confirmed rows separate. Rollback removes only its own pending patch.
// Requests (including background refreshes) are sent in the order they were made.
export class LedgerStore {
  constructor(storage, send, onChange) {
    this.storage = storage;
    this.send = send;
    this.onChange = onChange;
    this.meta = storage.read('data/meta') || null;
    this.years = new Map();
    this.pending = [];
    this.queue = Promise.resolve();
    this.counter = 0;
  }

  base(year) {
    if (!this.years.has(year)) {
      const cached = this.storage.read('data/' + year);
      // A closed tab cannot know the outcome of its last write. Never count provisional rows as final.
      this.years.set(year, cached?.pending ? null : cached?.records ?? null);
    }
    return this.years.get(year);
  }

  records(year) {
    return this.pending.reduce((rows, patch) => apply(rows, patch, year), this.base(year) || []);
  }

  persist(years) {
    for (const year of years) {
      const pending = this.pending.some(op => op.years.has(year));
      this.storage.write('data/' + year, {
        pending,
        records: this.base(year) === null && !pending ? null : this.records(year)
      });
    }
    this.onChange();
  }

  schedule(task) {
    const promise = this.queue.then(task);
    this.queue = promise.catch(() => {});
    return promise;
  }

  bootstrap(year, {categories, availableYears, templates, serverTime, records, templateError}) {
    this.meta = {categories, availableYears, templates, serverTime, templateError};
    this.storage.write('data/meta', this.meta);
    this.years.set(year, records);
    this.persist([year]);
  }

  refresh(year, full = false) {
    return this.schedule(async () => {
      const data = await this.send(full ? 'getBootstrap' : 'getYearData', {year});
      if (full) this.bootstrap(year, data);
      else {
        this.years.set(year, data.records);
        this.persist([year]);
      }
    });
  }

  templates(row) {
    return this.schedule(async () => {
      const {templates} = await this.send(row ? 'appendTemplateRow' : 'getTemplates', row || {});
      this.meta.templates = templates;
      delete this.meta.templateError;
      this.storage.write('data/meta', this.meta);
      return templates;
    });
  }

  mutate(action, payload, remove, add) {
    const years = new Set([...add, ...remove].map(yearOf));
    const patch = {
      years, remove, add: add.map(record => ({
        ...record, id: record.id || 'pending-' + (++this.counter), pending: true
      }))
    };
    this.pending.push(patch);
    this.persist(years);
    return this.schedule(async () => {
      try {
        const data = await this.send(action, payload);
        const saved = data.records || (data.record ? [data.record] : []);
        for (const year of years) {
          const base = this.base(year);
          // A move to a year we haven't loaded is never a full snapshot.
          if (base !== null) this.years.set(year, apply(base, {remove, add: saved}, year));
        }
        if (saved.length) {
          this.meta.availableYears = [...new Set([...this.meta.availableYears, ...saved.map(yearOf)])].sort();
          this.storage.write('data/meta', this.meta);
        }
        return data;
      } finally {
        this.pending.splice(this.pending.indexOf(patch), 1);
        this.persist(years);
      }
    });
  }
}
