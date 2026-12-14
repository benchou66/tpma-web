'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { entities } = require('./entities');

const DATA_DIR = process.env.TPMA_DATA || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'tpma.db'));

const norm = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const run = (sql, ...p) => {
  const r = db.prepare(sql).run(...p.map(norm));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};
const get = (sql, ...p) => db.prepare(sql).get(...p.map(norm));
const all = (sql, ...p) => db.prepare(sql).all(...p.map(norm));

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const pad = n => String(n).padStart(2, '0');
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function today() { return fmtDate(new Date()); }
function nowStr() { const d = new Date(); return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const [alg, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32);
  const want = Buffer.from(hash, 'hex');
  return calc.length === want.length && crypto.timingSafeEqual(calc, want);
}

const colType = f => (f.type === 'number' ? 'NUMERIC' : ['bool', 'code', 'ref'].includes(f.type) ? 'INTEGER' : 'TEXT');

function ensureSchema() {
  for (const [key, ent] of Object.entries(entities)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${key} (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, updated_at TEXT)`);
    const cols = new Set(all(`PRAGMA table_info(${key})`).map(c => c.name));
    for (const f of ent.fields) if (!cols.has(f.name)) db.exec(`ALTER TABLE ${key} ADD COLUMN ${f.name} ${colType(f)}`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, kind TEXT, ref_id INTEGER, expires_at INTEGER, created_at TEXT);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS member_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER, change_date TEXT, change_type INTEGER, note TEXT, staff TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER, kind TEXT, person_id INTEGER, checkin_at TEXT, UNIQUE(course_id, kind, person_id));
    CREATE TABLE IF NOT EXISTS credit_grants (id INTEGER PRIMARY KEY AUTOINCREMENT, accreditation_id INTEGER, attendance_id INTEGER, UNIQUE(accreditation_id, attendance_id));
    CREATE TABLE IF NOT EXISTS event_regs (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER, member_id INTEGER, data TEXT, created_at TEXT, UNIQUE(event_id, member_id));
    CREATE INDEX IF NOT EXISTS ix_members_no ON members(member_no);
    CREATE INDEX IF NOT EXISTS ix_members_name ON members(name);
    CREATE INDEX IF NOT EXISTS ix_members_cert ON members(doc_cert_no);
    CREATE INDEX IF NOT EXISTS ix_codes_kind ON codes(kind);
    CREATE INDEX IF NOT EXISTS ix_att_course ON attendance(course_id);
    CREATE INDEX IF NOT EXISTS ix_pay_member ON payments(member_id);
    CREATE INDEX IF NOT EXISTS ix_posts_board ON forum_posts(board_id, parent_id);
    -- 線上教室（遠端即時教學）
    CREATE TABLE IF NOT EXISTS live_rooms (course_id INTEGER PRIMARY KEY, status TEXT, host_key TEXT, started_at TEXT, ended_at TEXT, seconds INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS live_presence (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER, member_id INTEGER, first_join TEXT, last_seen TEXT, seconds INTEGER DEFAULT 0, UNIQUE(course_id, member_id));
    CREATE TABLE IF NOT EXISTS live_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER, kind TEXT, role TEXT, member_id INTEGER, author TEXT, body TEXT, at TEXT, hidden INTEGER DEFAULT 0, answered INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS live_rollcalls (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER, started_at TEXT, seconds INTEGER, online INTEGER);
    CREATE TABLE IF NOT EXISTS live_rollcall_acks (rollcall_id INTEGER, member_id INTEGER, at TEXT, PRIMARY KEY (rollcall_id, member_id));
    CREATE INDEX IF NOT EXISTS ix_live_msg ON live_messages(course_id, id);
  `);
  // 既有資料庫升級：簽到方式（現場／線上）、課程授課方式預設為實體
  if (!all('PRAGMA table_info(attendance)').some(c => c.name === 'method')) db.exec('ALTER TABLE attendance ADD COLUMN method TEXT');
  db.exec("UPDATE courses SET mode = '實體' WHERE mode IS NULL OR mode = ''");
}
ensureSchema();

const getSetting = (key, dflt = '') => { const r = get('SELECT value FROM settings WHERE key = ?', key); return r && r.value != null ? r.value : dflt; };
const setSetting = (key, value) => run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value == null ? '' : String(value));

module.exports = { db, run, get, all, tx, today, nowStr, fmtDate, hashPassword, verifyPassword, getSetting, setSetting, DATA_DIR, UPLOAD_DIR };
