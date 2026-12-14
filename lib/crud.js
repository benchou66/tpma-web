'use strict';
// 通用 CRUD：依 entities.js 的定義處理查詢、存檔、刪除與匯出。
const { entities } = require('./entities');
const { run, get, all, nowStr, hashPassword } = require('./db');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const hooks = {}; // hooks[entityKey] = { beforeSave, afterSave, beforeDelete, afterDelete }

function audit(actor, action, entity, entityId, summary) {
  run('INSERT INTO audit_log (at, user, action, entity, entity_id, summary, created_at) VALUES (?,?,?,?,?,?,?)',
    nowStr(), actor ? actor.name : '系統', action, entity, entityId == null ? null : String(entityId), summary ? String(summary).slice(0, 200) : null, nowStr());
}

function labelSelects(ent) {
  return ent.fields.filter(f => f.type === 'code' || f.type === 'ref').map(f => {
    if (f.type === 'code') return `(SELECT name FROM codes WHERE id = t.${f.name}) AS ${f.name}__label`;
    return `(SELECT ${entities[f.ref].titleSql} FROM ${f.ref} WHERE id = t.${f.name}) AS ${f.name}__label`;
  });
}

function clean(ent, row) {
  if (!row) return row;
  for (const f of ent.fields) {
    if (f.type === 'password') { row[f.name + '__set'] = row[f.name] ? 1 : 0; delete row[f.name]; }
  }
  return row;
}

function buildWhere(ent, query) {
  const where = [], params = [];
  const q = String(query.q || '').trim();
  if (q) {
    const parts = [];
    for (const f of ent.fields) {
      if (!f.search) continue;
      if (f.type === 'ref') parts.push(`t.${f.name} IN (SELECT id FROM ${f.ref} WHERE (${entities[f.ref].titleSql}) LIKE ?)`);
      else if (f.type === 'code') parts.push(`t.${f.name} IN (SELECT id FROM codes WHERE name LIKE ?)`);
      else parts.push(`t.${f.name} LIKE ?`);
      params.push(`%${q}%`);
    }
    if (parts.length) where.push('(' + parts.join(' OR ') + ')');
  }
  for (const f of ent.fields) {
    const v = query['f_' + f.name];
    if (v !== undefined && v !== '') {
      if (f.type === 'multicode' || f.type === 'multiselect') { where.push(`t.${f.name} LIKE ?`); params.push(`%,${v},%`); }
      else { where.push(`t.${f.name} = ?`); params.push(v); }
    }
    if (f.type === 'date') {
      if (query['from_' + f.name]) { where.push(`t.${f.name} >= ?`); params.push(query['from_' + f.name]); }
      if (query['to_' + f.name]) { where.push(`t.${f.name} <= ?`); params.push(query['to_' + f.name]); }
    }
  }
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
}

function list(key, query = {}) {
  const ent = entities[key];
  const { where, params } = buildWhere(ent, query);
  const size = Math.min(Math.max(parseInt(query.size) || 20, 1), 10000);
  const page = Math.max(parseInt(query.page) || 1, 1);
  const total = get(`SELECT COUNT(*) AS n FROM ${key} t ${where}`, ...params).n;
  const cols = ['t.*', ...labelSelects(ent)].join(', ');
  const rows = all(`SELECT ${cols} FROM ${key} t ${where} ORDER BY ${ent.order} LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  return { total, page, size, rows: rows.map(r => clean(ent, r)) };
}

function getOne(key, id) {
  const ent = entities[key];
  const cols = ['t.*', ...labelSelects(ent)].join(', ');
  const row = get(`SELECT ${cols} FROM ${key} t WHERE t.id = ?`, id);
  if (!row) throw new HttpError(404, '資料不存在');
  return clean(ent, row);
}

function options(key, query = {}) {
  const ent = entities[key];
  const where = [], params = [];
  const q = String(query.q || '').trim();
  if (q) {
    const fs = ent.fields.filter(f => f.search && f.type !== 'ref' && f.type !== 'code');
    if (fs.length) { where.push('(' + fs.map(f => `${f.name} LIKE ?`).join(' OR ') + ')'); fs.forEach(() => params.push(`%${q}%`)); }
  }
  return all(`SELECT id, ${ent.titleSql} AS label FROM ${key} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${ent.order} LIMIT 30`, ...params);
}

function coerce(f, v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return f.type === 'bool' ? 0 : null;
  switch (f.type) {
    case 'number': { const n = Number(v); if (Number.isNaN(n)) throw new HttpError(400, `「${f.label}」需為數字`); return n; }
    case 'bool': return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    case 'code': case 'ref': { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; }
    case 'multicode': case 'multiselect': {
      const xs = (Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).trim()).filter(Boolean);
      return xs.length ? ',' + xs.join(',') + ',' : null;
    }
    case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new HttpError(400, `「${f.label}」日期格式不正確`); return String(v);
    case 'select': if (f.options && !f.options.includes(String(v))) throw new HttpError(400, `「${f.label}」的值不在選項內`); return String(v);
    case 'file': if (!/^\/uploads\/[^/\\]+$/.test(String(v))) throw new HttpError(400, `「${f.label}」檔案路徑不正確`); return String(v);
    case 'url': if (!/^https?:\/\//i.test(String(v))) throw new HttpError(400, `「${f.label}」需以 http:// 或 https:// 開頭`); return String(v).trim();
    case 'password': if (String(v).length < 8) throw new HttpError(400, '密碼至少需 8 碼'); return hashPassword(String(v));
    default: return String(v).trim();
  }
}

function save(key, id, body, actor) {
  const ent = entities[key];
  if (ent.readonly) throw new HttpError(405, '此資料不可修改');
  const before = id ? get(`SELECT * FROM ${key} WHERE id = ?`, id) : null;
  if (id && !before) throw new HttpError(404, '資料不存在');
  const data = {};
  for (const f of ent.fields) {
    if (f.readonly) continue;
    let v = coerce(f, body[f.name]);
    if (f.type === 'password' && v === null) v = undefined; // 留空＝不變更
    if (v === undefined) {
      if (!id && f.default !== undefined) v = f.default; else continue;
    }
    data[f.name] = v;
  }
  for (const f of ent.fields) {
    const need = f.required || (f.requiredOnCreate && !id);
    if (!need) continue;
    const v = f.name in data ? data[f.name] : before ? before[f.name] : null;
    if (v === null || v === undefined || v === '') throw new HttpError(400, `「${f.label}」為必填欄位`);
  }
  for (const f of ent.fields) {
    if (!f.unique || data[f.name] == null) continue;
    if (get(`SELECT id FROM ${key} WHERE ${f.name} = ? AND id <> ?`, data[f.name], id || 0)) throw new HttpError(409, `「${f.label}」${data[f.name]} 已存在`);
  }
  const h = hooks[key] || {};
  if (h.beforeSave) h.beforeSave({ id, data, before, body, actor });
  const now = nowStr();
  const names = Object.keys(data);
  if (id) {
    if (names.length) run(`UPDATE ${key} SET ${names.map(n => `${n} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...names.map(n => data[n]), now, id);
  } else {
    id = run(`INSERT INTO ${key} (${[...names, 'created_at', 'updated_at'].join(', ')}) VALUES (${names.map(() => '?').join(', ')}${names.length ? ', ' : ''}?, ?)`, ...names.map(n => data[n]), now, now).id;
  }
  if (h.afterSave) h.afterSave({ id, data, before, body, actor });
  const row = getOne(key, id);
  audit(actor, before ? '修改' : '新增', ent.label, id, row[ent.title]);
  return row;
}

function remove(key, id, actor) {
  const ent = entities[key];
  if (ent.readonly) throw new HttpError(405, '此資料不可刪除');
  const before = get(`SELECT * FROM ${key} WHERE id = ?`, id);
  if (!before) throw new HttpError(404, '資料不存在');
  const h = hooks[key] || {};
  if (h.beforeDelete) h.beforeDelete({ id, before, actor });
  run(`DELETE FROM ${key} WHERE id = ?`, id);
  if (h.afterDelete) h.afterDelete({ id, before, actor });
  audit(actor, '刪除', ent.label, id, before[ent.title]);
  return { ok: true };
}

// 匯出用：把一筆資料的欄位轉成顯示文字
let codeNames = null;
function codeName(id) {
  if (!codeNames) { codeNames = new Map(all('SELECT id, name FROM codes').map(c => [String(c.id), c.name])); setTimeout(() => { codeNames = null; }, 2000); }
  return codeNames.get(String(id)) || '';
}
function displayValue(f, row) {
  const v = row[f.name];
  if (f.type === 'code' || f.type === 'ref') return row[f.name + '__label'] || '';
  if (v == null) return '';
  if (f.type === 'bool') return v ? '是' : '否';
  if (f.type === 'multicode') return String(v).split(',').filter(Boolean).map(codeName).join('、');
  if (f.type === 'multiselect') { const m = new Map(f.options); return String(v).split(',').filter(Boolean).map(x => m.get(x) || x).join('、'); }
  return v;
}

function toCsv(columns, rows) {
  const cell = v => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s) && !/^[+\-]?[\d.,\s()-]+$/.test(s)) s = "'" + s; // 避免試算表公式注入
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [columns.map(c => cell(c[1])).join(',')];
  for (const r of rows) lines.push(columns.map(c => cell(r[c[0]])).join(','));
  return '﻿' + lines.join('\r\n');
}

module.exports = { HttpError, hooks, audit, list, getOne, options, save, remove, displayValue, toCsv, labelSelects };
