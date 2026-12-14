'use strict';
// 線上教室：學員端（#/live/課程編號）與講師端（#/teach/課程編號[/講師金鑰]）
// 即時訊息走 Server-Sent Events；影音由講師的瀏覽器以 WebRTC 直接傳給每位學員。
const Live = (() => {
  let S = null; // 目前所在教室的狀態；離開頁面時由 stop() 整個清掉

  const hhmm = s => String(s || '').slice(11, 16);
  const mmss = sec => `${Math.floor(sec / 60)} 分 ${String(Math.floor(sec % 60)).padStart(2, '0')} 秒`;
  const statusTag = st => `<span class="tag ${st === '上課中' ? 'live-on' : st === '已結束' ? 'off' : 'warn'}">${st === '上課中' ? '● 上課中' : esc(st)}</span>`;
  const post = (path, body = {}) => api('POST', `/api/live/${S.id}/${path}`, { as: S.role, from: S.clientId, ...body });
  const signal = (data, to) => post('signal', { data, to }).catch(() => {});
  const closePc = pc => { if (!pc) return; pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null; try { pc.close(); } catch { /* 忽略 */ } };

  function stop() {
    if (!S) return;
    const s = S; S = null;
    try { if (s.es) s.es.close(); } catch { /* 忽略 */ }
    clearInterval(s.timer); clearInterval(s.rcTimer);
    if (s.rcModal) s.rcModal.close();
    closePc(s.pc);
    for (const pc of s.pcs.values()) closePc(pc);
    for (const st of [s.cam, s.screen]) if (st) st.getTracks().forEach(t => t.stop());
    if (s.title) document.title = s.title;
  }

  // ───────────── 共用：訊息、分頁、事件串流 ─────────────
  function msgHtml(m) {
    const host = S.role === 'host';
    return `<div class="msg${m.role === 'host' ? ' from-host' : ''}${m.hidden ? ' is-hidden' : ''}" data-id="${m.id}"><div class="msg-h"><b>${esc(m.author)}</b>${m.role === 'host' ? '<span class="tag brand">講師端</span>' : ''}<time>${hhmm(m.at)}</time>${m.kind === 'question' && m.answered ? '<span class="tag ok">已回答</span>' : ''}${m.hidden ? '<span class="tag off">已隱藏</span>' : ''}</div>
      <p>${esc(m.body)}</p>${host ? `<div class="msg-act">${m.kind === 'question' ? `<button class="btn sm" data-msg="answered" data-v="${m.answered ? 0 : 1}">${m.answered ? '改為未回答' : '標記已回答'}</button>` : ''}<button class="btn sm ghost" data-msg="hidden" data-v="${m.hidden ? 0 : 1}">${m.hidden ? '取消隱藏' : '隱藏'}</button></div>` : ''}</div>`;
  }
  function renderSide() {
    if (!S) return;
    const list = $('#lv-list'), form = $('#lv-form'), t = S.tab;
    $$('#lv-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    const open = S.msgs.filter(m => m.kind === 'question' && !m.answered && !m.hidden).length;
    const qb = $('#lv-tabs [data-tab=question]'); if (qb) qb.textContent = open ? `提問（${open}）` : '提問';
    form.hidden = !(t === 'chat' || (t === 'question' && S.role === 'viewer'));
    const closed = S.role === 'viewer' && S.status === '已結束'; // 下課後學員不能再留言
    form.text.placeholder = closed ? '課程已結束，無法再留言' : t === 'question' ? '輸入想請教講師的問題' : '輸入訊息';
    form.text.disabled = closed; $('button', form).disabled = closed;
    if (t === 'chat' || t === 'question') {
      const ms = S.msgs.filter(m => m.kind === t);
      list.innerHTML = ms.map(msgHtml).join('') || `<p class="muted center">${t === 'chat' ? '還沒有人留言' : S.role === 'host' ? '目前沒有提問' : '有問題可以在這裡提出，講師會在課堂中回覆'}</p>`;
      list.scrollTop = list.scrollHeight;
    } else if (t === 'files') {
      list.innerHTML = S.st.files.length ? `<ul class="file-list">${S.st.files.map(f => `<li>${fileLink(f)}</li>`).join('')}</ul>` : '<p class="muted center">本課程尚未提供講義</p>';
    } else if (t === 'people') {
      const seen = new Map(); for (const v of S.roster) if (!seen.has(v.memberNo)) seen.set(v.memberNo, v);
      const watching = id => { const pc = S.pcs.get(id); return pc && pc.connectionState === 'connected'; };
      list.innerHTML = seen.size ? `<ul class="live-people">${[...seen.values()].map(v => `<li><span>${esc(v.name)}<small>${esc(v.memberNo || '')}</small></span>${S.st.builtin ? `<span class="tag ${S.roster.some(x => x.memberNo === v.memberNo && watching(x.id)) ? 'ok' : 'off'}">${S.roster.some(x => x.memberNo === v.memberNo && watching(x.id)) ? '觀看中' : '未連上畫面'}</span>` : ''}</li>`).join('')}</ul>` : '<p class="muted center">目前沒有學員在線</p>';
    } else if (t === 'rollcall') {
      list.innerHTML = S.rollcalls.length ? `<table class="grid compact"><thead><tr><th>時間</th><th>在線</th><th>已回應</th></tr></thead><tbody>${S.rollcalls.map(r => `<tr><td>${hhmm(r.started_at)}${r.active ? ' <span class="tag warn">進行中</span>' : ''}</td><td>${r.online}</td><td>${r.acks}</td></tr>`).join('')}</tbody></table><p class="muted small">每位學員的回應明細請到後台「線上教室」查看。</p>` : '<p class="muted center">尚未點名。上課中按「點名」，學員須在時限內回應。</p>';
    }
  }
  function bindSide() {
    $('#lv-tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b && S) { S.tab = b.dataset.tab; renderSide(); } });
    $('#lv-form').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, text = f.text.value.trim();
      if (!text || !S) return;
      try { await post('chat', { text, kind: S.tab === 'question' ? 'question' : 'chat' }); f.text.value = ''; } catch (err) { toast(err.message, 'err'); }
    });
    $('#lv-list').addEventListener('click', async e => {
      const b = e.target.closest('button[data-msg]'); if (!b || !S) return;
      try { await post(`messages/${b.closest('.msg').dataset.id}`, { [b.dataset.msg]: Number(b.dataset.v) }); } catch (err) { toast(err.message, 'err'); }
    });
  }
  const banner = text => { const el = $('#lv-banner'); if (el) { el.hidden = !text; el.textContent = text || ''; } };

  function connect() {
    const s = S, es = s.es = new EventSource(`/api/live/${s.id}/events?as=${s.role}`);
    const on = (name, fn) => es.addEventListener(name, e => { if (S === s) fn(JSON.parse(e.data)); });
    es.onerror = () => {
      if (S !== s) return;
      s.clientId = null;
      banner(es.readyState === EventSource.CLOSED ? '教室連線已中斷（可能已登出或連結失效），請重新整理頁面。' : '連線中斷，正在重新連線…');
    };
    on('hello', d => {
      banner('');
      s.clientId = d.clientId; s.status = d.status; s.media = d.media;
      if (s.role === 'viewer') { if (d.rollcall) showRollcall(d.rollcall); viewerSync(true); }
      else hostHello();
      renderStatus();
    });
    on('replaced', () => { banner('您已在其他分頁開啟這間教室，本頁連線已停止。'); es.close(); });
    on('status', d => {
      s.status = d.status; if (d.started_at) s.st.started_at = d.started_at;
      renderStatus();
      if (s.role === 'viewer') { viewerSync(); renderSide(); if (d.status === '已結束') refreshMine(); }
    });
    on('presence', d => { s.online = d.online; s.hostOnline = d.hostOnline; renderStatus(); });
    on('roster', d => { s.roster = d.viewers; if (s.tab === 'people') renderSide(); });
    on('chat', m => { s.msgs.push(m); if (m.kind === s.tab || (m.kind === 'question' && s.tab !== 'question')) renderSide(); if (m.kind !== s.tab) flashTab(m.kind); });
    on('chat-update', d => {
      const m = s.msgs.find(x => x.id === d.id);
      if (m) { m.hidden = d.hidden; m.answered = d.answered; if (m.hidden && s.role === 'viewer') s.msgs = s.msgs.filter(x => x !== m); }
      renderSide();
    });
    on('media', d => { const prev = s.media.broadcaster; s.media = d; if (s.role === 'viewer') viewerSync(prev !== d.broadcaster); else hostMediaChanged(); });
    on('signal', d => { s.queue = s.queue.then(() => (s.role === 'viewer' ? viewerSignal(d) : hostSignal(d))).catch(err => console.warn('signal', err)); });
    on('peer-leave', d => { closePc(s.pcs.get(d.id)); s.pcs.delete(d.id); renderStatus(); });
    on('rollcall', d => showRollcall(d));
    on('rollcall-end', d => { if (s.rcModal && s.rcId === d.id) { s.rcModal.close(); s.rcModal = null; clearInterval(s.rcTimer); document.title = s.title; toast('這次點名已結束', 'err'); refreshMine(); } });
    on('rollcall-result', d => {
      const i = s.rollcalls.findIndex(r => r.id === d.id);
      if (i >= 0) s.rollcalls[i] = d; else s.rollcalls.push(d);
      const el = $('#lv-rc'); if (el) el.textContent = d.active ? `點名進行中：已回應 ${d.acks}／在線 ${d.online} 人` : `上次點名：已回應 ${d.acks}／在線 ${d.online} 人`;
      const btn = $('[data-act=rollcall]'); if (btn) btn.disabled = !!d.active || s.status !== '上課中';
      if (s.tab === 'rollcall') renderSide();
    });
  }
  function flashTab(kind) { const b = $(`#lv-tabs [data-tab=${kind}]`); if (b && !b.classList.contains('on')) { b.classList.add('ping'); setTimeout(() => b.classList.remove('ping'), 4000); } }

  const sideHtml = tabs => `<aside class="card live-side"><div class="live-tabs" id="lv-tabs">${tabs.map(([k, t]) => `<button type="button" data-tab="${k}">${t}</button>`).join('')}</div>
    <div class="live-list" id="lv-list"></div><form class="live-form" id="lv-form"><input name="text" maxlength="500" autocomplete="off" aria-label="訊息內容"><button class="btn primary">送出</button></form></aside>`;
  const headHtml = (c, backHref, backText, extra = '') => `<div class="wrap live-page"><p class="back-link"><a href="${backHref}">← ${esc(backText)}</a></p>
    <div class="live-bar"><h1>${esc(c.name)}</h1><span id="lv-status"></span><span class="muted" id="lv-online"></span>${extra}</div>
    <p class="muted live-sub">${roc(c.course_date)}　${esc(c.start_time || '')}　${esc(c.lecturer || '')}${c.lecturer_title ? `（${esc(c.lecturer_title)}）` : ''}</p>
    <div class="live-banner" id="lv-banner" hidden></div>`;

  function renderStatus() {
    if (!S) return;
    const st = $('#lv-status'); if (st) st.innerHTML = statusTag(S.status);
    const on = $('#lv-online'); if (on) on.textContent = `在線 ${S.online} 人`;
    if (S.role === 'viewer') viewerStage(); else hostControls();
  }

  // ───────────── 學員端 ─────────────
  async function viewer(id) {
    stop();
    if (!ME) { view.innerHTML = needLogin('請先登入會員才能進入線上教室'); return; }
    const st = await api('GET', `/api/live/${id}/state`), c = st.course;
    S = { id, role: 'viewer', st, status: st.status, media: { broadcaster: null }, msgs: st.messages, mine: st.mine, tab: 'chat', online: 0, hostOnline: false, roster: [], rollcalls: [], pcs: new Map(), pc: null, pcFor: null, queue: Promise.resolve(), clientId: null, title: document.title, full: false };
    view.innerHTML = `${headHtml(c, `#/courses/${c.id}`, '返回課程介紹')}
      <div class="live-grid"><section>
        ${st.builtin ? `<div class="stage"><video id="lv-video" autoplay playsinline></video><div class="stage-msg" id="lv-msg"></div><button class="btn stage-unmute" id="lv-unmute" hidden>🔊 點此開啟聲音</button><button class="btn sm stage-fs" id="lv-fs" title="全螢幕">⛶ 全螢幕</button></div>`
    : `<div class="card ext-card"><h2>本課程使用視訊會議上課</h2><p id="lv-ext-msg"></p><a class="btn primary lg" id="lv-ext" href="${esc(c.live_url)}" target="_blank" rel="noopener noreferrer">開啟視訊會議 ↗</a><p class="muted small">請讓本頁保持開啟：出席時間與點名都在這一頁記錄，關閉本頁就不會計入。</p></div>`}
        <div class="card live-mine" id="lv-mine"></div>
        <p class="muted small">出席以「上課中」停留在本教室的時間與點名回應為準，課後由公會審核後登錄為到課紀錄。請勿關閉本頁或讓電腦進入睡眠。</p>
      </section>${sideHtml([['chat', '聊天'], ['question', '提問'], ['files', '講義']])}</div></div>`;
    bindSide(); renderSide(); renderMine(); renderStatus();
    if (st.builtin) {
      $('#lv-unmute').addEventListener('click', () => { const v = $('#lv-video'); v.muted = false; v.play().catch(() => {}); $('#lv-unmute').hidden = true; });
      $('#lv-fs').addEventListener('click', () => { const el = $('.stage'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); });
    }
    connect();
    const s = S; let n = 0;
    s.timer = setInterval(() => { if (S !== s) return; if (s.status === '上課中' && s.clientId) { s.mine.seconds += 1; renderMine(); if (++n % 30 === 0) refreshMine(); } }, 1000);
  }
  async function refreshMine() { const s = S; if (!s || s.role !== 'viewer') return; try { const m = await api('GET', `/api/live/${s.id}/mine`); if (S === s) { s.mine = m; renderMine(); } } catch { /* 下次再試 */ } }
  function renderMine() {
    const el = $('#lv-mine'), m = S && S.mine; if (!el || !m) return;
    el.innerHTML = `<div><small>我的在線時間</small><b>${mmss(m.seconds)}</b></div><div><small>點名回應</small><b>${m.acks}／${m.rollcalls} 次</b></div><div><small>到課登錄</small><b>${m.attended ? '已登錄' : S.status === '已結束' ? '待公會審核' : '課後審核'}</b></div>`;
  }
  function viewerStage() {
    if (!S.st.builtin) {
      const el = $('#lv-ext-msg'), a = $('#lv-ext'); if (!el) return;
      el.textContent = S.status === '上課中' ? '課程進行中，請按下方按鈕進入視訊會議。' : S.status === '已結束' ? '課程已結束，感謝您的參與。' : '課程尚未開始。開始後請按下方按鈕進入視訊會議。';
      a.classList.toggle('disabled', S.status === '已結束');
      return;
    }
    const box = $('#lv-msg'); if (!box) return;
    const m = S.media, pc = S.pc, state = pc ? pc.connectionState : '';
    let text = '';
    if (S.status === '未開始') text = '課程尚未開始，請稍候。<small>開始後畫面會自動出現，不需要重新整理。</small>';
    else if (S.status === '已結束') text = '課程已結束，感謝您的參與。';
    else if (S.full) text = '直播觀看人數已達上限，暫時無法連上畫面。<small>請稍後再試，或洽公會人員。</small>';
    else if (!m.broadcaster || !(m.video || m.audio)) text = '講師尚未開啟畫面，請稍候…';
    else if (state !== 'connected') text = state === 'failed' ? '畫面連線失敗，正在重試…<small>若持續無法連線，可能是網路環境阻擋了直播連線，請洽公會人員。</small>' : '正在連接講師畫面…';
    else if (!m.video) text = '講師目前只開啟聲音';
    box.hidden = !text; box.innerHTML = text;
  }
  function viewerReset() { closePc(S.pc); S.pc = null; S.pcFor = null; const v = $('#lv-video'); if (v) v.srcObject = null; }
  // 需要畫面時，向目前的直播者要求建立連線
  function viewerSync(force) {
    if (!S || !S.st.builtin) return;
    const m = S.media, want = S.status === '上課中' && m.broadcaster && (m.video || m.audio) && S.clientId;
    if (!want) { viewerReset(); S.full = false; return viewerStage(); }
    if (force || !S.pc || S.pcFor !== m.broadcaster) { viewerReset(); S.full = false; S.pcFor = m.broadcaster; signal({ type: 'ready' }); }
    viewerStage();
  }
  async function viewerSignal({ from, data }) {
    const s = S; if (!s || from !== s.media.broadcaster) return;
    if (data.type === 'full') { s.full = true; return viewerStage(); }
    if (data.type === 'offer') {
      closePc(s.pc);
      const pc = s.pc = new RTCPeerConnection({ iceServers: s.st.ice }), remote = new MediaStream();
      s.pcFor = from; s.full = false;
      pc.ontrack = e => {
        remote.addTrack(e.track);
        const v = $('#lv-video'); if (!v) return;
        if (v.srcObject !== remote) v.srcObject = remote;
        const p = v.play(); if (p) p.catch(() => { v.muted = true; v.play().catch(() => {}); const u = $('#lv-unmute'); if (u) u.hidden = false; });
      };
      pc.onicecandidate = e => { if (e.candidate) signal({ type: 'candidate', candidate: e.candidate.toJSON() }); };
      pc.onconnectionstatechange = () => {
        if (S !== s || s.pc !== pc) return;
        viewerStage();
        if (pc.connectionState === 'failed') setTimeout(() => { if (S === s && s.pc === pc) viewerSync(true); }, 3000);
      };
      await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      signal({ type: 'answer', sdp: pc.localDescription.sdp });
      viewerStage();
    } else if (data.type === 'candidate' && s.pc && data.candidate) {
      try { await s.pc.addIceCandidate(data.candidate); } catch { /* 過期的候選位址，忽略 */ }
    }
  }
  function showRollcall({ id, seconds }) {
    const s = S; if (!s || s.role !== 'viewer') return;
    if (s.rcModal) s.rcModal.close();
    clearInterval(s.rcTimer);
    let left = seconds; s.rcId = id;
    s.rcModal = modal({
      title: '點名', body: `<p class="rc-text">講師正在點名，請在 <b id="rc-left">${left}</b> 秒內按「我在」。</p>`,
      buttons: [{ label: '我在', cls: 'primary rc-btn', onClick: async close => { s.mine = await post(`rollcall/${id}/ack`); clearInterval(s.rcTimer); close(); s.rcModal = null; document.title = s.title; toast('已完成點名回應'); renderMine(); } }],
    });
    document.title = '【點名中】' + s.title;
    s.rcTimer = setInterval(() => { left -= 1; const el = $('#rc-left'); if (el) el.textContent = Math.max(left, 0); if (left <= -3) clearInterval(s.rcTimer); }, 1000);
  }

  // ───────────── 講師端 ─────────────
  const gateHtml = msg => shell('線上教室（講師端）', `<div class="card gate"><h2>${esc(msg)}</h2><p>講師請使用公會提供的「講師連結」進入；公會人員請先登入後台，再從「線上教室」進入講師端。</p><a class="btn" href="/admin">前往後台登入</a></div>`);
  async function host(id, key) {
    stop();
    let st;
    try { st = await api('GET', `/api/live/${id}/state?as=host`); }
    catch (e) {
      if (e.status !== 401) throw e;
      if (!key) { view.innerHTML = gateHtml('需要講師連結才能進入'); return; }
      try { await api('POST', `/api/live/${id}/host-login`, { key }); } catch (err) { view.innerHTML = gateHtml(err.message); return; }
      st = await api('GET', `/api/live/${id}/state?as=host`);
    }
    if (key) history.replaceState(null, '', `#/teach/${id}`); // 金鑰不留在網址列與瀏覽紀錄
    const c = st.course;
    S = { id, role: 'host', st, status: st.status, media: { broadcaster: null }, msgs: st.messages, tab: 'chat', online: 0, hostOnline: true, roster: [], rollcalls: st.rollcalls, pcs: new Map(), pc: null, queue: Promise.resolve(), clientId: null, title: document.title, cam: null, screen: null, camOn: true, micOn: true };
    view.innerHTML = `${headHtml(c, '#/courses/' + c.id, '課程介紹頁', '<span class="tag brand">講師端</span>')}
      <div class="live-grid"><section>
        ${st.builtin ? `<div class="stage"><video id="lv-video" autoplay playsinline muted></video><div class="stage-msg" id="lv-msg"></div><span class="stage-tag" id="lv-onair" hidden>● 學員看得到這個畫面</span></div>
          <div class="live-ctrl" id="lv-media"><button class="btn primary" data-act="cam">開啟鏡頭與麥克風</button><button class="btn" data-act="screen">分享螢幕</button><button class="btn" data-act="mic" hidden></button><button class="btn" data-act="camtoggle" hidden></button><button class="btn danger" data-act="stopmedia" hidden>停止傳送畫面</button></div>`
    : `<div class="card ext-card"><h2>本課程使用外部視訊會議</h2><p>影音請在視訊會議中進行；這一頁用來宣布上課、點名、回覆提問，並記錄學員的出席時間。</p><a class="btn primary lg" href="${esc(c.live_url)}" target="_blank" rel="noopener noreferrer">開啟視訊會議 ↗</a></div>`}
        <div class="card live-class"><div class="live-ctrl"><button class="btn primary lg" data-act="start">開始上課</button><button class="btn danger" data-act="end" hidden>結束上課</button><button class="btn" data-act="rollcall" disabled>點名</button><span class="muted" id="lv-rc"></span></div>
          <div class="live-stats" id="lv-stats"></div></div>
        <p class="muted small">「開始上課」後才會累計學員的出席時間；下課請按「結束上課」。${st.builtin ? `內建直播由這台電腦直接傳送給每位學員，同時觀看上限 ${st.max_viewers} 人，請使用有線或穩定的網路。` : ''}</p>
      </section>${sideHtml([['chat', '聊天'], ['question', '提問'], ['people', '學員'], ['rollcall', '點名']])}</div></div>`;
    bindSide(); renderSide();
    view.onclick = e => { const b = e.target.closest('button[data-act]'); if (b && S) hostAct(b.dataset.act).catch(err => toast(err.message, 'err')); };
    renderStatus();
    connect();
    const s = S;
    s.timer = setInterval(() => { if (S === s) hostStats(); }, 1000);
  }
  const outVideo = () => (S.screen ? S.screen.getVideoTracks()[0] : S.cam && S.camOn ? S.cam.getVideoTracks()[0] : null) || null;
  const outAudio = () => (S.cam && S.micOn ? S.cam.getAudioTracks()[0] : null) || null;
  // 套用目前要送出的影像與聲音，並告訴學員端現在的狀態
  async function hostApply() {
    const s = S; if (!s) return;
    const v = outVideo(), a = outAudio();
    for (const pc of s.pcs.values()) { pc._v.replaceTrack(v).catch(() => {}); pc._a.replaceTrack(a).catch(() => {}); }
    const pv = $('#lv-video'); if (pv) { pv.srcObject = v ? new MediaStream([v]) : null; if (v) pv.play().catch(() => {}); }
    hostControls();
    if (!s.clientId) return;
    try { await post('media', { video: !!v, audio: !!a, screen: !!s.screen }); } catch (err) { toast(err.message, 'err'); }
  }
  function hostStopMedia() {
    for (const st of [S.cam, S.screen]) if (st) st.getTracks().forEach(t => t.stop());
    S.cam = S.screen = null; S.camOn = S.micOn = true;
    for (const pc of S.pcs.values()) closePc(pc);
    S.pcs.clear();
  }
  async function hostAct(act) {
    const s = S;
    if (act === 'start') { await post('start'); toast('已開始上課'); }
    else if (act === 'end') { if (await confirmBox('確定要結束上課嗎？結束後學員的出席時間就不再累計。', '結束上課')) { if (S !== s) return; await post('end'); hostStopMedia(); await hostApply(); toast('已結束上課'); } }
    else if (act === 'rollcall') { const r = await post('rollcall'); toast(`已發出點名，學員須在 ${r.seconds} 秒內回應`); }
    else if (act === 'cam') {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('此瀏覽器或連線方式無法使用鏡頭（需以 https 開啟本站）');
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true }); }
      catch (e1) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); toast('找不到可用的鏡頭，僅開啟麥克風', 'err'); }
        catch (e2) { throw new Error(e2.name === 'NotAllowedError' ? '瀏覽器未允許使用鏡頭與麥克風，請在網址列的權限設定中允許後再試' : '無法開啟鏡頭或麥克風，請確認裝置已接上且未被其他程式占用'); }
      }
      if (S !== s) { stream.getTracks().forEach(t => t.stop()); return; }
      if (s.cam) s.cam.getTracks().forEach(t => t.stop());
      s.cam = stream; s.camOn = true; s.micOn = true;
      await hostApply();
    } else if (act === 'screen') {
      if (s.screen) { s.screen.getTracks().forEach(t => t.stop()); s.screen = null; return hostApply(); }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('此瀏覽器不支援分享螢幕（請使用電腦版 Chrome、Edge 或 Firefox）');
      let stream;
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true }); } catch { return; } // 使用者取消
      if (S !== s) { stream.getTracks().forEach(t => t.stop()); return; }
      s.screen = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (S === s && s.screen === stream) { s.screen = null; hostApply(); } });
      await hostApply();
    } else if (act === 'mic') { s.micOn = !s.micOn; await hostApply(); }
    else if (act === 'camtoggle') { s.camOn = !s.camOn; await hostApply(); }
    else if (act === 'stopmedia') { hostStopMedia(); await hostApply(); }
  }
  function hostControls() {
    if (!S || S.role !== 'host') return;
    const q = a => $(`[data-act=${a}]`), live = S.status === '上課中';
    q('start').hidden = live; q('start').textContent = S.status === '已結束' ? '重新開始上課' : '開始上課';
    q('end').hidden = !live;
    const active = S.rollcalls.some(r => r.active);
    q('rollcall').disabled = !live || active;
    if (S.st.builtin) {
      const v = outVideo(), a = outAudio(), any = !!(S.cam || S.screen);
      q('cam').hidden = !!S.cam;
      q('screen').textContent = S.screen ? '停止分享螢幕' : '分享螢幕';
      q('mic').hidden = !S.cam || !S.cam.getAudioTracks().length; q('mic').textContent = S.micOn ? '麥克風靜音' : '取消靜音'; q('mic').classList.toggle('danger', !S.micOn);
      q('camtoggle').hidden = !S.cam || !S.cam.getVideoTracks().length || !!S.screen; q('camtoggle').textContent = S.camOn ? '關閉鏡頭' : '開啟鏡頭';
      q('stopmedia').hidden = !any;
      const mine = S.clientId && S.media.broadcaster === S.clientId, other = S.media.broadcaster && !mine;
      const box = $('#lv-msg');
      const text = other ? '目前由另一個講師端傳送畫面。<small>在這裡開啟鏡頭或分享螢幕，會改由這台電腦傳送。</small>' : !any ? '尚未開啟鏡頭或螢幕分享<small>按下方按鈕開始傳送畫面</small>' : !v ? (a ? '目前只傳送聲音' : '鏡頭與麥克風皆已關閉') : '';
      box.hidden = !text; box.innerHTML = text;
      const tag = $('#lv-onair'); tag.hidden = !(mine && v); tag.textContent = live ? '● 學員看得到這個畫面' : '預覽中（按「開始上課」後學員才看得到）';
      tag.classList.toggle('preview', !live);
    }
    hostStats();
  }
  function hostStats() {
    const el = $('#lv-stats'); if (!S || !el) return;
    const watching = [...S.pcs.values()].filter(pc => pc.connectionState === 'connected').length;
    const started = S.status === '上課中' && S.st.started_at ? Math.max(0, Math.floor((Date.now() - Date.parse(S.st.started_at.replace(' ', 'T'))) / 1000)) : 0;
    el.innerHTML = `<div><small>在線學員</small><b>${S.online} 人</b></div>${S.st.builtin ? `<div><small>已連上畫面</small><b>${watching} 人</b></div>` : ''}<div><small>本次上課時間</small><b>${S.status === '上課中' ? mmss(started) : '—'}</b></div><div><small>待回答提問</small><b>${S.msgs.filter(m => m.kind === 'question' && !m.answered && !m.hidden).length} 則</b></div>`;
  }
  // 事件串流（重新）連上：舊連線都已失效，若正在傳送畫面就重新宣告
  function hostHello() {
    for (const pc of S.pcs.values()) closePc(pc);
    S.pcs.clear();
    if (S.cam || S.screen) hostApply(); else hostControls();
  }
  function hostMediaChanged() {
    if (S.media.broadcaster !== S.clientId) { for (const pc of S.pcs.values()) closePc(pc); S.pcs.clear(); } // 改由其他講師端傳送
    hostControls();
  }
  async function hostSignal({ from, data }) {
    const s = S; if (!s) return;
    if (data.type === 'ready') {
      if (s.media.broadcaster !== s.clientId || s.status !== '上課中') return;
      closePc(s.pcs.get(from)); s.pcs.delete(from);
      if (s.pcs.size >= s.st.max_viewers) return signal({ type: 'full' }, from);
      const pc = new RTCPeerConnection({ iceServers: s.st.ice });
      pc._v = pc.addTransceiver('video', { direction: 'sendonly' }).sender;
      pc._a = pc.addTransceiver('audio', { direction: 'sendonly' }).sender;
      await pc._v.replaceTrack(outVideo()); await pc._a.replaceTrack(outAudio());
      pc.onicecandidate = e => { if (e.candidate) signal({ type: 'candidate', candidate: e.candidate.toJSON() }, from); };
      pc.onconnectionstatechange = () => {
        if (S !== s) return;
        if (pc.connectionState === 'failed' && s.pcs.get(from) === pc) { closePc(pc); s.pcs.delete(from); }
        if (s.tab === 'people') renderSide();
      };
      s.pcs.set(from, pc);
      await pc.setLocalDescription(await pc.createOffer());
      signal({ type: 'offer', sdp: pc.localDescription.sdp }, from);
    } else {
      const pc = s.pcs.get(from); if (!pc) return;
      if (data.type === 'answer') await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      else if (data.type === 'candidate' && data.candidate) { try { await pc.addIceCandidate(data.candidate); } catch { /* 忽略 */ } }
    }
  }

  return { viewer, host, stop };
})();
