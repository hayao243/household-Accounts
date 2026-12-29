import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = ['Code.gs', 'SheetRepository.gs'].map(file =>
  readFileSync(new URL('../../gas/' + file, import.meta.url), 'utf8')).join('\n');

// Apps Script の実コードを、書き込み範囲とロックを検査するメモリ上の表で実行。
export function sandbox() {
  const sheets = new Map();
  const writes = [], reads = [];
  const user = { active: randomUUID(), bound: true, locked: false };
  const owner = user.active;
  const bookId = randomUUID();
  const properties = new Map();
  const props = {
    getProperty: key => properties.get(key) ?? null,
    setProperty: (key, value) => properties.set(key, value)
  };

  function addSheet(name, rows = []) {
    let height = Math.max(1, rows.length);
    let width = Math.max(1, ...rows.map(row => row.length));
    const sheet = {
      rows,
      getName: () => name,
      getLastRow: () => rows.length,
      getMaxRows: () => height,
      getMaxColumns: () => width,
      insertColumnsAfter(start, n) { assert.equal(start, width); width += n; },
      insertRowsAfter(start, n) { assert.equal(start, height); height += n; },
      setFrozenRows() {},
      getRange(row, col, nr, nc) {
        assert.ok(row > 0 && col > 0 && nr > 0 && nc > 0);
        assert.ok(row + nr - 1 <= height && col + nc - 1 <= width);
        return {
          getValues() {
            reads.push(name);
            return Array.from({ length: nr }, (_, i) => Array.from({ length: nc },
              (_, j) => rows[row + i - 1]?.[col + j - 1] ?? ''));
          },
          getDisplayValues() { return this.getValues().map(r => r.map(String)); },
          setValues(values) {
            assert.equal(user.locked, true);
            assert.equal(values.length, nr);
            if (user.failWrite?.(name, row, col)) throw new Error('Simulated write failure');
            writes.push([name, row, col, nr, nc]);
            values.forEach((cells, i) => {
              assert.equal(cells.length, nc);
              const target = rows[row + i - 1] ??= [];
              cells.forEach((value, j) => {
                assert.ok(typeof value !== 'string' || !value.startsWith('='), '意図しない数式');
                target[col + j - 1] = typeof value === 'string' ? value.replace(/^'/, '') : value;
              });
            });
          }
        };
      }
    };
    sheets.set(name, sheet);
    return sheet;
  }

  const book = {
    getOwner: () => ({ getEmail: () => owner }),
    getId: () => bookId,
    getSheets: () => [...sheets.values()],
    getSheetByName: name => sheets.get(name) || null,
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
    insertSheet: name => { assert.ok(!sheets.has(name)); return addSheet(name); }
  };
  const context = {
    Date,
    console: { log() {}, error() {} },
    Session: {
      getActiveUser: () => ({ getEmail: () => user.active }),
      getEffectiveUser: () => ({ getEmail: () => owner })
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => user.bound ? book : null,
      openById: id => { assert.equal(id, bookId); return book; },
      flush: () => assert.equal(user.locked, true)
    },
    PropertiesService: { getScriptProperties: () => props },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (user.locked) return false;
          user.locked = true;
          return true;
        },
        releaseLock() { user.locked = false; }
      })
    },
    ContentService: { createTextOutput: text => ({ setMimeType: () => text }), MimeType: { JSON: 'json' } },
    HtmlService: {
      createHtmlOutput: () => 'denied',
      createHtmlOutputFromFile: file => ({ setTitle: () => ({ addMetaTag: () => file }) })
    },
    Utilities: {
      getUuid: randomUUID,
      parseDate(date, zone) {
        assert.equal(zone, 'Asia/Tokyo');
        return new Date(date + 'T00:00:00+09:00');
      },
      formatDate(date, zone) {
        assert.equal(zone, 'Asia/Tokyo');
        return new Date(+date + 9 * 3600000).toISOString().slice(0, 10);
      }
    }
  };
  vm.runInNewContext(source, context);
  function post(body) {
    return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }));
  }
  function call(action, payload) {
    const result = context.runAction(action, payload);
    assert.equal(user.locked, false);
    assert.equal(result.ok, true, result.error);
    return structuredClone(result.data);
  }
  return { context, call, post, addSheet, user, sheets, properties, bookId, reads, writes };
}
