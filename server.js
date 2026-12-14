'use strict';
// 台北市醫師公會網站系統（TPMA Web）— 單一 Node.js 程式，無第三方相依套件。
// 啟動：node server.js　（前台 http://localhost:3100/　後台 http://localhost:3100/admin）

const _emitWarning = process.emitWarning;
process.emitWarning = function (w, ...a) { if (/SQLite/i.test(String((w && w.message) || w))) return; return _emitWarning.call(process, w, ...a); };

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { entities, CODE_KINDS, MODULES } = require('./lib/entities');
const { run, get, all, tx, today, nowStr, hashPassword, verifyPassword, getSetting, setSetting, UPLOAD_DIR, DATA_DIR } = require('./lib/db');
const C = require('./lib/crud');
const { HttpError } = C;
const R = require('./lib/reports');
const live = require('./lib/live');
const seeded = require('./lib/seed').seedIfEmpty();

const PORT = parseInt(process.env.PORT, 10) || 3100;
const SECURE = process.env.TPMA_SECURE === '1'; // 以 HTTPS 上線時設為 1，Cookie 會加上 Secure
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_TTL = 8 * 3600 * 1000;

const SETTINGS = {
  fee_annual: { label: '常年會費金額', module: 'member', type: 'number' },
  fee_join: { label: '入會費金額', module: 'member', type: 'number' },
  fee_card: { label: '換證費金額', module: 'member', type: 'number' },
  cert_signer: { label: '證書署名（理事長姓名）', module: 'member', type: 'text' },
  cert_text: { label: '會員證書內文（可用 {name} {member_no} {doc_cert_no}）', module: 'member', type: 'textarea' },
  review_fee: { label: '複審費用（每篇）', module: 'journal', type: 'number' },
  live_min_percent: { label: '線上出席認定：在線時間須達實際上課時間的百分比', module: 'course', type: 'number', dflt: '80' },
  live_min_rollcalls: { label: '線上出席認定：至少須回應的點名次數（0＝不要求；該堂點名次數較少時以實際次數為準）', module: 'course', type: 'number', dflt: '1' },
  live_rollcall_seconds: { label: '線上點名的回應時限（秒）', module: 'course', type: 'number', dflt: '60' },
  live_max_viewers: { label: '內建直播同時觀看人數上限（影像由講師電腦直接傳給每位學員，建議 30 人以內；人數多請在課程填外部視訊會議連結）', module: 'course', type: 'number', dflt: '30' },
  live_ice_servers: { label: '直播連線伺服器 STUN／TURN（一行一筆，例：stun:stun.example.org:3478 或 turn:turn.example.org:3478|帳號|密碼；講師與學員不在同一個網路時需要）', module: 'course', type: 'textarea' },
  site_name: { label: '網站名稱', module: 'web', type: 'text', pub: true },
  site_notice: { label: '網站頂端提示訊息（留空則不顯示）', module: 'web', type: 'text', pub: true },
  banner_title: { label: '首頁標語', module: 'web', type: 'text', pub: true },
  banner_sub: { label: '首頁副標', module: 'web', type: 'text', pub: true },
  banner_image: { label: '首頁照片', module: 'web', type: 'file', pub: true },
  contact_addr: { label: '會址（顯示於頁尾）', module: 'web', type: 'text', pub: true },
  contact_tel: { label: '電話', module: 'web', type: 'text', pub: true },
  contact_fax: { label: '傳真', module: 'web', type: 'text', pub: true },
  contact_email: { label: '電子郵件', module: 'web', type: 'text', pub: true },
};
const setting = k => getSetting(k, (SETTINGS[k] && SETTINGS[k].dflt) || ''); // 尚未存過的設定回傳預設值
const publicSettings = () => Object.fromEntries(Object.entries(SETTINGS).filter(([, m]) => m.pub).map(([k]) => [k, getSetting(k)]));

// ───────────────────────── HTTP 基礎 ─────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8' };
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const ALLOWED_EXT = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.txt', '.csv', '.zip', ...IMAGE_EXT]);
const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'",
};
if (process.env.TPMA_NOINDEX === '1') SEC['X-Robots-Tag'] = 'noindex, nofollow'; // 示範站：不讓搜尋引擎收錄

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC });
  res.end(body);
}
function sendText(res, status, text) { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...SEC }); res.end(text); }
function sendCsv(res, filename, csv) {
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, 'Cache-Control': 'no-store', ...SEC });
  res.end(csv);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, '資料過大')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, 2 * 1024 * 1024);
  if (!buf.length) return {};
  try { const o = JSON.parse(buf.toString('utf8')); return o && typeof o === 'object' ? o : {}; } catch { throw new HttpError(400, '資料格式錯誤'); }
}
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(a => a.length === 2));
function setCookie(res, name, value, clear) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (clear) parts.push('Max-Age=0');
  if (SECURE) parts.push('Secure');
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(prev ? [].concat(prev) : []), parts.join('; ')]);
}
const safeJson = s => { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const str = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);

// ───────────────────────── 登入狀態（Session）─────────────────────────
const COOKIE = { staff: 'tpma_admin', member: 'tpma_member', host: 'tpma_host' }; // host＝以講師連結進入線上教室
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function createSession(res, kind, refId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  run('INSERT INTO sessions (token_hash, kind, ref_id, expires_at, created_at) VALUES (?,?,?,?,?)', sha(token), kind, refId, Date.now() + SESSION_TTL, nowStr());
  setCookie(res, COOKIE[kind], token);
}
function readSession(req, kind) {
  const token = cookies(req)[COOKIE[kind]];
  if (!token) return null;
  const s = get('SELECT * FROM sessions WHERE token_hash = ? AND kind = ?', sha(token), kind);
  if (!s || s.expires_at < Date.now()) return null;
  if (s.expires_at - Date.now() < SESSION_TTL / 2) run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', Date.now() + SESSION_TTL, s.token_hash);
  return s;
}
function destroySession(req, res, kind) {
  const token = cookies(req)[COOKIE[kind]];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  setCookie(res, COOKIE[kind], '', true);
}
function staffFromReq(req) {
  const s = readSession(req, 'staff'); if (!s) return null;
  const u = get('SELECT id, username, name, perms, enabled FROM users WHERE id = ?', s.ref_id);
  if (!u || !u.enabled) return null;
  u.perms = String(u.perms || '').split(',').filter(Boolean);
  return u;
}
function memberFromReq(req) {
  const s = readSession(req, 'member'); if (!s) return null;
  const m = get('SELECT id, member_no, name, status FROM members WHERE id = ?', s.ref_id);
  return m && ['正常', '出國'].includes(m.status) ? m : null;
}
const can = (staff, mod) => staff.perms.includes('admin') || staff.perms.includes(mod);
function requireModule(staff, ...mods) { if (!mods.some(m => can(staff, m))) throw new HttpError(403, '您沒有使用此功能的權限'); }

// 登入失敗次數限制：同一帳號連續 5 次失敗鎖定 5 分鐘
const fails = new Map();
function throttleCheck(key) { const f = fails.get(key); if (f && f.until > Date.now()) throw new HttpError(429, '登入失敗次數過多，請 5 分鐘後再試'); }
function throttleFail(key) { const f = fails.get(key) || { n: 0, until: 0 }; if (++f.n >= 5) { f.until = Date.now() + 5 * 60000; f.n = 0; } fails.set(key, f); }

// ───────────────────────── 路由 ─────────────────────────
const routes = [];
function on(method, pattern, opts, handler) {
  if (typeof opts === 'function') { handler = opts; opts = {}; }
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, opts, handler });
}

async function handleApi(req, res, url, p) {
  if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'tpma') throw new HttpError(403, '請求來源驗證失敗');
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(p);
    if (!m) continue;
    const ctx = { req, res, q: Object.fromEntries(url.searchParams), params: {} };
    r.keys.forEach((k, i) => { ctx.params[k] = m[i + 1]; });
    if (r.opts.staff) {
      ctx.staff = staffFromReq(req);
      if (!ctx.staff) throw new HttpError(401, '請先登入後台');
      if (typeof r.opts.staff === 'string') requireModule(ctx.staff, ...r.opts.staff.split('|'));
    } else {
      ctx.member = memberFromReq(req);
      if (r.opts.member && !ctx.member) throw new HttpError(401, '請先登入會員');
    }
    if (req.method !== 'GET' && !r.opts.raw) ctx.body = await readJson(req);
    const out = await r.handler(ctx);
    if (r.opts.stream) return; // 事件串流：連線由處理函式自行維持
    if (!res.writableEnded) send(res, 200, out === undefined ? { ok: true } : out);
    return;
  }
  throw new HttpError(404, 'API 不存在');
}

function serveStatic(req, res, p) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method Not Allowed');
  let file; const isUpload = p.startsWith('/uploads/');
  if (isUpload) file = path.join(UPLOAD_DIR, path.basename(p));
  else {
    if (p === '/') p = '/index.html'; else if (p === '/admin' || p === '/admin/') p = '/admin.html';
    file = path.normalize(path.join(PUBLIC_DIR, p));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 403, 'Forbidden');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendText(res, 404, 'Not Found');
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (isUpload) {
      const orig = path.basename(file).replace(/^[0-9a-f]{16}-/, '');
      headers['Content-Disposition'] = `${IMAGE_EXT.has(ext) || ext === '.pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(orig)}`;
    } else Object.assign(headers, SEC);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    if (p.startsWith('/api/')) await handleApi(req, res, url, p);
    else serveStatic(req, res, p);
  } catch (e) {
    if (res.writableEnded) return;
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: '系統發生錯誤，請稍後再試' });
  }
});

// ═════════════════════════ 後台 API ═════════════════════════

// ── 登入／登出 ──
function adminMeta(staff) {
  const ents = {};
  for (const [k, e] of Object.entries(entities)) ents[k] = { label: e.label, module: e.module, alt: e.alt || [], title: e.title, readonly: !!e.readonly, fields: e.fields };
  return {
    user: { id: staff.id, username: staff.username, name: staff.name, perms: staff.perms },
    site: getSetting('site_name'), modules: MODULES, codeKinds: CODE_KINDS, entities: ents, reports: R.meta(),
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, m]) => [k, { label: m.label, module: m.module, type: m.type }])),
    codes: all('SELECT id, kind, code, name, enabled FROM codes ORDER BY kind, sort, code, id'),
  };
}
on('POST', '/api/admin/login', ctx => {
  const username = str(ctx.body.username, 50), key = 's:' + username.toLowerCase();
  throttleCheck(key);
  const u = get('SELECT * FROM users WHERE username = ?', username);
  if (!u || !u.enabled || !verifyPassword(ctx.body.password, u.password)) { throttleFail(key); throw new HttpError(401, '帳號或密碼錯誤'); }
  fails.delete(key);
  run('UPDATE users SET last_login = ? WHERE id = ?', nowStr(), u.id);
  createSession(ctx.res, 'staff', u.id);
  C.audit({ name: u.name }, '登入', '後台', null, username);
  return { ok: true };
});
on('POST', '/api/admin/logout', ctx => { const s = staffFromReq(ctx.req); if (s) { C.audit(s, '登出', '後台', null, s.username); live.kick('s:' + s.id); } destroySession(ctx.req, ctx.res, 'staff'); });
on('GET', '/api/admin/me', { staff: true }, ctx => adminMeta(ctx.staff));
on('POST', '/api/admin/password', { staff: true }, ctx => {
  const u = get('SELECT password FROM users WHERE id = ?', ctx.staff.id);
  if (!verifyPassword(ctx.body.old, u.password)) throw new HttpError(400, '目前密碼不正確');
  if (String(ctx.body.new || '').length < 8) throw new HttpError(400, '新密碼至少需 8 碼');
  run('UPDATE users SET password = ? WHERE id = ?', hashPassword(ctx.body.new), ctx.staff.id);
  C.audit(ctx.staff, '變更密碼', '後台', ctx.staff.id, ctx.staff.username);
});

// ── 通用資料維護 ──
const ent = key => { const e = entities[key]; if (!e) throw new HttpError(404, '資料類型不存在'); return e; };
function guardRead(staff, e) { if (e.key !== 'codes') requireModule(staff, e.module, ...(e.alt || [])); }
function guardWrite(staff, e, kind) {
  if (e.key !== 'codes') return requireModule(staff, e.module, ...(e.alt || []));
  if (!CODE_KINDS[kind]) throw new HttpError(400, '代碼類別不正確');
  requireModule(staff, CODE_KINDS[kind].module);
}
on('GET', '/api/admin/e/:key/options', { staff: true }, ctx => C.options(ent(ctx.params.key).key, ctx.q));
on('GET', '/api/admin/e/:key/export', { staff: true }, ctx => {
  const e = ent(ctx.params.key); guardRead(ctx.staff, e);
  const fields = e.fields.filter(f => f.type !== 'password');
  const { rows } = C.list(e.key, { ...ctx.q, page: 1, size: 10000 });
  C.audit(ctx.staff, '匯出', e.label, null, `${rows.length} 筆`);
  sendCsv(ctx.res, `${e.label}.csv`, C.toCsv(fields.map(f => [f.name, f.label]), rows.map(r => Object.fromEntries(fields.map(f => [f.name, C.displayValue(f, r)])))));
});
on('GET', '/api/admin/e/:key', { staff: true }, ctx => { const e = ent(ctx.params.key); guardRead(ctx.staff, e); return C.list(e.key, ctx.q); });
on('GET', '/api/admin/e/:key/:id', { staff: true }, ctx => { const e = ent(ctx.params.key); guardRead(ctx.staff, e); return C.getOne(e.key, ctx.params.id); });
on('POST', '/api/admin/e/:key', { staff: true }, ctx => { const e = ent(ctx.params.key); guardWrite(ctx.staff, e, ctx.body.kind); return C.save(e.key, null, ctx.body, ctx.staff); });
on('PUT', '/api/admin/e/:key/:id', { staff: true }, ctx => {
  const e = ent(ctx.params.key);
  if (e.key === 'codes') { const cur = get('SELECT kind FROM codes WHERE id = ?', ctx.params.id); if (!cur) throw new HttpError(404, '資料不存在'); ctx.body.kind = cur.kind; }
  guardWrite(ctx.staff, e, ctx.body.kind);
  return C.save(e.key, Number(ctx.params.id), ctx.body, ctx.staff);
});
on('DELETE', '/api/admin/e/:key/:id', { staff: true }, ctx => {
  const e = ent(ctx.params.key);
  const kind = e.key === 'codes' ? (get('SELECT kind FROM codes WHERE id = ?', ctx.params.id) || {}).kind : null;
  guardWrite(ctx.staff, e, kind);
  return C.remove(e.key, Number(ctx.params.id), ctx.staff);
});

// ── 存檔連動（對應原系統規則）──
const changeTypeId = name => (get("SELECT id FROM codes WHERE kind = 'change_type' AND name = ?", name) || {}).id || null;
function addMemberChange(memberId, typeId, note, staffName, date) {
  run('INSERT INTO member_changes (member_id, change_date, change_type, note, staff, created_at) VALUES (?,?,?,?,?,?)', memberId, date || today(), typeId, note || null, staffName, nowStr());
}
C.hooks.members = {
  afterSave({ id, before, body, actor }) { // 會員存檔需留下異動紀錄
    const type = parseInt(body._change_type, 10) || changeTypeId(before ? '會員現況變更' : '會員新入會');
    addMemberChange(id, type, str(body._change_note, 200), actor.name, /^\d{4}-\d{2}-\d{2}$/.test(body._change_date || '') ? body._change_date : null);
  },
  beforeDelete({ id }) {
    if (get('SELECT 1 AS x FROM payments WHERE member_id = ?', id) || get("SELECT 1 AS x FROM attendance WHERE kind = 'm' AND person_id = ?", id)) throw new HttpError(409, '此會員已有繳費或到課紀錄，請改以「會員狀態」辦理退會');
  },
  afterDelete({ id }) { run('DELETE FROM member_changes WHERE member_id = ?', id); run('DELETE FROM sessions WHERE kind = ? AND ref_id = ?', 'member', id); },
};
C.hooks.hospitals = {
  afterSave({ id, before, data }) { // 院所區別異動時，同步變更所屬有效會員的區別
    if (before && 'district' in data && data.district !== before.district) run("UPDATE members SET district = ? WHERE hospital_id = ? AND status = '正常'", data.district, id);
  },
};
C.hooks.payments = { beforeSave({ data, before, actor }) { if (!before) data.staff = actor.name; } };
C.hooks.courses = {
  beforeDelete({ id }) { if (get('SELECT 1 AS x FROM attendance WHERE course_id = ?', id)) throw new HttpError(409, '此課程已有簽到紀錄，無法刪除'); },
  afterDelete({ id }) { live.purge(id); },
};
C.hooks.forum_boards = { afterDelete({ id }) { run('DELETE FROM forum_posts WHERE board_id = ?', id); } }; // 刪除分類連帶刪除其所有文章
C.hooks.forum_posts = { afterDelete({ id, before }) { if (!before.parent_id) run('DELETE FROM forum_posts WHERE parent_id = ?', id); } }; // 刪除主題連帶刪除回覆
C.hooks.users = {
  beforeSave({ id, data, actor }) { if (id === actor.id && (data.enabled === 0 || (data.perms !== undefined && !String(data.perms || '').includes(',admin,')))) throw new HttpError(400, '不可停用自己的帳號或移除自己的管理權限'); },
  beforeDelete({ id, actor }) { if (id === actor.id) throw new HttpError(400, '不可刪除自己的帳號'); },
  afterDelete({ id }) { run('DELETE FROM sessions WHERE kind = ? AND ref_id = ?', 'staff', id); },
};

// ── 會員查詢（基本／進階／綜合／批次）──
const YEARS = col => `(CAST(strftime('%Y','now','localtime') AS INTEGER) - CAST(strftime('%Y', ${col}) AS INTEGER) - (strftime('%m-%d','now','localtime') < strftime('%m-%d', ${col})))`;
function memberWhere(q) {
  const w = [], p = [];
  const eq = (col, v) => { w.push(`t.${col} = ?`); p.push(v); };
  const like = (col, v) => { w.push(`t.${col} LIKE ?`); p.push(`%${v}%`); };
  if (q.member_no) eq('member_no', q.member_no.trim());
  if (q.doc_cert_no) like('doc_cert_no', q.doc_cert_no.trim());
  if (q.id_no) eq('id_no', q.id_no.trim().toUpperCase());
  if (q.name) like('name', q.name.trim());
  if (q.names) {
    const ns = q.names.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean);
    if (ns.length > 10) throw new HttpError(400, '批次查詢最多 10 筆');
    if (ns.length) { w.push(`t.name IN (${ns.map(() => '?').join(',')})`); p.push(...ns); }
  }
  for (const k of ['gender', 'practice_type', 'status', 'district', 'group_no', 'education', 'sub_dept', 'main_dept', 'birthplace', 'hospital_id']) if (q[k]) eq(k, q[k]);
  if (q.specialty) { w.push('t.specialties LIKE ?'); p.push(`%,${parseInt(q.specialty, 10)},%`); }
  if (q.hospital) { w.push('t.hospital_id IN (SELECT id FROM hospitals WHERE name LIKE ?)'); p.push(`%${q.hospital.trim()}%`); }
  if (q.age_from) { w.push(`${YEARS('t.birthday')} >= ?`); p.push(Number(q.age_from)); }
  if (q.age_to) { w.push(`${YEARS('t.birthday')} <= ?`); p.push(Number(q.age_to)); }
  if (q.seniority) { w.push(`${YEARS('t.join_date')} ${{ ge: '>=', le: '<=' }[q.seniority_op] || '='} ?`); p.push(Number(q.seniority)); }
  if (q.bmonth_from) { w.push("CAST(strftime('%m', t.birthday) AS INTEGER) >= ?"); p.push(Number(q.bmonth_from)); }
  if (q.bmonth_to) { w.push("CAST(strftime('%m', t.birthday) AS INTEGER) <= ?"); p.push(Number(q.bmonth_to)); }
  if (q.grad_year) { w.push("CAST(strftime('%Y', t.grad_date) AS INTEGER) - 1911 = ?"); p.push(Number(q.grad_year)); }
  if (q.active_only === '1' && !q.status) w.push("t.status = '正常'");
  return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', params: p };
}
on('GET', '/api/admin/members/search', { staff: 'member' }, ctx => {
  const { where, params } = memberWhere(ctx.q);
  const total = get(`SELECT COUNT(*) AS n FROM members t ${where}`, ...params).n;
  const rows = all(`SELECT t.id, t.member_no, t.name, t.gender, t.birthday, t.doc_cert_no, t.id_no, t.status, t.group_no,
    (SELECT name FROM codes WHERE id = t.district) AS district, (SELECT name FROM hospitals WHERE id = t.hospital_id) AS hospital
    FROM members t ${where} ORDER BY CAST(t.member_no AS INTEGER) DESC LIMIT 1000`, ...params);
  return { total, rows };
});
on('GET', '/api/admin/members/export', { staff: 'member' }, ctx => { // 綜合匯出查詢 → Excel 可開啟的 CSV
  const E = entities.members;
  const want = str(ctx.q.cols, 2000).split(',').filter(Boolean);
  const fields = E.fields.filter(f => f.type !== 'password' && (!want.length || want.includes(f.name)));
  if (!fields.length) throw new HttpError(400, '請至少選擇一個匯出欄位');
  const { where, params } = memberWhere(ctx.q);
  const rows = all(`SELECT ${['t.*', ...C.labelSelects(E)].join(', ')} FROM members t ${where} ORDER BY CAST(t.member_no AS INTEGER)`, ...params);
  C.audit(ctx.staff, '匯出', '會員', null, `綜合匯出 ${rows.length} 筆`);
  sendCsv(ctx.res, '綜合查詢結果.csv', C.toCsv(fields.map(f => [f.name, f.label]), rows.map(r => Object.fromEntries(fields.map(f => [f.name, C.displayValue(f, r)])))));
});
on('GET', '/api/admin/members/next-no', { staff: 'member' }, () => ({ member_no: String((get('SELECT MAX(CAST(member_no AS INTEGER)) AS n FROM members').n || 0) + 1) }));
on('GET', '/api/admin/members/dup', { staff: 'member' }, ctx => {
  const name = str(ctx.q.name, 50);
  if (!name) throw new HttpError(400, '請輸入中文姓名');
  return {
    members: all('SELECT id, member_no, name, doc_cert_no, birthday, status FROM members WHERE name = ? ORDER BY id', name),
    guests: all('SELECT id, name, doc_cert_no, birthday, id_no, hospital, tel, email FROM guests WHERE name = ? ORDER BY id', name),
  };
});
on('GET', '/api/admin/members/:id/extra', { staff: 'member' }, ctx => ({
  changes: all(`SELECT c.id, c.change_date, (SELECT name FROM codes WHERE id = c.change_type) AS change_name, c.note, c.staff FROM member_changes c WHERE c.member_id = ? ORDER BY c.change_date DESC, c.id DESC`, ctx.params.id),
  payments: all('SELECT id, fee_type, year, amount, paid_date, receipt_no, staff FROM payments WHERE member_id = ? ORDER BY paid_date DESC, id DESC', ctx.params.id),
  fees: { 常年會費: Number(getSetting('fee_annual', 0)), 入會費: Number(getSetting('fee_join', 0)), 換證費: Number(getSetting('fee_card', 0)) },
  cert: { text: getSetting('cert_text'), signer: getSetting('cert_signer'), site: getSetting('site_name') },
}));

// ── 簽到管理／認定管理 ──
const ATT_SQL = `SELECT a.id, a.kind, a.person_id, a.checkin_at, a.method,
  CASE a.kind WHEN 'm' THEN m.name ELSE g.name END AS name,
  CASE a.kind WHEN 'm' THEN m.doc_cert_no ELSE g.doc_cert_no END AS doc_cert_no,
  CASE a.kind WHEN 'm' THEN m.id_no ELSE g.id_no END AS id_no
  FROM attendance a LEFT JOIN members m ON a.kind = 'm' AND m.id = a.person_id LEFT JOIN guests g ON a.kind = 'g' AND g.id = a.person_id`;
const maskId = s => (s && s.length > 6 ? s.slice(0, 3) + '****' + s.slice(-3) : s || '');
const attRow = r => ({ id: r.id, kind: r.kind, person_id: r.person_id, name: r.name, doc_cert_no: r.doc_cert_no, id_no: maskId(r.id_no), time: (r.checkin_at || '').slice(11, 16), kind_label: r.kind === 'm' ? '會員' : '非會員', method: r.method || '現場' });

function findPeople(q, fuzzy) {
  q = str(q, 50); if (!q) return [];
  const up = q.toUpperCase(), num = /^\d+$/.test(q) ? q.replace(/^0+/, '') : null;
  let rows = [
    ...all(`SELECT 'm' AS kind, id, name, doc_cert_no, member_no FROM members WHERE doc_cert_no = ? OR member_no = ? OR id_no = ? OR name = ? ${num ? "OR ltrim(doc_cert_no, '0') = ?" : ''} LIMIT 20`, q, q, up, q, ...(num ? [num] : [])),
    ...all(`SELECT 'g' AS kind, id, name, doc_cert_no, NULL AS member_no FROM guests WHERE doc_cert_no = ? OR id_no = ? OR name = ? ${num ? "OR ltrim(doc_cert_no, '0') = ?" : ''} LIMIT 20`, q, up, q, ...(num ? [num] : [])),
  ];
  if (!rows.length || fuzzy) {
    const seen = new Set(rows.map(r => r.kind + r.id));
    rows.push(...[
      ...all("SELECT 'm' AS kind, id, name, doc_cert_no, member_no FROM members WHERE name LIKE ? OR doc_cert_no LIKE ? OR member_no LIKE ? LIMIT 20", `%${q}%`, `%${q}%`, `${q}%`),
      ...all("SELECT 'g' AS kind, id, name, doc_cert_no, NULL AS member_no FROM guests WHERE name LIKE ? OR doc_cert_no LIKE ? LIMIT 10", `%${q}%`, `%${q}%`),
    ].filter(r => !seen.has(r.kind + r.id)));
  }
  return rows;
}
const personOption = r => ({ id: `${r.kind}:${r.id}`, name: r.name, doc_cert_no: r.doc_cert_no, label: `${r.name}（${r.kind === 'm' ? '會員 ' + r.member_no : '非會員'}／醫證 ${r.doc_cert_no || '—'}）` });
on('GET', '/api/admin/attendees', { staff: 'course' }, ctx => (ctx.q.q
  ? findPeople(ctx.q.q, true).slice(0, 30).map(personOption)
  : all("SELECT 'm' AS kind, id, name, doc_cert_no, member_no FROM members WHERE status = '正常' ORDER BY CAST(member_no AS INTEGER) LIMIT 15").map(personOption)));

on('GET', '/api/admin/courses/:id/attendance', { staff: 'course' }, ctx => {
  const course = C.getOne('courses', ctx.params.id);
  return {
    course,
    accreditations: all(`SELECT a.id, a.cert_no, a.credits, (SELECT name FROM codes WHERE id = a.society) AS society, (SELECT name FROM codes WHERE id = a.credit_dept) AS dept FROM accreditations a WHERE a.course_id = ? ORDER BY a.id`, course.id),
    attendees: all(ATT_SQL + ' WHERE a.course_id = ? ORDER BY a.checkin_at DESC, a.id DESC', course.id).map(attRow),
  };
});
on('POST', '/api/admin/courses/:id/checkin', { staff: 'course' }, ctx => {
  const course = get('SELECT id, name FROM courses WHERE id = ?', ctx.params.id);
  if (!course) throw new HttpError(404, '課程不存在');
  let kind = ctx.body.kind, pid = parseInt(ctx.body.person_id, 10);
  if (!kind) {
    const found = findPeople(ctx.body.q);
    if (!found.length) throw new HttpError(404, `查無「${str(ctx.body.q, 30)}」，非會員請先至「非會員資料」建檔`);
    if (found.length > 1) return { candidates: found.map(r => ({ kind: r.kind, person_id: r.id, label: personOption(r).label })) };
    kind = found[0].kind; pid = found[0].id;
  }
  if (!['m', 'g'].includes(kind) || !pid) throw new HttpError(400, '學員資料不正確');
  const person = get(`SELECT name FROM ${kind === 'm' ? 'members' : 'guests'} WHERE id = ?`, pid);
  if (!person) throw new HttpError(404, '學員不存在');
  if (get('SELECT id FROM attendance WHERE course_id = ? AND kind = ? AND person_id = ?', course.id, kind, pid)) return { duplicate: true, name: person.name };
  const at = nowStr();
  run('INSERT INTO attendance (course_id, kind, person_id, checkin_at) VALUES (?,?,?,?)', course.id, kind, pid, at);
  return { ok: true, name: person.name, time: at.slice(11, 16) };
});
on('DELETE', '/api/admin/attendance/:id', { staff: 'course' }, ctx => {
  run('DELETE FROM credit_grants WHERE attendance_id = ?', ctx.params.id);
  run('DELETE FROM attendance WHERE id = ?', ctx.params.id);
  C.audit(ctx.staff, '刪除', '簽到紀錄', ctx.params.id, null);
});
function grantData(id) {
  const ac = C.getOne('accreditations', id);
  if (!ac.course_id) throw new HttpError(400, '此認定字號尚未指定課程');
  const granted = new Set(all('SELECT attendance_id FROM credit_grants WHERE accreditation_id = ?', ac.id).map(r => r.attendance_id));
  const attendees = all(ATT_SQL + ' WHERE a.course_id = ? ORDER BY name', ac.course_id).map(r => ({ ...attRow(r), id_full: r.id_no, granted: granted.has(r.id) }));
  return { ac, attendees, any: granted.size > 0 };
}
on('GET', '/api/admin/accreditations/:id/grants', { staff: 'course' }, ctx => {
  const d = grantData(ctx.params.id);
  return { accreditation: d.ac, any: d.any, attendees: d.attendees.map(({ id_full, ...r }) => r) };
});
on('PUT', '/api/admin/accreditations/:id/grants', { staff: 'course' }, ctx => {
  const d = grantData(ctx.params.id);
  const valid = new Set(d.attendees.map(a => a.id));
  const ids = (Array.isArray(ctx.body.attendance_ids) ? ctx.body.attendance_ids : []).map(Number).filter(x => valid.has(x));
  tx(() => {
    run('DELETE FROM credit_grants WHERE accreditation_id = ?', d.ac.id);
    for (const aid of ids) run('INSERT INTO credit_grants (accreditation_id, attendance_id) VALUES (?,?)', d.ac.id, aid);
  });
  C.audit(ctx.staff, '修改', '學分認定名單', d.ac.id, `${d.ac.cert_no} 承認 ${ids.length} 人`);
  return { ok: true, count: ids.length };
});
on('GET', '/api/admin/accreditations/:id/grants-export', { staff: 'course' }, ctx => { // 取代原「學會磁片輸出」
  const d = grantData(ctx.params.id);
  const rows = d.attendees.filter(a => a.granted).map(a => ({ cert_no: d.ac.cert_no, society: d.ac.society__label, course: d.ac.course_id__label, name: a.name, id_no: a.id_full, doc_cert_no: a.doc_cert_no, credits: d.ac.credits }));
  C.audit(ctx.staff, '匯出', '學分認定名單', d.ac.id, `${d.ac.cert_no} ${rows.length} 人`);
  sendCsv(ctx.res, `學分申報_${d.ac.cert_no}.csv`, C.toCsv([['cert_no', '認定字號'], ['society', '醫學會'], ['course', '課程'], ['name', '姓名'], ['id_no', '身分證號'], ['doc_cert_no', '醫師證號'], ['credits', '學分數']], rows));
});

// ── 康樂活動報名結果 ──
const splitFields = s => String(s || '').split(/[,，、]/).map(x => x.trim()).filter(Boolean);
on('GET', '/api/admin/events/:id/registrations', { staff: 'web' }, ctx => {
  const ev = get('SELECT id, name, reg_fields, event_date FROM events WHERE id = ?', ctx.params.id);
  if (!ev) throw new HttpError(404, '活動不存在');
  const rows = all('SELECT r.id, r.data, r.created_at, m.name, m.member_no FROM event_regs r JOIN members m ON m.id = r.member_id WHERE r.event_id = ? ORDER BY r.id', ev.id).map(r => ({ ...r, data: safeJson(r.data) }));
  return { event: ev, fields: splitFields(ev.reg_fields), rows };
});

// ── 網站會員：會籍變更、密碼變更 ──
const CR_FIELDS = { email: '電子郵件', mobile: '手機', contact_zip: '通訊郵遞區號', contact_addr: '通訊地址', contact_tel: '通訊電話', home_zip: '戶籍郵遞區號', home_addr: '戶籍地址', home_tel: '戶籍電話', hospital_name: '服務院所' };
on('GET', '/api/admin/change-requests/:id', { staff: 'web|member' }, ctx => {
  const r = C.getOne('change_requests', ctx.params.id);
  const m = get('SELECT m.*, (SELECT name FROM hospitals WHERE id = m.hospital_id) AS hospital_name FROM members m WHERE m.id = ?', r.member_id) || {};
  return { request: r, diff: Object.entries(safeJson(r.data)).map(([k, v]) => ({ field: k, label: CR_FIELDS[k] || k, current: m[k] || '', requested: v, manual: k === 'hospital_name' })) };
});
on('POST', '/api/admin/change-requests/:id/handle', { staff: 'web|member' }, ctx => {
  const r = get('SELECT * FROM change_requests WHERE id = ?', ctx.params.id);
  if (!r) throw new HttpError(404, '資料不存在');
  const action = ctx.body.action;
  if (!['apply', 'done', 'reject'].includes(action)) throw new HttpError(400, '動作不正確');
  if (action === 'apply') {
    const data = safeJson(r.data);
    const keys = Object.keys(data).filter(k => CR_FIELDS[k] && k !== 'hospital_name');
    if (keys.length) run(`UPDATE members SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map(k => str(data[k], 200)), nowStr(), r.member_id);
    addMemberChange(r.member_id, changeTypeId('會員現況變更'), '網站會籍變更申請：' + keys.map(k => CR_FIELDS[k]).join('、'), ctx.staff.name);
  }
  run('UPDATE change_requests SET status = ?, handled_at = ?, handled_by = ?, reply = ?, updated_at = ? WHERE id = ?', action === 'reject' ? '退回' : '已處理', nowStr(), ctx.staff.name, str(ctx.body.reply, 300), nowStr(), r.id);
  C.audit(ctx.staff, { apply: '套用並完成', done: '標記完成', reject: '退回' }[action], '會籍變更', r.id, null);
});
on('GET', '/api/admin/webpw/search', { staff: 'web|member' }, ctx => {
  const q = str(ctx.q.q, 50);
  if (!q) return [];
  return all(`SELECT id, member_no, name, doc_cert_no, status, (web_password IS NOT NULL) AS has_pw FROM members WHERE member_no = ? OR doc_cert_no = ? OR name LIKE ? ORDER BY CAST(member_no AS INTEGER) LIMIT 50`, q, q, `%${q}%`);
});
on('POST', '/api/admin/webpw/:id', { staff: 'web|member' }, ctx => {
  const m = get('SELECT id, name, member_no FROM members WHERE id = ?', ctx.params.id);
  if (!m) throw new HttpError(404, '會員不存在');
  if (String(ctx.body.password || '').length < 8) throw new HttpError(400, '密碼至少需 8 碼');
  run('UPDATE members SET web_password = ? WHERE id = ?', hashPassword(ctx.body.password), m.id);
  run('DELETE FROM sessions WHERE kind = ? AND ref_id = ?', 'member', m.id);
  C.audit(ctx.staff, '重設網站密碼', '會員', m.id, `${m.name}（${m.member_no}）`);
});

// ── 總覽、設定、上傳、報表 ──
on('GET', '/api/admin/dashboard', { staff: true }, ctx => {
  const n = (sql, ...p) => get(sql, ...p).n;
  const Y = new Date().getFullYear() - 1911;
  return {
    stats: {
      members_active: n("SELECT COUNT(*) AS n FROM members WHERE status = '正常'"),
      unpaid: n("SELECT COUNT(*) AS n FROM members m WHERE m.status = '正常' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.member_id = m.id AND p.fee_type = '常年會費' AND p.year = ?)", Y),
      courses_upcoming: n('SELECT COUNT(*) AS n FROM courses WHERE course_date >= ?', today()),
      pending_requests: n("SELECT COUNT(*) AS n FROM change_requests WHERE status = '未處理'"),
      pending_ext: n('SELECT COUNT(*) AS n FROM ext_activities WHERE approved = 0 OR approved IS NULL'),
      manuscripts_open: n("SELECT COUNT(*) AS n FROM manuscripts WHERE status IN ('收稿','初審中','複審中','修改中')"),
    },
    year: Y,
    courses: all('SELECT id, name, course_date, start_time, lecturer FROM courses WHERE course_date >= ? ORDER BY course_date LIMIT 5', today()),
    recent: can(ctx.staff, 'admin') ? all('SELECT at, user, action, entity, summary FROM audit_log ORDER BY id DESC LIMIT 8') : [],
  };
});
on('GET', '/api/admin/settings', { staff: true }, ctx => Object.fromEntries(Object.keys(SETTINGS).filter(k => can(ctx.staff, SETTINGS[k].module)).map(k => [k, setting(k)])));
on('PUT', '/api/admin/settings', { staff: true }, ctx => {
  const changed = [];
  for (const [k, v] of Object.entries(ctx.body)) {
    const m = SETTINGS[k];
    if (!m) continue;
    requireModule(ctx.staff, m.module);
    if (m.type === 'file' && v && !/^\/uploads\/[^/\\]+$/.test(String(v))) throw new HttpError(400, '檔案路徑不正確');
    if (m.type === 'number' && v !== '' && Number.isNaN(Number(v))) throw new HttpError(400, `「${m.label}」需為數字`);
    setSetting(k, str(v, 2000)); changed.push(m.label);
  }
  C.audit(ctx.staff, '修改', '系統設定', null, changed.join('、'));
});
on('POST', '/api/admin/upload', { staff: true, raw: true }, async ctx => {
  let name = 'file';
  try { name = decodeURIComponent(String(ctx.req.headers['x-filename'] || 'file')); } catch { /* 保留預設檔名 */ }
  const extName = path.extname(name).toLowerCase();
  if (!ALLOWED_EXT.has(extName)) throw new HttpError(400, `不允許上傳此類型的檔案（${extName || '無副檔名'}）`);
  const buf = await readBody(ctx.req, 20 * 1024 * 1024);
  if (!buf.length) throw new HttpError(400, '檔案是空的');
  const safe = path.basename(name).replace(/[^\w.\-一-鿿（）()]/g, '_').slice(-80);
  const stored = crypto.randomBytes(8).toString('hex') + '-' + safe;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  return { path: '/uploads/' + stored, name: safe };
});
on('GET', '/api/admin/report/:name', { staff: true }, ctx => {
  const r = R.reports[ctx.params.name];
  if (!r) throw new HttpError(404, '報表不存在');
  requireModule(ctx.staff, r.module);
  for (const p of r.params) if (p.required && !ctx.q[p.name]) throw new HttpError(400, `請填寫「${p.label}」`);
  const out = r.run(ctx.q);
  return { title: r.label, signer: getSetting('cert_signer'), site: getSetting('site_name'), ...out };
});

// ═════════════════════════ 前台 API ═════════════════════════

const accessSql = member => (member ? '' : "AND access = '民眾'");
const pageOf = q => Math.max(parseInt(q.page, 10) || 1, 1);
function gate(row, member) {
  if (!row) throw new HttpError(404, '資料不存在');
  if (row.access === '會員' && !member) throw new HttpError(401, '此內容限會員閱讀，請先登入');
  return row;
}

// ── 會員登入／登出 ──
on('GET', '/api/site/me', ctx => ({ member: ctx.member ? { id: ctx.member.id, name: ctx.member.name, member_no: ctx.member.member_no } : null, settings: publicSettings() }));
on('POST', '/api/site/login', ctx => {
  const no = str(ctx.body.member_no, 30), key = 'm:' + no;
  throttleCheck(key);
  const m = get('SELECT id, name, status, web_password FROM members WHERE member_no = ?', no);
  if (!m || !verifyPassword(ctx.body.password, m.web_password)) { throttleFail(key); throw new HttpError(401, '會員證號或密碼錯誤'); }
  if (!['正常', '出國'].includes(m.status)) throw new HttpError(403, '此會籍目前無法登入，請洽公會');
  fails.delete(key);
  createSession(ctx.res, 'member', m.id);
  return { ok: true, name: m.name };
});
on('POST', '/api/site/logout', ctx => { if (ctx.member) live.kick('m:' + ctx.member.id); destroySession(ctx.req, ctx.res, 'member'); });

// ── 公開內容 ──
// 線上課程的教室狀態（實體課程為 NULL）
const LIVE_STATUS = "(CASE WHEN c.mode IN ('線上直播', '實體＋線上') THEN COALESCE((SELECT r.status FROM live_rooms r WHERE r.course_id = c.id), '未開始') END)";
on('GET', '/api/site/home', ctx => ({
  news: all(`SELECT id, title, category, publish_date, access FROM news WHERE published = 1 ${accessSql(ctx.member)} ORDER BY publish_date DESC, id DESC LIMIT 7`),
  courses: all(`SELECT c.id, c.name, c.course_date, c.start_time, c.lecturer, c.hours, c.mode, ${LIVE_STATUS} AS live_status FROM courses c WHERE c.published = 1 AND c.course_date >= ? ORDER BY c.course_date LIMIT 4`, today()),
  live_now: all(`SELECT c.id, c.name, c.lecturer FROM courses c JOIN live_rooms r ON r.course_id = c.id WHERE c.published = 1 AND r.status = '上課中' AND c.mode IN ('線上直播', '實體＋線上') ORDER BY c.course_date DESC LIMIT 3`),
  events: all('SELECT id, name, event_date, location, reg_deadline FROM events WHERE published = 1 AND event_date >= ? ORDER BY event_date LIMIT 2', today()),
  lectures: all(`SELECT id, title, author, publish_date, access FROM lectures WHERE published = 1 ${accessSql(ctx.member)} ORDER BY publish_date DESC LIMIT 3`),
}));
on('GET', '/api/site/news', ctx => {
  const w = [`published = 1 ${accessSql(ctx.member)}`], p = [];
  if (ctx.q.category) { w.push('AND category = ?'); p.push(ctx.q.category); }
  const where = 'WHERE ' + w.join(' ');
  return {
    total: get(`SELECT COUNT(*) AS n FROM news ${where}`, ...p).n, size: 10,
    rows: all(`SELECT id, title, category, publish_date, access FROM news ${where} ORDER BY publish_date DESC, id DESC LIMIT 10 OFFSET ?`, ...p, (pageOf(ctx.q) - 1) * 10),
  };
});
on('GET', '/api/site/news/:id', ctx => gate(get('SELECT id, title, category, access, publish_date, body, attachment FROM news WHERE id = ? AND published = 1', ctx.params.id), ctx.member));
on('GET', '/api/site/lectures', ctx => all(`SELECT id, title, author, source, access, publish_date, (SELECT name FROM codes WHERE id = sub_dept) AS dept FROM lectures WHERE published = 1 ${accessSql(ctx.member)} ORDER BY publish_date DESC, id DESC`));
on('GET', '/api/site/lectures/:id', ctx => gate(get('SELECT id, title, author, source, access, publish_date, body, attachment, (SELECT name FROM codes WHERE id = sub_dept) AS dept FROM lectures WHERE id = ? AND published = 1', ctx.params.id), ctx.member));
on('GET', '/api/site/forms', () => all('SELECT id, description, file, help_file FROM forms ORDER BY sort, id DESC'));
on('GET', '/api/site/laws', ctx => all(`SELECT id, description, publish_date, url, file FROM laws WHERE 1 = 1 ${accessSql(ctx.member)} ORDER BY publish_date DESC, id DESC`));
on('GET', '/api/site/health-centers', () => all('SELECT id, district, name, address, tel, url FROM health_centers ORDER BY sort, id'));
on('GET', '/api/site/links', () => all('SELECT l.id, l.name, l.url, l.description, (SELECT name FROM codes WHERE id = l.category) AS category FROM links l ORDER BY l.category, l.id'));
on('GET', '/api/site/officers', () => all(`SELECT o.id, o.term, o.intro, o.photo, m.name, (SELECT name FROM codes WHERE id = o.org) AS org, (SELECT name FROM codes WHERE id = o.position) AS position,
  (SELECT name FROM hospitals WHERE id = m.hospital_id) AS hospital FROM officers o JOIN members m ON m.id = o.member_id WHERE o.show_web = 1 ORDER BY o.sort, o.id`));
on('GET', '/api/site/page/:slug', ctx => { const r = get('SELECT slug, title, body FROM pages WHERE slug = ?', ctx.params.slug); if (!r) throw new HttpError(404, '頁面不存在'); return r; });

// ── 學術活動 ──
const ACC_LIST = "(SELECT group_concat(a.cert_no || '（' || a.credits || ' 學分）', '、') FROM accreditations a WHERE a.course_id = c.id)";
on('GET', '/api/site/courses', ctx => all(`SELECT c.id, c.name, c.course_date, c.start_time, c.hours, c.lecturer, c.location, c.mode, ${LIVE_STATUS} AS live_status, ${ACC_LIST} AS accs FROM courses c
  WHERE c.published = 1 AND c.course_date ${ctx.q.when === 'past' ? '<' : '>='} ? ORDER BY c.course_date ${ctx.q.when === 'past' ? 'DESC' : 'ASC'} LIMIT 100`, today()));
on('GET', '/api/site/courses/:id', ctx => {
  const c = get(`SELECT c.id, c.name, c.code, c.course_date, c.start_time, c.hours, c.lecturer, c.lecturer_title, c.location, c.summary, c.mode, ${LIVE_STATUS} AS live_status, c.file1, c.file2, c.file3 FROM courses c WHERE c.id = ? AND c.published = 1`, ctx.params.id);
  if (!c) throw new HttpError(404, '課程不存在');
  const files = [c.file1, c.file2, c.file3].filter(Boolean);
  delete c.file1; delete c.file2; delete c.file3;
  return {
    course: c, files: ctx.member ? files : [], files_locked: !ctx.member && files.length > 0,
    accreditations: all('SELECT a.cert_no, a.credits, (SELECT name FROM codes WHERE id = a.society) AS society, (SELECT name FROM codes WHERE id = a.credit_dept) AS dept FROM accreditations a WHERE a.course_id = ? ORDER BY a.id', c.id),
  };
});
on('GET', '/api/site/activities', () => all('SELECT id, org_name, activity_name, activity_date, location, credits, content FROM ext_activities WHERE approved = 1 AND activity_date >= ? ORDER BY activity_date LIMIT 100', today()));
const extRate = new Map();
on('POST', '/api/site/activities', ctx => { // 其他單位登錄活動，需經後台核准才公佈
  const ip = ctx.req.socket.remoteAddress || '', now = Date.now();
  const hits = (extRate.get(ip) || []).filter(t => now - t < 3600000);
  if (hits.length >= 5) throw new HttpError(429, '送出次數過多，請稍後再試');
  const b = ctx.body, d = { org_name: str(b.org_name, 100), contact: str(b.contact, 50), contact_tel: str(b.contact_tel, 30), contact_email: str(b.contact_email, 100), activity_name: str(b.activity_name, 150), activity_date: str(b.activity_date, 10), location: str(b.location, 150), credits: str(b.credits, 100), content: str(b.content, 3000) };
  for (const [k, label] of [['org_name', '申請單位名稱'], ['contact', '聯絡人'], ['contact_tel', '聯絡電話'], ['activity_name', '活動名稱'], ['activity_date', '活動日期']]) if (!d[k]) throw new HttpError(400, `請填寫「${label}」`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.activity_date)) throw new HttpError(400, '活動日期格式不正確');
  const ks = Object.keys(d);
  run(`INSERT INTO ext_activities (${ks.join(',')}, approved, created_at, updated_at) VALUES (${ks.map(() => '?').join(',')}, 0, ?, ?)`, ...ks.map(k => d[k]), nowStr(), nowStr());
  hits.push(now); extRate.set(ip, hits);
});

// ── 康樂活動 ──
on('GET', '/api/site/events', () => all("SELECT id, name, location, event_date, reg_deadline, (results IS NOT NULL AND results <> '') AS has_results FROM events WHERE published = 1 ORDER BY event_date DESC LIMIT 100"));
function eventDetail(id, member) {
  const ev = get('SELECT id, name, location, event_date, reg_deadline, reg_fields, content, results FROM events WHERE id = ? AND published = 1', id);
  if (!ev) throw new HttpError(404, '活動不存在');
  const mine = member ? get('SELECT data, created_at FROM event_regs WHERE event_id = ? AND member_id = ?', ev.id, member.id) : null;
  return { event: { ...ev, reg_fields: splitFields(ev.reg_fields) }, open: today() <= ev.reg_deadline, count: get('SELECT COUNT(*) AS n FROM event_regs WHERE event_id = ?', ev.id).n, my_reg: mine ? { data: safeJson(mine.data), created_at: mine.created_at } : null };
}
on('GET', '/api/site/events/:id', ctx => eventDetail(ctx.params.id, ctx.member));
on('POST', '/api/site/events/:id/register', { member: true }, ctx => {
  const d = eventDetail(ctx.params.id, ctx.member);
  if (!d.open) throw new HttpError(400, '報名已截止');
  const data = {};
  for (const f of d.event.reg_fields) { data[f] = str((ctx.body.data || {})[f], 200); if (!data[f]) throw new HttpError(400, `請填寫「${f}」`); }
  run('INSERT INTO event_regs (event_id, member_id, data, created_at) VALUES (?,?,?,?) ON CONFLICT(event_id, member_id) DO UPDATE SET data = excluded.data', d.event.id, ctx.member.id, JSON.stringify(data), nowStr());
});
on('DELETE', '/api/site/events/:id/register', { member: true }, ctx => {
  const d = eventDetail(ctx.params.id, ctx.member);
  if (!d.open) throw new HttpError(400, '報名已截止，如需取消請洽公會');
  run('DELETE FROM event_regs WHERE event_id = ? AND member_id = ?', d.event.id, ctx.member.id);
});

// ── 癌症諮詢 ──
on('GET', '/api/site/cancer', () => ({
  articles: all('SELECT id, title, author, publish_date FROM cancer_articles WHERE published = 1 ORDER BY publish_date DESC, id DESC'),
  links: all('SELECT l.id, l.name, l.url, l.description, (SELECT name FROM codes WHERE id = l.category) AS category FROM cancer_links l ORDER BY l.category, l.id'),
  hospitals: all('SELECT id, name, tel, url, address, description FROM cancer_hospitals ORDER BY id'),
}));
on('GET', '/api/site/cancer/articles/:id', ctx => { const r = get('SELECT id, title, author, publish_date, body FROM cancer_articles WHERE id = ? AND published = 1', ctx.params.id); if (!r) throw new HttpError(404, '文章不存在'); return r; });

// ── 討論區（會員討論區需登入才能閱讀；癌症討論區公開閱讀、會員發文）──
const BOARD_TYPE = { member: '會員討論區', cancer: '癌症討論區' };
function boardFor(id, member) {
  const b = get('SELECT id, name, description, board_type FROM forum_boards WHERE id = ?', id);
  if (!b) throw new HttpError(404, '討論區不存在');
  if (b.board_type === '會員討論區' && !member) throw new HttpError(401, '會員討論區需登入後才能閱讀');
  return b;
}
on('GET', '/api/site/forum/:type', ctx => {
  const type = BOARD_TYPE[ctx.params.type];
  if (!type) throw new HttpError(404, '討論區不存在');
  if (type === '會員討論區' && !ctx.member) throw new HttpError(401, '會員討論區需登入後才能閱讀');
  return all(`SELECT b.id, b.name, b.description, (SELECT COUNT(*) FROM forum_posts p WHERE p.board_id = b.id AND p.parent_id IS NULL) AS topics,
    (SELECT MAX(posted_at) FROM forum_posts p WHERE p.board_id = b.id) AS last_post FROM forum_boards b WHERE b.board_type = ? ORDER BY b.sort, b.id`, type);
});
on('GET', '/api/site/boards/:id', ctx => {
  const b = boardFor(ctx.params.id, ctx.member);
  return { board: b, topics: all(`SELECT p.id, p.title, p.author_name, p.posted_at, (SELECT COUNT(*) FROM forum_posts r WHERE r.parent_id = p.id) AS replies,
    COALESCE((SELECT MAX(posted_at) FROM forum_posts r WHERE r.parent_id = p.id), p.posted_at) AS last_at FROM forum_posts p WHERE p.board_id = ? AND p.parent_id IS NULL ORDER BY last_at DESC LIMIT 200`, b.id) };
});
on('GET', '/api/site/topics/:id', ctx => {
  const t = get('SELECT id, board_id, title, body, author_name, posted_at FROM forum_posts WHERE id = ? AND parent_id IS NULL', ctx.params.id);
  if (!t) throw new HttpError(404, '文章不存在');
  return { board: boardFor(t.board_id, ctx.member), topic: t, replies: all('SELECT id, body, author_name, posted_at FROM forum_posts WHERE parent_id = ? ORDER BY id', t.id) };
});
function addPost(member, boardId, parentId, title, body) {
  body = str(body, 5000);
  if (!body) throw new HttpError(400, '請輸入內文');
  if (!parentId && !title) throw new HttpError(400, '請輸入標題');
  const now = nowStr();
  return run('INSERT INTO forum_posts (board_id, parent_id, title, body, author_name, posted_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', boardId, parentId, parentId ? null : title, body, member.name, now, now, now).id;
}
on('POST', '/api/site/boards/:id/topics', { member: true }, ctx => ({ id: addPost(ctx.member, boardFor(ctx.params.id, ctx.member).id, null, str(ctx.body.title, 100), ctx.body.body) }));
on('POST', '/api/site/topics/:id/replies', { member: true }, ctx => {
  const t = get('SELECT id, board_id FROM forum_posts WHERE id = ? AND parent_id IS NULL', ctx.params.id);
  if (!t) throw new HttpError(404, '文章不存在');
  boardFor(t.board_id, ctx.member);
  return { id: addPost(ctx.member, t.board_id, t.id, null, ctx.body.body) };
});

// ── 會員專區 ──
on('GET', '/api/site/my/home', { member: true }, ctx => {
  const Y = new Date().getFullYear() - 1911;
  return {
    year: Y,
    paid: !!get("SELECT 1 AS x FROM payments WHERE member_id = ? AND fee_type = '常年會費' AND year = ?", ctx.member.id, Y),
    shortcuts: all('SELECT s.id, s.title, s.url, (SELECT name FROM codes WHERE id = s.category) AS category FROM shortcuts s ORDER BY s.category, s.sort, s.id'),
    notices: all("SELECT id, title, category, publish_date FROM news WHERE published = 1 AND access = '會員' ORDER BY publish_date DESC LIMIT 5"),
    pending: get("SELECT COUNT(*) AS n FROM change_requests WHERE member_id = ? AND status = '未處理'", ctx.member.id).n,
  };
});
on('GET', '/api/site/my/profile', { member: true }, ctx => {
  const m = C.getOne('members', ctx.member.id);
  const keys = ['member_no', 'name', 'name_en', 'gender', 'birthday', 'email', 'mobile', 'contact_zip', 'contact_addr', 'contact_tel', 'home_zip', 'home_addr', 'home_tel', 'doc_cert_no', 'join_date', 'status', 'group_no', 'practice_type'];
  const profile = Object.fromEntries(keys.map(k => [k, m[k]]));
  Object.assign(profile, { hospital_name: m.hospital_id__label, district: m.district__label, sub_dept: m.sub_dept__label, education: m.education__label, specialties: C.displayValue(entities.members.fields.find(f => f.name === 'specialties'), m) });
  const requests = all('SELECT id, submitted_at, data, note, status, handled_at, reply FROM change_requests WHERE member_id = ? ORDER BY id DESC LIMIT 10', ctx.member.id)
    .map(r => ({ ...r, data: Object.entries(safeJson(r.data)).map(([k, v]) => ({ label: CR_FIELDS[k] || k, value: v })) }));
  return { profile, requests, fields: CR_FIELDS };
});
on('POST', '/api/site/my/change-request', { member: true }, ctx => {
  const m = get('SELECT m.*, (SELECT name FROM hospitals WHERE id = m.hospital_id) AS hospital_name FROM members m WHERE m.id = ?', ctx.member.id);
  const data = {};
  for (const k of Object.keys(CR_FIELDS)) { const v = str((ctx.body.changes || {})[k], 200); if (v && v !== String(m[k] || '')) data[k] = v; }
  if (!Object.keys(data).length) throw new HttpError(400, '沒有任何欄位變更');
  if (get("SELECT COUNT(*) AS n FROM change_requests WHERE member_id = ? AND status = '未處理'", m.id).n >= 3) throw new HttpError(400, '您已有多筆申請處理中，請待公會處理後再送出');
  const now = nowStr();
  run("INSERT INTO change_requests (member_id, submitted_at, data, note, status, created_at, updated_at) VALUES (?,?,?,?,'未處理',?,?)", m.id, now, JSON.stringify(data), str(ctx.body.note, 300), now, now);
});
on('GET', '/api/site/my/payments', { member: true }, ctx => all('SELECT fee_type, year, amount, paid_date, receipt_no FROM payments WHERE member_id = ? ORDER BY paid_date DESC, id DESC', ctx.member.id));
on('GET', '/api/site/my/credits', { member: true }, ctx => all(`SELECT c.id, c.name, c.course_date, c.hours, a.checkin_at, COALESCE(a.method, '現場') AS method,
  (SELECT group_concat(ac.cert_no || '（' || ac.credits || ' 學分）', '、') FROM credit_grants g JOIN accreditations ac ON ac.id = g.accreditation_id WHERE g.attendance_id = a.id) AS credits,
  (SELECT SUM(ac.credits) FROM credit_grants g JOIN accreditations ac ON ac.id = g.accreditation_id WHERE g.attendance_id = a.id) AS credit_sum
  FROM attendance a JOIN courses c ON c.id = a.course_id WHERE a.kind = 'm' AND a.person_id = ? ORDER BY c.course_date DESC`, ctx.member.id));
on('GET', '/api/site/my/registrations', { member: true }, ctx => all('SELECT e.id, e.name, e.event_date, e.location, e.reg_deadline, r.data, r.created_at FROM event_regs r JOIN events e ON e.id = r.event_id WHERE r.member_id = ? ORDER BY e.event_date DESC', ctx.member.id)
  .map(r => ({ ...r, data: safeJson(r.data) })));
on('POST', '/api/site/my/password', { member: true }, ctx => {
  const m = get('SELECT web_password FROM members WHERE id = ?', ctx.member.id);
  if (!verifyPassword(ctx.body.old, m.web_password)) throw new HttpError(400, '目前密碼不正確');
  if (String(ctx.body.new || '').length < 8) throw new HttpError(400, '新密碼至少需 8 碼');
  run('UPDATE members SET web_password = ? WHERE id = ?', hashPassword(ctx.body.new), ctx.member.id);
});

// ═════════════════════════ 線上教室（遠端即時教學）═════════════════════════
live.register({ on, SEC, str, staffFromReq, memberFromReq, can, createSession, readSession, setting });

server.listen(PORT, () => {
  console.log(`台北市醫師公會網站系統已啟動`);
  console.log(`  前台：http://localhost:${PORT}/`);
  console.log(`  後台：http://localhost:${PORT}/admin`);
  if (seeded) console.log(`  已建立示範資料，初始帳號請見：${path.join(DATA_DIR, '初始帳號.txt')}`);
});
