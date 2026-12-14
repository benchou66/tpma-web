'use strict';
// 線上教室（遠端即時教學）
// ・即時訊息（上課狀態、聊天、提問、點名、在線名單）用 Server-Sent Events 推送，瀏覽器以一般 POST 回傳。
// ・影音由講師的瀏覽器以 WebRTC 直接傳給每位學員；伺服器只負責轉送連線訊號，不經手影音。
// ・學員在線時間由伺服器依連線狀態累計，不採信瀏覽器回報的數字。
const crypto = require('crypto');
const { run, get, all, nowStr } = require('./db');
const { HttpError, audit } = require('./crud');

const ONLINE_MODES = ['線上直播', '實體＋線上'];
const TICK = 15;                 // 秒：累計在線時間與保持連線的間隔
const MAX_TABS_PER_PERSON = 3;   // 同一人同一堂課最多同時開幾個教室分頁
const MAX_CLIENTS_PER_ROOM = 3000;
const SIGNAL_TYPES = ['ready', 'offer', 'answer', 'candidate', 'full'];

const rooms = new Map(); // courseId → { clients: Map<clientId, client>, broadcaster, media, rollcall, announceTimer }
function room(id) {
  let r = rooms.get(id);
  if (!r) { r = { clients: new Map(), broadcaster: null, media: { video: false, audio: false, screen: false }, rollcall: null, announceTimer: null }; rooms.set(id, r); }
  return r;
}
const newKey = () => crypto.randomBytes(18).toString('base64url');
const clamp = (n, lo, hi, dflt) => { n = Number(n); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : dflt; };
const toMs = s => Date.parse(String(s || '').replace(' ', 'T'));

function emit(client, event, data) {
  try { client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 連線已關閉 */ }
}
function broadcast(courseId, event, data, role) {
  const rm = rooms.get(courseId); if (!rm) return;
  for (const c of rm.clients.values()) if (!role || c.role === role) emit(c, event, data);
}
const viewerIds = rm => [...new Set([...rm.clients.values()].filter(c => c.role === 'viewer').map(c => c.memberId))];
const onlineCount = courseId => { const rm = rooms.get(courseId); return rm ? viewerIds(rm).length : 0; };

// 在線人數與名單：短時間內多人進出時合併成一次通知
function announce(courseId) {
  const rm = rooms.get(courseId); if (!rm || rm.announceTimer) return;
  rm.announceTimer = setTimeout(() => {
    rm.announceTimer = null;
    const cs = [...rm.clients.values()];
    const viewers = cs.filter(c => c.role === 'viewer');
    broadcast(courseId, 'presence', { online: new Set(viewers.map(c => c.memberId)).size, hostOnline: cs.some(c => c.role === 'host') });
    broadcast(courseId, 'roster', { viewers: viewers.map(c => ({ id: c.id, name: c.name, memberNo: c.memberNo })) }, 'host');
  }, 300);
}

// 點名收尾：時限到或提早結束上課時呼叫；同一次點名只會收尾一次
function rollcallResult(courseId, id, active) {
  const r = get('SELECT r.id, r.online, r.seconds, r.started_at, (SELECT COUNT(*) FROM live_rollcall_acks a WHERE a.rollcall_id = r.id) AS acks FROM live_rollcalls r WHERE r.id = ?', id);
  if (r) broadcast(courseId, 'rollcall-result', { ...r, active }, 'host');
}
function closeRollcall(courseId, id) {
  const rm = rooms.get(courseId);
  if (!rm || !rm.rollcall || rm.rollcall.id !== id) return;
  clearTimeout(rm.rollcall.timer); rm.rollcall = null;
  broadcast(courseId, 'rollcall-end', { id }, 'viewer');
  rollcallResult(courseId, id, false);
}

function endClass(courseId, by) {
  const now = nowStr();
  run("UPDATE live_rooms SET status = '已結束', ended_at = ? WHERE course_id = ?", now, courseId);
  const rm = rooms.get(courseId);
  if (rm && rm.rollcall) closeRollcall(courseId, rm.rollcall.id);
  if (rm) { rm.broadcaster = null; rm.media = { video: false, audio: false, screen: false }; }
  broadcast(courseId, 'status', { status: '已結束', ended_at: now });
  broadcast(courseId, 'media', { broadcaster: null, video: false, audio: false, screen: false });
  const c = get('SELECT name FROM courses WHERE id = ?', courseId);
  audit({ name: by }, '結束上課', '線上教室', courseId, c && c.name);
}

// 取得（必要時建立）教室狀態；講師忘記按「結束上課」時，超過排定時數 4 小時自動結束
function roomRow(course) {
  let r = get('SELECT * FROM live_rooms WHERE course_id = ?', course.id);
  if (!r) {
    run("INSERT INTO live_rooms (course_id, status, host_key, seconds) VALUES (?, '未開始', ?, 0)", course.id, newKey());
    r = get('SELECT * FROM live_rooms WHERE course_id = ?', course.id);
  }
  if (r.status === '上課中' && r.started_at && Date.now() - toMs(r.started_at) > ((Number(course.hours) || 2) + 4) * 3600e3) {
    endClass(course.id, '系統（逾時自動結束）');
    r = get('SELECT * FROM live_rooms WHERE course_id = ?', course.id);
  }
  return r;
}

// 每 15 秒：保持連線、累計上課時間與每位在線學員的時間
setInterval(() => {
  const now = nowStr();
  for (const [cid, rm] of rooms) {
    if (!rm.clients.size) { rooms.delete(cid); continue; }
    for (const c of rm.clients.values()) { try { c.res.write(': ping\n\n'); } catch { /* 忽略 */ } }
    const course = get('SELECT id, hours FROM courses WHERE id = ?', cid);
    if (!course) continue;
    if (roomRow(course).status !== '上課中') continue;
    run('UPDATE live_rooms SET seconds = COALESCE(seconds, 0) + ? WHERE course_id = ?', TICK, cid);
    const ids = viewerIds(rm);
    if (ids.length) run(`UPDATE live_presence SET seconds = COALESCE(seconds, 0) + ?, last_seen = ? WHERE course_id = ? AND member_id IN (${ids.map(() => '?').join(',')})`, TICK, now, cid, ...ids);
  }
}, TICK * 1000).unref();

// 登出時中斷該使用者的教室連線
function kick(key) {
  for (const rm of rooms.values()) for (const c of rm.clients.values()) if (c.key === key) { try { c.res.end(); } catch { /* 忽略 */ } }
}

function register({ on, SEC, str, staffFromReq, memberFromReq, can, createSession, readSession, setting }) {
  const courseOf = id => {
    const c = get('SELECT id, name, code, course_date, start_time, hours, lecturer, lecturer_title, location, mode, live_url, published, file1, file2, file3 FROM courses WHERE id = ?', parseInt(id, 10) || 0);
    if (!c || !ONLINE_MODES.includes(c.mode)) throw new HttpError(404, '此課程沒有開放線上教室');
    return c;
  };
  // 以哪個身分進教室由畫面指定（講師端／學員端），伺服器再確認是否有該身分的資格
  function identify(req, course, as) {
    if (as === 'host') {
      const staff = staffFromReq(req);
      if (staff && can(staff, 'course')) return { role: 'host', key: 's:' + staff.id, name: `${staff.name}（公會）` };
      const hs = readSession(req, 'host');
      if (hs && hs.ref_id === course.id) return { role: 'host', key: 'h:' + course.id, name: course.lecturer || '講師' };
      throw new HttpError(401, '請使用公會提供的講師連結進入');
    }
    const m = memberFromReq(req);
    if (!m) throw new HttpError(401, '請先登入會員');
    if (!course.published) throw new HttpError(404, '此課程沒有開放線上教室');
    return { role: 'viewer', key: 'm:' + m.id, name: m.name, memberId: m.id, memberNo: m.member_no };
  }
  const requireHost = me => { if (me.role !== 'host') throw new HttpError(403, '只有講師端可以使用此功能'); };
  const ownClient = (rm, me, id) => {
    const c = rm.clients.get(String(id || ''));
    if (!c || c.key !== me.key || c.role !== me.role) throw new HttpError(409, '教室連線已中斷，請重新整理頁面');
    return c;
  };
  const iceServers = () => String(setting('live_ice_servers') || '').split(/\r?\n/).map(s => s.trim()).filter(s => /^(stuns?|turns?):/i.test(s)).slice(0, 8)
    .map(line => { const [urls, username, credential] = line.split('|').map(x => x.trim()); return username ? { urls, username, credential: credential || '' } : { urls }; });
  const msgOut = m => ({ id: m.id, kind: m.kind, role: m.role, author: m.author, body: m.body, at: m.at, hidden: m.hidden ? 1 : 0, answered: m.answered ? 1 : 0 });
  const messagesFor = (courseId, isHost) => all(`SELECT * FROM (SELECT * FROM live_messages WHERE course_id = ? ${isHost ? '' : 'AND hidden = 0'} ORDER BY id DESC LIMIT 200) ORDER BY id`, courseId).map(msgOut);
  const rollcallList = courseId => all('SELECT r.id, r.started_at, r.seconds, r.online, (SELECT COUNT(*) FROM live_rollcall_acks a WHERE a.rollcall_id = r.id) AS acks FROM live_rollcalls r WHERE r.course_id = ? ORDER BY r.id', courseId);
  const mine = (courseId, memberId) => {
    const p = get('SELECT first_join, seconds FROM live_presence WHERE course_id = ? AND member_id = ?', courseId, memberId) || { seconds: 0 };
    const n = get('SELECT COUNT(*) AS n FROM live_rollcalls WHERE course_id = ?', courseId).n;
    const a = get('SELECT COUNT(*) AS n FROM live_rollcall_acks a JOIN live_rollcalls r ON r.id = a.rollcall_id WHERE r.course_id = ? AND a.member_id = ?', courseId, memberId).n;
    const att = get("SELECT method FROM attendance WHERE course_id = ? AND kind = 'm' AND person_id = ?", courseId, memberId);
    return { seconds: p.seconds || 0, first_join: p.first_join || null, rollcalls: n, acks: a, attended: !!att };
  };
  const activeRollcall = (rm, memberId) => {
    const rc = rm.rollcall;
    if (!rc || rc.endsAt <= Date.now()) return null;
    if (memberId && get('SELECT 1 AS x FROM live_rollcall_acks WHERE rollcall_id = ? AND member_id = ?', rc.id, memberId)) return null;
    return { id: rc.id, seconds: Math.ceil((rc.endsAt - Date.now()) / 1000) };
  };

  // ── 教室狀態（進入教室時讀一次）──
  on('GET', '/api/live/:id/state', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, ctx.q.as), rr = roomRow(course), isHost = me.role === 'host';
    const out = {
      role: me.role, name: me.name,
      course: { id: course.id, name: course.name, course_date: course.course_date, start_time: course.start_time, hours: course.hours, lecturer: course.lecturer, lecturer_title: course.lecturer_title, location: course.location, mode: course.mode, live_url: course.live_url || '' },
      files: [course.file1, course.file2, course.file3].filter(Boolean),
      status: rr.status, started_at: rr.started_at, ended_at: rr.ended_at, live_seconds: rr.seconds || 0,
      builtin: !course.live_url, ice: iceServers(), max_viewers: clamp(setting('live_max_viewers'), 1, 300, 30),
      messages: messagesFor(course.id, isHost),
    };
    if (isHost) out.rollcalls = rollcallList(course.id); else out.mine = mine(course.id, me.memberId);
    return out;
  });

  on('GET', '/api/live/:id/mine', ctx => { // 學員端定時更新自己的在線時間
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'viewer');
    return mine(course.id, me.memberId);
  });

  // ── 講師連結登入（連結內含一次性產生的金鑰，可在後台重新產生使舊連結失效）──
  on('POST', '/api/live/:id/host-login', ctx => {
    const course = courseOf(ctx.params.id), rr = roomRow(course);
    const a = Buffer.from(String(ctx.body.key || '')), b = Buffer.from(String(rr.host_key || ''));
    if (!b.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, '講師連結無效或已更換，請向公會索取新的連結');
    createSession(ctx.res, 'host', course.id);
    audit({ name: course.lecturer || '講師' }, '講師連結登入', '線上教室', course.id, course.name);
    return { ok: true };
  });

  // ── 即時事件串流 ──
  on('GET', '/api/live/:id/events', { stream: true }, ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, ctx.q.as), rr = roomRow(course), rm = room(course.id);
    if (rm.clients.size >= MAX_CLIENTS_PER_ROOM) throw new HttpError(503, '教室連線數已達上限，請稍後再試');
    const mineOpen = [...rm.clients.values()].filter(c => c.key === me.key && c.role === me.role);
    while (mineOpen.length >= MAX_TABS_PER_PERSON) {
      const old = mineOpen.shift();
      emit(old, 'replaced', {});
      rm.clients.delete(old.id);
      try { old.res.end(); } catch { /* 忽略 */ }
      if (old.role === 'viewer') broadcast(course.id, 'peer-leave', { id: old.id }, 'host');
    }
    const { req, res } = ctx;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive', ...SEC });
    res.write('retry: 3000\n\n');
    res.on('error', () => {});
    const client = { id: crypto.randomBytes(8).toString('hex'), role: me.role, key: me.key, name: me.name, memberId: me.memberId || null, memberNo: me.memberNo || null, res };
    rm.clients.set(client.id, client);
    if (client.role === 'viewer') {
      const now = nowStr();
      run('INSERT OR IGNORE INTO live_presence (course_id, member_id, first_join, last_seen, seconds) VALUES (?,?,?,?,0)', course.id, client.memberId, now, now);
      run('UPDATE live_presence SET last_seen = ? WHERE course_id = ? AND member_id = ?', now, course.id, client.memberId);
    }
    emit(client, 'hello', { clientId: client.id, role: client.role, status: rr.status, media: { broadcaster: rm.broadcaster, ...rm.media }, rollcall: client.role === 'viewer' ? activeRollcall(rm, client.memberId) : null });
    announce(course.id);
    req.on('close', () => {
      if (rm.clients.get(client.id) !== client) return;
      rm.clients.delete(client.id);
      if (rm.broadcaster === client.id) { rm.broadcaster = null; rm.media = { video: false, audio: false, screen: false }; broadcast(course.id, 'media', { broadcaster: null, ...rm.media }); }
      if (client.role === 'viewer') broadcast(course.id, 'peer-leave', { id: client.id }, 'host');
      announce(course.id);
    });
  });

  // ── 開始／結束上課 ──
  on('POST', '/api/live/:id/start', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'host'), rr = roomRow(course);
    if (rr.status === '上課中') return { status: rr.status };
    const now = nowStr();
    run("UPDATE live_rooms SET status = '上課中', started_at = ?, ended_at = NULL WHERE course_id = ?", now, course.id);
    broadcast(course.id, 'status', { status: '上課中', started_at: now });
    audit({ name: me.name }, '開始上課', '線上教室', course.id, course.name);
    return { status: '上課中' };
  });
  on('POST', '/api/live/:id/end', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'host'), rr = roomRow(course);
    if (rr.status === '上課中') endClass(course.id, me.name);
    return { status: '已結束' };
  });

  // ── 直播畫面狀態：誰在播、鏡頭／麥克風／螢幕分享是否開啟 ──
  on('POST', '/api/live/:id/media', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'host'), rm = room(course.id), from = ownClient(rm, me, ctx.body.from);
    if (course.live_url) throw new HttpError(409, '此課程使用外部視訊會議，不提供內建直播');
    const b = ctx.body, any = !!(b.video || b.audio);
    if (!any) { if (rm.broadcaster === from.id) { rm.broadcaster = null; rm.media = { video: false, audio: false, screen: false }; } }
    else { rm.broadcaster = from.id; rm.media = { video: !!b.video, audio: !!b.audio, screen: !!b.screen }; }
    broadcast(course.id, 'media', { broadcaster: rm.broadcaster, ...rm.media });
    return { broadcaster: rm.broadcaster };
  });

  // ── WebRTC 連線訊號轉送（學員只能送給目前的直播者；講師端只能送給學員）──
  on('POST', '/api/live/:id/signal', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, ctx.body.as), rm = room(course.id), from = ownClient(rm, me, ctx.body.from);
    const data = ctx.body.data;
    if (!data || typeof data !== 'object' || !SIGNAL_TYPES.includes(data.type)) throw new HttpError(400, '訊號格式不正確');
    if (JSON.stringify(data).length > 60000) throw new HttpError(413, '訊號資料過大');
    let to;
    if (me.role === 'viewer') to = rm.clients.get(rm.broadcaster);
    else { to = rm.clients.get(String(ctx.body.to || '')); if (to && to.role !== 'viewer') to = null; }
    if (!to) return { delivered: false };
    emit(to, 'signal', { from: from.id, data });
    return { delivered: true };
  });

  // ── 聊天與提問 ──
  const lastPost = new Map();
  on('POST', '/api/live/:id/chat', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, ctx.body.as), rr = roomRow(course);
    const text = str(ctx.body.text, 500);
    if (!text) throw new HttpError(400, '請輸入內容');
    if (me.role === 'viewer' && rr.status === '已結束') throw new HttpError(409, '課程已結束，無法再留言');
    const k = course.id + '|' + me.key, t = Date.now();
    if (t - (lastPost.get(k) || 0) < 1500) throw new HttpError(429, '留言太頻繁，請稍候再送出');
    lastPost.set(k, t);
    if (lastPost.size > 5000) for (const [kk, tt] of lastPost) if (t - tt > 60000) lastPost.delete(kk);
    const kind = ctx.body.kind === 'question' && me.role === 'viewer' ? 'question' : 'chat';
    const at = nowStr();
    const id = run('INSERT INTO live_messages (course_id, kind, role, member_id, author, body, at) VALUES (?,?,?,?,?,?,?)', course.id, kind, me.role, me.memberId || null, me.name, text, at).id;
    broadcast(course.id, 'chat', msgOut({ id, kind, role: me.role, author: me.name, body: text, at, hidden: 0, answered: 0 }));
    return { id };
  });
  on('POST', '/api/live/:id/messages/:mid', ctx => { // 講師端：隱藏不當留言、標記提問已回答
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'host'); requireHost(me);
    const m = get('SELECT * FROM live_messages WHERE id = ? AND course_id = ?', parseInt(ctx.params.mid, 10) || 0, course.id);
    if (!m) throw new HttpError(404, '留言不存在');
    const hidden = 'hidden' in ctx.body ? (ctx.body.hidden ? 1 : 0) : m.hidden, answered = 'answered' in ctx.body ? (ctx.body.answered ? 1 : 0) : m.answered;
    run('UPDATE live_messages SET hidden = ?, answered = ? WHERE id = ?', hidden, answered, m.id);
    broadcast(course.id, 'chat-update', { id: m.id, hidden, answered });
  });

  // ── 點名：講師端發起，學員須在時限內按「我在」──
  on('POST', '/api/live/:id/rollcall', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'host'), rr = roomRow(course), rm = room(course.id);
    if (rr.status !== '上課中') throw new HttpError(409, '請先按「開始上課」再點名');
    if (rm.rollcall && rm.rollcall.endsAt > Date.now()) throw new HttpError(409, '點名進行中，請等這次結束');
    const seconds = clamp(setting('live_rollcall_seconds'), 15, 600, 60);
    const id = run('INSERT INTO live_rollcalls (course_id, started_at, seconds, online) VALUES (?,?,?,?)', course.id, nowStr(), seconds, viewerIds(rm).length).id;
    rm.rollcall = { id, endsAt: Date.now() + seconds * 1000, timer: null };
    broadcast(course.id, 'rollcall', { id, seconds }, 'viewer');
    rollcallResult(course.id, id, true);
    rm.rollcall.timer = setTimeout(() => closeRollcall(course.id, id), seconds * 1000 + 300);
    rm.rollcall.timer.unref();
    audit({ name: me.name }, '點名', '線上教室', course.id, course.name);
    return { id, seconds };
  });
  on('POST', '/api/live/:id/rollcall/:rid/ack', ctx => {
    const course = courseOf(ctx.params.id), me = identify(ctx.req, course, 'viewer'), rm = room(course.id), rid = parseInt(ctx.params.rid, 10) || 0;
    if (![...rm.clients.values()].some(c => c.key === me.key && c.role === 'viewer')) throw new HttpError(409, '教室連線已中斷，請重新整理頁面');
    if (!rm.rollcall || rm.rollcall.id !== rid || rm.rollcall.endsAt + 2000 < Date.now()) throw new HttpError(409, '這次點名已經結束');
    run('INSERT OR IGNORE INTO live_rollcall_acks (rollcall_id, member_id, at) VALUES (?,?,?)', rid, me.memberId, nowStr());
    rollcallResult(course.id, rid, true);
    return mine(course.id, me.memberId);
  });

  // ═════════ 後台：線上教室管理 ═════════
  on('GET', '/api/admin/live', { staff: 'course' }, () => all(`SELECT c.id, c.name, c.course_date, c.start_time, c.hours, c.lecturer, c.mode, c.live_url, COALESCE(r.status, '未開始') AS status,
      (SELECT COUNT(*) FROM live_presence p WHERE p.course_id = c.id) AS joined,
      (SELECT COUNT(*) FROM attendance a WHERE a.course_id = c.id AND a.method = '線上') AS attended
    FROM courses c LEFT JOIN live_rooms r ON r.course_id = c.id WHERE c.mode IN ('線上直播', '實體＋線上') ORDER BY c.course_date DESC, c.id DESC LIMIT 200`).map(r => ({ ...r, online: onlineCount(r.id) })));

  on('GET', '/api/admin/live/:id', { staff: 'course' }, ctx => {
    const course = courseOf(ctx.params.id), rr = roomRow(course), total = rr.seconds || 0;
    const minPct = clamp(setting('live_min_percent'), 0, 100, 80), rcs = rollcallList(course.id);
    const needAcks = Math.min(clamp(setting('live_min_rollcalls'), 0, 50, 1), rcs.length);
    const rows = all(`SELECT p.member_id, m.member_no, m.name, m.doc_cert_no, p.first_join, p.last_seen, p.seconds,
        (SELECT COUNT(*) FROM live_rollcall_acks a JOIN live_rollcalls r ON r.id = a.rollcall_id WHERE r.course_id = p.course_id AND a.member_id = p.member_id) AS acks,
        (SELECT COALESCE(a.method, '現場') FROM attendance a WHERE a.course_id = p.course_id AND a.kind = 'm' AND a.person_id = p.member_id) AS attended
      FROM live_presence p JOIN members m ON m.id = p.member_id WHERE p.course_id = ? ORDER BY CAST(m.member_no AS INTEGER)`, course.id)
      .map(r => {
        const percent = total ? Math.min(100, Math.round((r.seconds || 0) * 100 / total)) : 0;
        return { ...r, minutes: Math.floor((r.seconds || 0) / 60), percent, qualified: total > 0 && percent >= minPct && r.acks >= needAcks };
      });
    return {
      course: { id: course.id, name: course.name, course_date: course.course_date, start_time: course.start_time, hours: course.hours, lecturer: course.lecturer, mode: course.mode, live_url: course.live_url || '' },
      room: { status: rr.status, started_at: rr.started_at, ended_at: rr.ended_at, minutes: Math.floor(total / 60), host_key: rr.host_key },
      online: onlineCount(course.id), rollcalls: rcs, rows, rule: { min_percent: minPct, min_rollcalls: needAcks },
    };
  });

  on('POST', '/api/admin/live/:id/attendance', { staff: 'course' }, ctx => { // 把線上出席轉入簽到紀錄，之後照原本的「認定管理」核給學分
    const course = courseOf(ctx.params.id);
    const ids = (Array.isArray(ctx.body.member_ids) ? ctx.body.member_ids : []).map(x => parseInt(x, 10)).filter(Number.isFinite).slice(0, 5000);
    let added = 0, skipped = 0;
    for (const mid of ids) {
      const p = get('SELECT first_join FROM live_presence WHERE course_id = ? AND member_id = ?', course.id, mid);
      if (!p || get("SELECT 1 AS x FROM attendance WHERE course_id = ? AND kind = 'm' AND person_id = ?", course.id, mid)) { skipped++; continue; }
      run("INSERT INTO attendance (course_id, kind, person_id, checkin_at, method) VALUES (?, 'm', ?, ?, '線上')", course.id, mid, p.first_join || nowStr());
      added++;
    }
    audit(ctx.staff, '線上出席轉入簽到', '線上教室', course.id, `${course.name}：${added} 人`);
    return { added, skipped };
  });

  on('POST', '/api/admin/live/:id/reset-key', { staff: 'course' }, ctx => { // 重新產生講師連結，舊連結與已用舊連結登入的講師端立即失效
    const course = courseOf(ctx.params.id); roomRow(course);
    const key = newKey();
    run('UPDATE live_rooms SET host_key = ? WHERE course_id = ?', key, course.id);
    run("DELETE FROM sessions WHERE kind = 'host' AND ref_id = ?", course.id);
    kick('h:' + course.id);
    audit(ctx.staff, '重新產生講師連結', '線上教室', course.id, course.name);
    return { host_key: key };
  });
}

// 刪除課程時一併清除線上教室資料
function purge(courseId) {
  run('DELETE FROM live_rollcall_acks WHERE rollcall_id IN (SELECT id FROM live_rollcalls WHERE course_id = ?)', courseId);
  for (const t of ['live_rollcalls', 'live_messages', 'live_presence', 'live_rooms']) run(`DELETE FROM ${t} WHERE course_id = ?`, courseId);
}

module.exports = { register, kick, purge, onlineCount, ONLINE_MODES };
