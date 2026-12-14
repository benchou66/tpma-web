'use strict';
// 會務管理後台（單頁應用）。清單與表單依伺服器提供的實體定義自動產生。
let META = null, ME = null, CODES = {};
const app = $('#app');
let view = null;

const can = m => ME.perms.includes('admin') || ME.perms.includes(m);
function indexCodes() { CODES = {}; for (const c of META.codes) (CODES[c.kind] = CODES[c.kind] || []).push(c); }
const codeName = id => { const c = META.codes.find(x => String(x.id) === String(id)); return c ? c.name : ''; };
async function refreshMeta() { META = await api('GET', '/api/admin/me'); ME = META.user; indexCodes(); }

// 左側選單：對應原 TMA 系統的樹狀功能表
const MENU = [
  { label: '會員資訊管理', module: 'member', groups: [
    { label: '會員基本資料', items: [['會員新增', '#/members/new'], ['會員查詢', '#/members'], ['退休金管理', '#/e/pensions']] },
    { label: '組織架構', items: [['組織幹部', '#/e/officers'], ['組織', '#/codes/org'], ['職務', '#/codes/position']] },
    { label: '收費管理', items: [['收費紀錄', '#/e/payments'], ['收費金額／證書設定', '#/settings/member']] },
    { label: '報表列印', items: [['會員報表', '#/reports/member'], ['綜合匯出查詢', '#/members?tab=combo']] },
    { label: '系統設定', items: [['醫療院所', '#/e/hospitals'], ['學歷', '#/codes/education'], ['出生地', '#/codes/birthplace'], ['主科別', '#/codes/main_dept'], ['細科別', '#/codes/sub_dept'], ['專科別', '#/codes/specialty'], ['試院字號', '#/codes/exam_cert'], ['醫師字號', '#/codes/doc_cert'], ['郵遞區號', '#/codes/zip'], ['行政區分區設定', '#/codes/district'], ['異動名稱', '#/codes/change_type']] },
  ] },
  { label: '學術課程管理', module: 'course', groups: [
    { label: '非會員基本資料', items: [['非會員資料', '#/e/guests'], ['學員證製作', '#/cards']] },
    { label: '課程規劃', items: [['課程新增', '#/e/courses/new'], ['課程查詢', '#/e/courses']] },
    { label: '學分認定', items: [['學分認定新增', '#/e/accreditations/new'], ['學分認定查詢', '#/e/accreditations']] },
    { label: '簽到管理', items: [['電腦簽到／簽到維護', '#/checkin'], ['認定管理', '#/grants']] },
    { label: '遠端即時教學', items: [['線上教室', '#/live'], ['線上教室設定', '#/settings/course']] },
    { label: '報表列印', items: [['課程報表', '#/reports/course']] },
    { label: '系統設定', items: [['醫學會', '#/codes/society'], ['學分科別', '#/codes/credit_dept']] },
  ] },
  { label: '會刊編輯管理', module: 'journal', groups: [
    { label: '基本資料', items: [['編審', '#/e/reviewers'], ['訂戶', '#/e/subscribers']] },
    { label: '卷期與稿件', items: [['卷期管理', '#/e/issues'], ['稿件管理', '#/e/manuscripts'], ['複審費用設定', '#/settings/journal']] },
    { label: '報表管理', items: [['會刊報表', '#/reports/journal']] },
    { label: '系統設定', items: [['稿件分類', '#/codes/ms_category'], ['文章分類', '#/codes/article_category'], ['服務機構', '#/codes/j_org']] },
  ] },
  { label: '公會網站管理', module: 'web', groups: [
    { label: '內容管理', items: [['消息公告', '#/e/news'], ['講座專欄', '#/e/lectures'], ['表格下載', '#/e/forms'], ['法令規章', '#/e/laws'], ['衛生所', '#/e/health_centers'], ['靜態頁面', '#/e/pages'], ['首頁與網站設定', '#/settings/web']] },
    { label: '活動', items: [['康樂活動', '#/e/events'], ['授課附檔維護', '#/e/courses'], ['其他單位登錄審核', '#/e/ext_activities']] },
    { label: '連結', items: [['相關網站', '#/e/links'], ['網站分類', '#/codes/link_category'], ['網站捷徑', '#/e/shortcuts'], ['捷徑分類', '#/codes/shortcut_category']] },
    { label: '網站會員', items: [['會籍變更', '#/requests'], ['會員密碼變更', '#/webpw']] },
    { label: '討論區', items: [['討論區分類', '#/e/forum_boards'], ['討論區文章', '#/e/forum_posts']] },
    { label: '癌症諮詢', items: [['文章', '#/e/cancer_articles'], ['相關網站', '#/e/cancer_links'], ['相關網站類別', '#/codes/cancer_link_category'], ['相關院所', '#/e/cancer_hospitals']] },
  ] },
  { label: '權限控管', module: 'admin', groups: [
    { label: '帳號與紀錄', items: [['使用者帳號', '#/e/users'], ['操作紀錄', '#/e/audit_log']] },
  ] },
];

// ───────────────────────── 登入／外框 ─────────────────────────
async function boot() {
  try { await refreshMeta(); } catch (e) { if (e.status === 401) return renderLogin(); app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  renderShell();
  route();
}

function renderLogin(msg) {
  document.body.classList.remove('kiosk');
  app.innerHTML = `<div class="login-wrap"><form class="login-card" id="login" autocomplete="on">
    <div class="brand-mark lg">TPMA</div><h1>台北市醫師公會</h1><p class="muted">會務管理後台</p>
    <label>帳號<input name="username" autocomplete="username" required autofocus></label>
    <label>密碼<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="form-err" id="err">${esc(msg || '')}</p>
    <button class="btn primary block">登入</button>
    <a class="back" href="/">← 回公會網站</a></form></div>`;
  $('#login').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    try { await api('POST', '/api/admin/login', { username: f.username.value, password: f.password.value }); await boot(); }
    catch (err) { $('#err').textContent = err.message; f.password.value = ''; f.password.focus(); }
  });
}

function renderShell() {
  const nav = MENU.filter(m => can(m.module)).map(m => `<details class="nav-mod" open><summary>${esc(m.label)}</summary>${m.groups.map(g => `<div class="nav-group"><div class="nav-group-label">${esc(g.label)}</div>${g.items.map(([t, h]) => `<a href="${h}">${esc(t)}</a>`).join('')}</div>`).join('')}</details>`).join('');
  app.innerHTML = `<aside class="side"><a class="brand" href="#/dash"><span class="brand-mark">TPMA</span><span>台北市醫師公會<small>會務管理後台</small></span></a><nav id="nav"><a class="nav-top" href="#/dash">總覽</a>${nav}</nav></aside>
    <div class="main"><header class="top"><button class="icon-btn" id="menu-btn" aria-label="選單">☰</button><span class="grow"></span>
      <a class="top-link" href="/" target="_blank" rel="noopener">公會網站 ↗</a><span class="who">${esc(ME.name)}</span>
      <button class="btn sm ghost" data-act="password">變更密碼</button><button class="btn sm" data-act="logout">登出</button></header>
    <section id="view"></section></div>`;
  view = $('#view');
  $('#menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#nav').addEventListener('click', () => document.body.classList.remove('nav-open'));
  $('.top').addEventListener('click', async e => {
    const act = e.target.dataset.act;
    if (act === 'logout') { await api('POST', '/api/admin/logout'); renderLogin('您已登出'); }
    if (act === 'password') passwordDialog();
  });
}

function passwordDialog() {
  modal({
    title: '變更密碼',
    body: `<form class="stack"><label>目前密碼<input type="password" name="old" autocomplete="current-password"></label><label>新密碼（至少 8 碼）<input type="password" name="n1" autocomplete="new-password"></label><label>再次輸入新密碼<input type="password" name="n2" autocomplete="new-password"></label></form>`,
    buttons: [{ label: '取消' }, { label: '變更密碼', cls: 'primary', onClick: async (close, el) => {
      const f = $('form', el);
      if (f.n1.value !== f.n2.value) throw new Error('兩次輸入的新密碼不一致');
      await api('POST', '/api/admin/password', { old: f.old.value, new: f.n1.value });
      close(); toast('密碼已變更');
    } }],
  });
}

// ───────────────────────── 路由 ─────────────────────────
async function route() {
  if (!view) return;
  const { path, query } = parseHash();
  const [a, b, c] = path;
  document.body.classList.remove('kiosk');
  const cur = '#/' + path.join('/'), links = $$('#nav a');
  let on = links.filter(x => x.getAttribute('href') === location.hash);
  if (!on.length) { // 沒有完全相同的連結時，取路徑最接近的選單項目
    const pre = links.filter(x => { const h = x.getAttribute('href'); return !h.includes('?') && (cur === h || cur.startsWith(h + '/')); });
    const max = Math.max(0, ...pre.map(x => x.getAttribute('href').length));
    on = pre.filter(x => x.getAttribute('href').length === max);
  }
  links.forEach(x => x.classList.toggle('on', on.includes(x)));
  view.onclick = null; view.onchange = null; // 清掉上一頁掛在主畫面的事件
  view.innerHTML = '<div class="loading">載入中…</div>';
  try {
    if (!a || a === 'dash') return await viewDash();
    if (a === 'members') return b === 'new' ? await viewMemberNew() : b ? await viewMember(b) : await viewMembers(query);
    if (a === 'e') {
      if (!META.entities[b]) throw new Error('找不到頁面');
      return c ? await viewForm(b, c === 'new' ? null : c) : await viewList(b);
    }
    if (a === 'codes') { if (!META.codeKinds[b]) throw new Error('找不到頁面'); return await viewList('codes', { kind: b }); }
    if (a === 'reports') return await viewReports(b, query);
    if (a === 'checkin') return b ? await viewCheckin(b) : await viewCheckinPick();
    if (a === 'live') return b ? await viewLiveRoom(b) : await viewLive();
    if (a === 'grants') return await viewGrants(query);
    if (a === 'cards') return await viewCards();
    if (a === 'requests') return await viewRequests();
    if (a === 'webpw') return await viewWebpw();
    if (a === 'event-regs') return await viewEventRegs(b);
    if (a === 'settings') return await viewSettings(b);
    throw new Error('找不到頁面');
  } catch (e) {
    if (e.status === 401) return renderLogin('登入逾時，請重新登入');
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);

// ───────────────────────── 欄位顯示與輸入元件 ─────────────────────────
function cell(f, row) {
  const v = row[f.name];
  if (f.type === 'code' || f.type === 'ref') return esc(row[f.name + '__label'] || '');
  if (v == null || v === '') return '';
  if (f.type === 'date') return roc(v);
  if (f.type === 'bool') return v ? '<span class="yes">✓</span>' : '<span class="no">—</span>';
  if (f.type === 'file') return fileLink(v);
  if (f.type === 'multicode') return esc(String(v).split(',').filter(Boolean).map(codeName).join('、'));
  if (f.type === 'multiselect') { const m = new Map(f.options); return esc(String(v).split(',').filter(Boolean).map(x => m.get(x) || x).join('、')); }
  if (f.type === 'url') return `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) return roc(v, true);
  const s = String(v);
  return esc(s.length > 60 ? s.slice(0, 60) + '…' : s);
}

const opts = (list, cur, blank) => (blank === undefined ? '' : `<option value="">${esc(blank)}</option>`) + list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`; }).join('');
const codeOpts = (kind, cur, blank = '') => opts((CODES[kind] || []).filter(c => c.enabled || String(c.id) === String(cur)).map(c => [c.id, c.name]), cur, blank === null ? undefined : blank);

function pickerHtml(name, src, value, label, placeholder) {
  return `<div class="picker" data-src="${esc(src)}"><input type="hidden" name="${esc(name)}" value="${esc(value ?? '')}"><input type="text" class="picker-text" value="${esc(label || '')}" placeholder="${esc(placeholder || '輸入關鍵字搜尋…')}" autocomplete="off"><div class="picker-list" hidden></div></div>`;
}
function fileHtml(name, value) {
  return `<div class="filebox"><input type="hidden" name="${esc(name)}" value="${esc(value || '')}"><span class="file-cur">${value ? fileLink(value) : '<span class="muted">尚未上傳</span>'}</span><label class="btn sm">選擇檔案<input type="file" hidden></label><button type="button" class="btn sm ghost" data-file-clear>移除</button></div>`;
}
function bindInputs(root) {
  for (const p of $$('.picker', root)) {
    if (p.dataset.bound) continue; p.dataset.bound = '1';
    const hid = $('input[type=hidden]', p), txt = $('.picker-text', p), list = $('.picker-list', p);
    let timer, rows = [];
    const search = async () => {
      try {
        rows = await api('GET', `${p.dataset.src}?q=${encodeURIComponent(hid.value ? '' : txt.value.trim())}`);
        list.innerHTML = rows.length ? rows.map((r, i) => `<div class="picker-item" data-i="${i}">${esc(r.label)}</div>`).join('') : '<div class="picker-none">查無資料</div>';
        list.hidden = false;
      } catch (e) { list.hidden = true; }
    };
    txt.addEventListener('input', () => { hid.value = ''; clearTimeout(timer); timer = setTimeout(search, 200); });
    txt.addEventListener('focus', search);
    txt.addEventListener('blur', () => setTimeout(() => { list.hidden = true; if (!hid.value) txt.value = ''; }, 180));
    list.addEventListener('mousedown', e => {
      const it = e.target.closest('.picker-item'); if (!it) return;
      e.preventDefault();
      const r = rows[it.dataset.i];
      hid.value = r.id; txt.value = r.label; list.hidden = true;
      p.dispatchEvent(new CustomEvent('pick', { detail: r, bubbles: true }));
    });
  }
  for (const b of $$('.filebox', root)) {
    if (b.dataset.bound) continue; b.dataset.bound = '1';
    const hid = $('input[type=hidden]', b), cur = $('.file-cur', b), inp = $('input[type=file]', b);
    const show = () => { cur.innerHTML = hid.value ? fileLink(hid.value) : '<span class="muted">尚未上傳</span>'; };
    inp.addEventListener('change', async () => {
      const file = inp.files[0]; if (!file) return;
      cur.textContent = '上傳中…';
      try {
        const r = await fetch('/api/admin/upload', { method: 'POST', headers: { 'X-Requested-With': 'tpma', 'X-Filename': encodeURIComponent(file.name) }, body: file, credentials: 'same-origin' });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || '上傳失敗');
        hid.value = d.path;
      } catch (e) { toast(e.message, 'err'); }
      inp.value = ''; show();
    });
    $('[data-file-clear]', b).addEventListener('click', () => { hid.value = ''; show(); });
  }
}

function fieldHtml(f, row, isNew) {
  const v = row[f.name], id = 'f_' + f.name;
  const req = f.required || (f.requiredOnCreate && isNew);
  const help = f.help ? `<small>${esc(f.help)}</small>` : '';
  if (f.type === 'bool' && !f.readonly) return `<div class="field check"><label><input type="checkbox" name="${f.name}"${v ? ' checked' : ''}> ${esc(f.label)}</label>${help}</div>`;
  let input;
  if (f.readonly) input = `<div class="ro">${cell(f, row) || '—'}</div>`;
  else switch (f.type) {
    case 'textarea': input = `<textarea id="${id}" name="${f.name}" rows="${f.rows || 4}">${esc(v)}</textarea>`; break;
    case 'select': input = `<select id="${id}" name="${f.name}">${opts(f.options, v, req ? undefined : '')}</select>`; break;
    case 'code': input = `<select id="${id}" name="${f.name}">${codeOpts(f.kind, v)}</select>`; break;
    case 'ref': input = pickerHtml(f.name, `/api/admin/e/${f.ref}/options`, v, row[f.name + '__label']); break;
    case 'multicode': { const set = new Set(String(v || '').split(',').filter(Boolean)); input = `<div class="checks">${(CODES[f.kind] || []).filter(c => c.enabled || set.has(String(c.id))).map(c => `<label><input type="checkbox" data-multi="${f.name}" value="${c.id}"${set.has(String(c.id)) ? ' checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>`; break; }
    case 'multiselect': { const set = new Set(String(v || '').split(',').filter(Boolean)); input = `<div class="checks">${f.options.map(([val, l]) => `<label><input type="checkbox" data-multi="${f.name}" value="${esc(val)}"${set.has(val) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>`; break; }
    case 'file': input = fileHtml(f.name, v); break;
    case 'password': input = `<input id="${id}" type="password" name="${f.name}" autocomplete="new-password" placeholder="${row[f.name + '__set'] ? '已設定；留空表示不變更' : '尚未設定'}">`; break;
    case 'number': input = `<input id="${id}" type="number" step="any" name="${f.name}" value="${esc(v)}">`; break;
    default: input = `<input id="${id}" type="${{ date: 'date', time: 'time', email: 'email', tel: 'tel', url: 'url' }[f.type] || 'text'}" name="${f.name}" value="${esc(v)}">`;
  }
  return `<div class="field span-${f.span || (f.type === 'textarea' ? 3 : 1)}"><label for="${id}">${esc(f.label)}${req ? '<b class="req">＊</b>' : ''}</label>${input}${help}</div>`;
}
function formHtml(fields, row, isNew) {
  let html = '', open = false;
  for (const f of fields) {
    if (f.section || !open) { html += `${open ? '</div></fieldset>' : ''}<fieldset><legend>${esc(f.section || '資料內容')}</legend><div class="form-grid">`; open = true; }
    html += fieldHtml(f, row, isNew);
  }
  return html + (open ? '</div></fieldset>' : '');
}
function collect(form, fields) {
  const out = {};
  for (const f of fields) {
    if (f.readonly) continue;
    if (f.type === 'multicode' || f.type === 'multiselect') out[f.name] = $$(`input[data-multi="${f.name}"]:checked`, form).map(i => i.value);
    else { const el = form.elements[f.name]; if (el) out[f.name] = f.type === 'bool' ? (el.checked ? 1 : 0) : el.value; }
  }
  return out;
}
const defaults = E => Object.fromEntries(E.fields.filter(f => f.default !== undefined).map(f => [f.name, f.default]));

function printHtml(html) { $('#print-area').innerHTML = html; window.print(); }
function tableHtml(columns, rows, extra) {
  if (!rows.length) return '<div class="empty">查無資料</div>';
  return `<div class="table-wrap"><table class="grid"><thead><tr>${columns.map(c => `<th>${esc(c[1])}</th>`).join('')}${extra ? '<th></th>' : ''}</tr></thead><tbody>${rows.map(r => `<tr${r.id != null ? ` data-id="${esc(r.id)}"` : ''}>${columns.map(c => `<td>${esc(r[c[0]])}</td>`).join('')}${extra ? `<td class="row-act">${extra(r)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

// ───────────────────────── 通用清單 ─────────────────────────
async function viewList(key, fixed = {}) {
  const E = META.entities[key], isCodes = key === 'codes';
  const title = isCodes ? META.codeKinds[fixed.kind].label : E.label;
  const fields = isCodes ? E.fields.filter(f => f.name !== 'kind') : E.fields;
  const cols = fields.filter(f => f.list), filters = fields.filter(f => f.filter);
  const st = { q: '', page: 1, f: {} };
  const filterInput = f => {
    const n = 'f_' + f.name;
    if (f.type === 'select') return `<select name="${n}">${opts(f.options, '', f.label + '：全部')}</select>`;
    if (f.type === 'code') return `<select name="${n}">${codeOpts(f.kind, '', f.label + '：全部')}</select>`;
    if (f.type === 'bool') return `<select name="${n}">${opts([[1, f.label + '：是'], [0, f.label + '：否']], '', f.label + '：全部')}</select>`;
    if (f.type === 'ref') return pickerHtml(n, `/api/admin/e/${f.ref}/options`, '', '', f.label + '：全部');
    return `<input name="${n}" type="${f.type === 'number' ? 'number' : 'text'}" placeholder="${esc(f.label)}">`;
  };
  view.innerHTML = `<div class="page-head"><h1>${esc(title)}</h1><div class="actions">${E.readonly ? '' : '<button class="btn primary" data-act="new">＋ 新增</button>'}<button class="btn" data-act="export">匯出 CSV</button></div></div>
    <form class="filters card" id="flt"><input name="q" class="grow" placeholder="關鍵字：${esc(fields.filter(f => f.search).map(f => f.label).join('、'))}">${filters.map(filterInput).join('')}<button class="btn">查詢</button></form>
    <div id="list"></div>`;
  bindInputs(view);
  const params = () => ({ ...Object.fromEntries(Object.entries(fixed).map(([k, v]) => ['f_' + k, v])), ...st.f, q: st.q });
  async function load() {
    const d = await api('GET', `/api/admin/e/${key}?${qs({ ...params(), page: st.page, size: 20 })}`);
    const pages = Math.max(1, Math.ceil(d.total / d.size));
    $('#list').innerHTML = d.rows.length
      ? `<div class="table-wrap card"><table class="grid click"><thead><tr>${cols.map(f => `<th>${esc(f.label)}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr data-id="${r.id}">${cols.map(f => `<td>${cell(f, r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
         <div class="pager"><span>共 ${d.total} 筆</span><span class="grow"></span><button class="btn sm" data-page="${st.page - 1}"${st.page <= 1 ? ' disabled' : ''}>‹ 上一頁</button><span>${st.page} / ${pages}</span><button class="btn sm" data-page="${st.page + 1}"${st.page >= pages ? ' disabled' : ''}>下一頁 ›</button></div>`
      : '<div class="empty card">查無資料</div>';
  }
  $('#flt').addEventListener('submit', e => {
    e.preventDefault();
    st.q = e.target.q.value; st.page = 1; st.f = {};
    for (const f of filters) { const el = e.target.elements['f_' + f.name]; if (el && el.value !== '') st.f['f_' + f.name] = el.value; }
    load().catch(err => toast(err.message, 'err'));
  });
  view.onclick = async e => {
    const pg = e.target.closest('[data-page]');
    if (pg) { st.page = Number(pg.dataset.page); return load(); }
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'export') { location.href = `/api/admin/e/${key}/export?${qs(params())}`; return; }
    if (act && act.dataset.act === 'new') { if (isCodes) return codeDialog(fixed.kind, null, load); location.hash = `#/e/${key}/new`; return; }
    const tr = e.target.closest('tr[data-id]');
    if (tr && !e.target.closest('a')) {
      if (isCodes) return codeDialog(fixed.kind, tr.dataset.id, load);
      location.hash = key === 'change_requests' ? '#/requests' : `#/e/${key}/${tr.dataset.id}`;
    }
  };
  await load();
}

// 代碼表以對話框維護
async function codeDialog(kind, id, reload) {
  const E = META.entities.codes, fields = E.fields.filter(f => f.name !== 'kind');
  const row = id ? await api('GET', `/api/admin/e/codes/${id}`) : { sort: 100, enabled: 1 };
  const done = async close => { close(); await refreshMeta(); await reload(); };
  modal({
    title: `${META.codeKinds[kind].label}：${id ? '修改' : '新增'}`,
    body: `<form class="form-grid one">${fields.map(f => fieldHtml(f, row, !id)).join('')}</form><p class="muted">已被資料使用的代碼建議改為「不啟用」，不要直接刪除。</p>`,
    buttons: [
      ...(id ? [{ label: '刪除', cls: 'danger ghost', onClick: async close => { if (await confirmBox('確定刪除此代碼？')) { await api('DELETE', `/api/admin/e/codes/${id}`); toast('已刪除'); await done(close); } } }] : []),
      { label: '取消' },
      { label: '存檔', cls: 'primary', onClick: async (close, el) => { const body = { ...collect($('form', el), fields), kind }; await api(id ? 'PUT' : 'POST', `/api/admin/e/codes${id ? '/' + id : ''}`, body); toast('已存檔'); await done(close); } },
    ],
  });
}

// ───────────────────────── 通用表單 ─────────────────────────
const FORM_EXTRA = {
  events: r => `<a class="btn" href="#/event-regs/${r.id}">已報名資訊</a>`,
  courses: r => (can('course') ? `${r.mode && r.mode !== '實體' ? `<a class="btn" href="#/live/${r.id}">線上教室</a>` : ''}<a class="btn" href="#/checkin/${r.id}">簽到管理</a>` : ''),
  accreditations: r => `<a class="btn" href="#/grants?acc=${r.id}">認定管理</a>`,
};
async function viewForm(key, id, opt = {}) {
  const E = META.entities[key], isNew = !id;
  const row = isNew ? { ...defaults(E), ...(opt.defaults || {}) } : await api('GET', `/api/admin/e/${key}/${id}`);
  const back = opt.back || `#/e/${key}`;
  const extra = !isNew && (opt.extra || FORM_EXTRA[key]);
  view.innerHTML = `<div class="page-head"><h1>${esc(opt.title || (isNew ? `新增${E.label}` : `${E.label}：${row[E.title] == null ? '' : row[E.title]}`))}</h1><div class="actions"><a class="btn" href="${back}">← 返回清單</a></div></div>
    ${opt.banner ? `<div id="banner"></div>` : ''}
    <form id="frm" class="card form" autocomplete="off" novalidate>${formHtml(E.fields, row, isNew)}
      <div class="form-foot">${extra ? extra(row) : ''}<span class="grow"></span>${E.readonly ? '' : `${isNew ? '' : '<button type="button" class="btn danger ghost" data-act="del">刪除</button>'}<button class="btn primary">存檔</button>`}</div></form>`;
  bindInputs(view);
  view.onclick = null;
  const form = $('#frm');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      let body = collect(form, E.fields);
      if (opt.beforeSave) { body = await opt.beforeSave(body, row); if (!body) return; }
      const saved = await api(isNew ? 'POST' : 'PUT', `/api/admin/e/${key}${isNew ? '' : '/' + id}`, body);
      toast('已存檔');
      if (opt.afterSave) return opt.afterSave(saved);
      if (isNew) location.hash = `#/e/${key}/${saved.id}`; else route();
    } catch (err) { toast(err.message, 'err'); }
  });
  const del = $('[data-act=del]', form);
  if (del) del.addEventListener('click', async () => {
    const warn = { forum_boards: '刪除討論區分類會連帶刪除其所有文章，', forum_posts: row.parent_id ? '' : '刪除主題文章會連帶刪除其所有回覆，' }[key] || '';
    if (!(await confirmBox(`${warn}確定刪除這筆資料？此動作無法復原。`, '刪除'))) return;
    try { await api('DELETE', `/api/admin/e/${key}/${id}`); toast('已刪除'); location.hash = back; } catch (err) { toast(err.message, 'err'); }
  });
  return { row, form };
}

// ───────────────────────── 總覽 ─────────────────────────
async function viewDash() {
  const d = await api('GET', '/api/admin/dashboard'), s = d.stats;
  const cards = [
    can('member') && ['有效會員', s.members_active, '#/members', '人'],
    can('member') && [`${d.year} 年度會費未繳`, s.unpaid, '#/reports/member?r=fee_status', '人'],
    can('course') && ['即將開課', s.courses_upcoming, '#/e/courses', '堂'],
    (can('web') || can('member')) && ['會籍變更待處理', s.pending_requests, '#/requests', '件'],
    can('web') && ['其他單位活動待審核', s.pending_ext, '#/e/ext_activities', '件'],
    can('journal') && ['審查中稿件', s.manuscripts_open, '#/e/manuscripts', '篇'],
  ].filter(Boolean);
  view.innerHTML = `<div class="page-head"><h1>總覽</h1><div class="actions"><span class="muted">${esc(ME.name)}，您好。今天是民國 ${roc(todayStr())}</span></div></div>
    <div class="stat-row">${cards.map(([l, n, h, u]) => `<a class="stat card" href="${h}"><span class="stat-n">${n}<small>${u}</small></span><span class="stat-l">${esc(l)}</span></a>`).join('')}</div>
    <div class="two-col">
      <div class="card"><h3>近期課程</h3>${d.courses.length ? `<table class="grid"><tbody>${d.courses.map(c => `<tr><td>${roc(c.course_date)} ${esc(c.start_time || '')}</td><td>${esc(c.name)}</td><td>${esc(c.lecturer || '')}</td><td class="row-act">${can('course') ? `<a class="btn sm" href="#/checkin/${c.id}">簽到</a>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">目前沒有排定的課程</p>'}</div>
      <div class="card"><h3>最近操作紀錄</h3>${d.recent.length ? `<table class="grid"><tbody>${d.recent.map(r => `<tr><td>${roc(r.at, true)}</td><td>${esc(r.user)}</td><td>${esc(r.action)} ${esc(r.entity)}</td><td>${esc(r.summary || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">僅系統管理員可檢視操作紀錄</p>'}</div>
    </div>`;
  view.onclick = null;
}

// ───────────────────────── 會員查詢／新增／修改 ─────────────────────────
let memberState = null; // 保留上次查詢條件，從會員資料返回時還原
async function viewMembers(query) {
  const tab = query.tab || (memberState && memberState.tab) || 'basic';
  const TABS = { basic: '會員查詢', adv: '進階查詢', combo: '綜合查詢', batch: '批次查詢' };
  const sel = (name, label, kind) => `<label>${label}<select name="${name}">${codeOpts(kind)}</select></label>`;
  const forms = {
    basic: `<label>會員證號<input name="member_no"></label><label>醫師證號<input name="doc_cert_no"></label><label>身分證號<input name="id_no"></label><label>中文姓名<input name="name"></label>`,
    adv: `<label>年資<span class="inline"><select name="seniority_op">${opts([['eq', '＝'], ['ge', '≧'], ['le', '≦']])}</select><input name="seniority" type="number" min="0" placeholder="年"></span></label>
      <label>畢業年度（民國）<input name="grad_year" type="number"></label>
      <label>年齡<span class="inline"><input name="age_from" type="number" min="0"> ～ <input name="age_to" type="number" min="0"></span></label>
      <label>生日月份<span class="inline"><input name="bmonth_from" type="number" min="1" max="12"> ～ <input name="bmonth_to" type="number" min="1" max="12"></span></label>
      ${sel('education', '學歷', 'education')}${sel('sub_dept', '科別', 'sub_dept')}<label>服務機構<input name="hospital"></label>
      <label class="chk"><input type="checkbox" name="include_inactive"> 含括無效會員</label>`,
    combo: `<label>性別<select name="gender">${opts(['男', '女'], '', '')}</select></label><label>開業別<select name="practice_type">${opts(['服務', '開業', '負責醫師', '其他'], '', '')}</select></label>
      <label>會員狀態<select name="status">${opts(['正常', '退會', '出國', '去逝', '停權'], '正常', '全部')}</select></label>${sel('district', '區別', 'district')}<label>組別<input name="group_no"></label>
      ${sel('education', '學歷', 'education')}<label>服務院所<input name="hospital"></label>${sel('sub_dept', '服務科別', 'sub_dept')}${sel('main_dept', '主科別', 'main_dept')}${sel('birthplace', '出生地', 'birthplace')}${sel('specialty', '專科別', 'specialty')}`,
    batch: `<label class="span-all">姓名（以逗號分隔，最多 10 筆）<textarea name="names" rows="2" placeholder="王小明,李大華,…"></textarea></label>`,
  };
  view.innerHTML = `<div class="page-head"><h1>會員查詢</h1><div class="actions"><a class="btn primary" href="#/members/new">＋ 會員新增</a></div></div>
    <div class="tabs">${Object.entries(TABS).map(([k, l]) => `<a href="#/members?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <form class="card search-form" id="ms">${forms[tab]}<div class="span-all form-foot"><span class="muted">${{ basic: '輸入任一欄位後查詢', adv: '不同條件可同時設定', combo: '可多重設定條件；查詢後可匯出 Excel（CSV）', batch: '以逗號分隔多個姓名' }[tab]}</span><span class="grow"></span><button class="btn primary">查詢</button></div></form>
    <div id="res"></div>`;
  const form = $('#ms');
  const read = () => {
    const p = {};
    for (const el of form.elements) { if (!el.name) continue; if (el.type === 'checkbox') { if (el.checked) p[el.name] = '1'; } else if (el.value !== '') p[el.name] = el.value; }
    if (tab === 'adv' && !p.include_inactive) p.active_only = '1';
    delete p.include_inactive;
    if (!p.seniority) delete p.seniority_op;
    return p;
  };
  async function search(p) {
    memberState = { tab, p };
    const d = await api('GET', '/api/admin/members/search?' + qs(p));
    $('#res').innerHTML = `<div class="pager"><span>查詢結果：共 ${d.total} 筆${d.total > d.rows.length ? `（顯示前 ${d.rows.length} 筆）` : ''}</span><span class="grow"></span>${d.total ? '<button class="btn sm" data-act="export">匯出 Excel（CSV）</button>' : ''}</div>` +
      (d.rows.length ? `<div class="table-wrap card"><table class="grid click"><thead><tr><th>會員證號</th><th>中文姓名</th><th>性別</th><th>醫師證號</th><th>身分證號</th><th>會員狀態</th><th>區別</th><th>組別</th><th>服務院所</th></tr></thead><tbody>${d.rows.map(r => `<tr data-id="${r.id}"><td>${esc(r.member_no)}</td><td>${esc(r.name)}</td><td>${esc(r.gender)}</td><td>${esc(r.doc_cert_no)}</td><td>${esc(r.id_no)}</td><td><span class="tag ${r.status === '正常' ? 'ok' : 'off'}">${esc(r.status)}</span></td><td>${esc(r.district)}</td><td>${esc(r.group_no)}</td><td>${esc(r.hospital)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty card">查無符合條件的會員</div>');
  }
  form.addEventListener('submit', e => { e.preventDefault(); search(read()).catch(err => toast(err.message, 'err')); });
  view.onclick = e => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) { location.hash = `#/members/${tr.dataset.id}`; return; }
    if (e.target.closest('[data-act=export]')) exportDialog(memberState.p);
  };
  if (memberState && memberState.tab === tab) {
    for (const [k, v] of Object.entries(memberState.p)) { const el = form.elements[k]; if (el && el.type !== 'checkbox') el.value = v; }
    if (tab === 'adv' && !memberState.p.active_only) form.elements.include_inactive.checked = true;
    await search(memberState.p);
  }
}

function exportDialog(params) { // 綜合匯出查詢：選擇顯示欄位後匯出
  const fields = META.entities.members.fields.filter(f => f.type !== 'password');
  const preset = new Set(['member_no', 'name', 'name_en', 'gender', 'contact_addr', 'contact_tel']);
  modal({
    title: '匯出欄位', wide: true,
    body: `<p class="muted">勾選要匯出的欄位，檔案為 CSV 格式，可直接用 Excel 開啟。</p><div class="checks cols">${fields.map(f => `<label><input type="checkbox" value="${f.name}"${preset.has(f.name) ? ' checked' : ''}> ${esc(f.label)}</label>`).join('')}</div>`,
    buttons: [{ label: '全選', onClick: (c, el) => $$('input[type=checkbox]', el).forEach(i => { i.checked = true; }) }, { label: '取消' }, { label: '匯出', cls: 'primary', onClick: (close, el) => {
      const cols = $$('input:checked', el).map(i => i.value);
      if (!cols.length) throw new Error('請至少選擇一個欄位');
      location.href = '/api/admin/members/export?' + qs({ ...params, cols: cols.join(',') });
      close();
    } }],
  });
}

async function viewMemberNew() {
  view.onclick = null;
  view.innerHTML = `<div class="page-head"><h1>會員新增</h1><div class="actions"><a class="btn" href="#/members">← 會員查詢</a></div></div>
    <form class="card filters" id="dup"><label class="grow">請先輸入完整的中文姓名，系統會檢查是否曾入會或已建立過非會員資料<input name="name" required autofocus></label><button class="btn primary">查詢</button></form><div id="dupres"></div>`;
  const start = async extra => {
    const { member_no } = await api('GET', '/api/admin/members/next-no');
    await viewForm('members', null, { title: '會員新增', back: '#/members', defaults: { member_no, join_date: todayStr(), ...extra }, afterSave: s => { location.hash = `#/members/${s.id}`; } });
  };
  $('#dup').addEventListener('submit', async e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    try {
      const d = await api('GET', '/api/admin/members/dup?' + qs({ name }));
      if (!d.members.length && !d.guests.length) return start({ name });
      $('#dupres').innerHTML = `<div class="card"><h3>已有同名資料（同名同姓全部列出，點選可修改）</h3>
        ${d.members.length ? tableHtml([['member_no', '會員證號'], ['name', '中文姓名'], ['doc_cert_no', '醫師證號'], ['birthday', '出生日期'], ['status', '會員狀態']], d.members.map(m => ({ ...m, birthday: roc(m.birthday) })), r => `<a class="btn sm" href="#/members/${r.id}">修改</a>`) : ''}
        ${d.guests.length ? `<h3>非會員資料</h3>${tableHtml([['name', '中文姓名'], ['doc_cert_no', '醫師證號'], ['hospital', '服務機構']], d.guests, r => `<button class="btn sm" data-guest="${r.id}">以此資料新增會員</button>`)}` : ''}
        <div class="form-foot"><span class="muted">若清單中沒有這位醫師，請新增一筆資料。</span><span class="grow"></span><button class="btn primary" data-act="create">新增一筆資料</button></div></div>`;
      $('#dupres').onclick = ev => {
        if (ev.target.closest('[data-act=create]')) return start({ name });
        const g = ev.target.closest('[data-guest]');
        if (g) { const x = d.guests.find(r => String(r.id) === g.dataset.guest); start({ name: x.name, birthday: x.birthday, doc_cert_no: x.doc_cert_no, id_no: x.id_no, contact_tel: x.tel, email: x.email }); }
      };
    } catch (err) { toast(err.message, 'err'); }
  });
}

function askChange(dflt) { // 會員存檔時須選擇異動名稱
  return new Promise(resolve => {
    const cur = (CODES.change_type || []).find(c => c.name === dflt);
    const m = modal({
      title: '資料異動',
      body: `<form class="stack"><label>異動日期<input type="date" name="d" value="${todayStr()}"></label><label>異動名稱<select name="t">${codeOpts('change_type', cur && cur.id, null)}</select></label><label>異動備註<input name="n" maxlength="200"></label></form>`,
      buttons: [{ label: '取消', onClick: c => { c(); resolve(null); } }, { label: '確定存檔', cls: 'primary', onClick: (c, el) => { const f = $('form', el); c(); resolve({ _change_date: f.d.value, _change_type: f.t.value, _change_note: f.n.value }); } }],
    });
    $('.x', m.el).addEventListener('click', () => resolve(null));
  });
}

async function viewMember(id) {
  const extra = await api('GET', `/api/admin/members/${id}/extra`);
  const { row } = await viewForm('members', id, {
    back: '#/members', banner: true,
    extra: () => '<button type="button" class="btn" data-m="fee">收費</button><button type="button" class="btn" data-m="cert">列印證書</button><button type="button" class="btn" data-m="log">異動紀錄</button>',
    beforeSave: async body => { const ch = await askChange('會員現況變更'); return ch ? { ...body, ...ch } : null; },
  });
  $('.page-head h1').textContent = `會員基本資料：${row.name}（${row.member_no}）`;
  const last = extra.changes[0], Y = rocYear();
  const paid = extra.payments.some(p => p.fee_type === '常年會費' && Number(p.year) === Y);
  $('#banner').innerHTML = `<div class="info-bar"><span>最後異動日期：<b>${last ? roc(last.change_date) : '—'}</b></span><span>最後異動分類：<b>${esc(last ? last.change_name || '不詳' : '—')}</b></span><span>繳費情形：<b class="${paid ? 'good' : 'warn'}">${Y} 年度常年會費${paid ? '已繳' : '未繳'}</b></span></div>`;
  $('#frm').addEventListener('click', e => {
    const act = e.target.dataset.m;
    if (act === 'fee') feeDialog(row, extra);
    if (act === 'cert') certDialog(row, extra.cert);
    if (act === 'log') modal({ title: `異動紀錄：${row.name}`, wide: true, body: tableHtml([['change_date', '異動日期'], ['change_name', '異動名稱'], ['note', '異動備註'], ['staff', '經手人']], extra.changes.map(c => ({ ...c, id: null, change_date: roc(c.change_date) }))), buttons: [{ label: '關閉' }] });
  });
}

function feeDialog(row, extra) { // 常年會費、入會費、換證費收費作業
  const types = Object.keys(extra.fees);
  const m = modal({
    title: `收費：${row.name}（${row.member_no}）`, wide: true,
    body: `<form class="form-grid" id="fee"><div class="field"><label>收費項目</label><select name="fee_type">${opts(types)}</select></div><div class="field"><label>年度（民國）</label><input type="number" name="year" value="${rocYear()}"></div><div class="field"><label>金額</label><input type="number" name="amount" value="${extra.fees[types[0]]}"></div>
      <div class="field"><label>收費日期</label><input type="date" name="paid_date" value="${todayStr()}"></div><div class="field"><label>收據號碼</label><input name="receipt_no"></div><div class="field"><label>備註</label><input name="note"></div></form>
      <h3>歷次繳費紀錄</h3>${tableHtml([['paid_date', '收費日期'], ['fee_type', '收費項目'], ['year', '年度'], ['amount', '金額'], ['receipt_no', '收據號碼'], ['staff', '經手人']], extra.payments.map(p => ({ ...p, id: null, paid_date: roc(p.paid_date) })))}`,
    buttons: [{ label: '離開' }, { label: '確認收費', cls: 'primary', onClick: async (close, el) => {
      const f = $('#fee', el);
      await api('POST', '/api/admin/e/payments', { member_id: row.id, fee_type: f.fee_type.value, year: f.year.value, amount: f.amount.value, paid_date: f.paid_date.value, receipt_no: f.receipt_no.value, note: f.note.value });
      close(); toast('收費完成'); route();
    } }],
  });
  $('[name=fee_type]', m.el).addEventListener('change', e => { $('[name=amount]', m.el).value = extra.fees[e.target.value]; });
}

function certDialog(row, cert) { // 列印證書：先輸入日期
  modal({
    title: '列印會員證書',
    body: `<form class="stack"><label>證書日期<input type="date" name="d" value="${todayStr()}"></label></form><p class="muted">證書內文與署名可在「收費管理 → 收費金額／證書設定」調整。</p>`,
    buttons: [{ label: '取消' }, { label: '列印', cls: 'primary', onClick: (close, el) => {
      const [y, mo, d] = $('form', el).d.value.split('-').map(Number);
      const text = String(cert.text || '').replace(/\{(\w+)\}/g, (_, k) => row[k] == null ? '' : row[k]);
      close();
      printHtml(`<div class="print-doc cert-doc"><h1>${esc(cert.site)}</h1><h2>會員證書</h2><p class="cert-text">${esc(text)}</p><p class="cert-sign">${esc(cert.site)}　理事長　${esc(cert.signer || '')}</p><p class="cert-date">中華民國 ${y - 1911} 年 ${mo} 月 ${d} 日</p></div>`);
    } }],
  });
}

// ───────────────────────── 報表 ─────────────────────────
async function viewReports(module, query) {
  const reps = META.reports.filter(r => r.module === module);
  if (!reps.length) throw new Error('找不到報表');
  const cur = reps.find(r => r.key === query.r) || reps[0];
  const paramInput = p => {
    const lab = esc(p.label) + (p.required ? '<b class="req">＊</b>' : '');
    if (p.type === 'date') return `<label>${lab}<input type="date" name="${p.name}"></label>`;
    if (p.type === 'month') return `<label>${lab}<select name="${p.name}">${opts(Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} 月`]), new Date().getMonth() + 1)}</select></label>`;
    if (p.type === 'rocyear') return `<label>${lab}<input type="number" name="${p.name}" value="${rocYear()}"></label>`;
    if (p.type === 'select') return `<label>${lab}<select name="${p.name}">${opts(p.options)}</select></label>`;
    if (p.type === 'code') return `<label>${lab}<select name="${p.name}">${codeOpts(p.kind, '', '全部')}</select></label>`;
    if (p.type === 'attendee') return `<label class="wide">${lab}${pickerHtml(p.name, '/api/admin/attendees', '', '', '輸入姓名、醫師證號或會員證號')}</label>`;
    if (p.type === 'ref') return `<label class="wide">${lab}${pickerHtml(p.name, `/api/admin/e/${p.ref}/options`, '', '')}</label>`;
    return '';
  };
  view.innerHTML = `<div class="page-head"><h1>${esc(META.modules[module])}：報表</h1></div>
    <div class="report-layout"><div class="report-menu card">${reps.map(r => `<a href="#/reports/${module}?r=${r.key}" class="${r === cur ? 'on' : ''}">${esc(r.label)}</a>`).join('')}</div>
    <div><form class="card filters" id="rp">${cur.params.map(paramInput).join('')}<button class="btn primary">產生報表</button></form><div id="rp-out"></div></div></div>`;
  bindInputs(view);
  let data = null;
  const run = async () => {
    const p = {};
    for (const el of $('#rp').elements) if (el.name && el.value !== '') p[el.name] = el.value;
    data = await api('GET', `/api/admin/report/${cur.key}?${qs(p)}`);
    $('#rp-out').innerHTML = `<div class="card"><div class="page-head sub"><h2>${esc(data.title)}</h2><div class="actions"><button class="btn sm" data-act="print">列印</button><button class="btn sm" data-act="csv">匯出 CSV</button></div></div>${data.summary ? `<p class="summary">${esc(data.summary)}</p>` : ''}${tableHtml(data.columns, data.rows)}</div>`;
  };
  $('#rp').addEventListener('submit', e => { e.preventDefault(); run().catch(err => toast(err.message, 'err')); });
  view.onclick = e => {
    const act = e.target.dataset.act;
    if (!data || !act) return;
    if (act === 'csv') downloadCsv(`${data.title}.csv`, data.columns, data.rows);
    if (act === 'print') printHtml(reportPrint(data));
  };
  if (!cur.params.some(p => p.required)) await run();
}
function reportPrint(d) {
  const t = todayStr().split('-').map(Number);
  return `<div class="print-doc${d.certificate ? ' cert-doc' : ''}"><h1>${esc(d.site)}</h1><h2>${esc(d.title)}</h2>${d.summary ? `<p class="${d.certificate ? 'cert-text' : 'summary'}">${esc(d.summary)}</p>` : ''}
    <table><thead><tr>${d.columns.map(c => `<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr>${d.columns.map(c => `<td>${esc(r[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${d.certificate ? `<p class="cert-sign">${esc(d.site)}　理事長　${esc(d.signer || '')}</p><p class="cert-date">中華民國 ${t[0] - 1911} 年 ${t[1]} 月 ${t[2]} 日</p>` : `<p class="print-foot">列印日期：${roc(todayStr())}</p>`}</div>`;
}

// ───────────────────────── 簽到管理 ─────────────────────────
async function viewCheckinPick() {
  const d = await api('GET', '/api/admin/e/courses?' + qs({ size: 30 }));
  const t = todayStr();
  view.onclick = null;
  view.innerHTML = `<div class="page-head"><h1>電腦簽到／簽到維護</h1></div><p class="muted">請選擇課程。今天的課程會標示在最上方。</p>
    <div class="table-wrap card"><table class="grid"><thead><tr><th>課程日期</th><th>時間</th><th>課程名稱</th><th>講師</th><th></th></tr></thead><tbody>${d.rows.sort((a, b) => (b.course_date === t) - (a.course_date === t)).map(c => `<tr class="${c.course_date === t ? 'today' : ''}"><td>${roc(c.course_date)}${c.course_date === t ? ' <span class="tag ok">今天</span>' : ''}</td><td>${esc(c.start_time || '')}</td><td>${esc(c.name)}</td><td>${esc(c.lecturer || '')}</td><td class="row-act"><a class="btn sm primary" href="#/checkin/${c.id}">簽到</a></td></tr>`).join('')}</tbody></table></div>`;
}

async function viewCheckin(courseId) {
  let d = await api('GET', `/api/admin/courses/${courseId}/attendance`);
  const c = d.course;
  view.innerHTML = `<div class="page-head no-kiosk"><h1>簽到管理：${esc(c.name)}</h1><div class="actions"><a class="btn" href="#/checkin">← 選擇課程</a><button class="btn" data-act="roster">列印簽到人員名冊</button><button class="btn primary" data-act="kiosk">進入刷卡簽到畫面</button></div></div>
    <h1 class="kiosk-title">請各位學員刷卡簽到</h1>
    <div class="checkin-layout">
      <div class="card"><h3>課程說明</h3><dl class="kv"><dt>課程名稱</dt><dd>${esc(c.name)}</dd><dt>課程日期</dt><dd>${roc(c.course_date)}</dd><dt>課程時間</dt><dd>${esc(c.start_time || '')}</dd><dt>講師</dt><dd>${esc(c.lecturer || '')}</dd></dl>
        <h3>認定說明</h3>${d.accreditations.length ? tableHtml([['cert_no', '認定字號'], ['society', '醫學會名稱'], ['dept', '學分科別'], ['credits', '學分數']], d.accreditations.map(a => ({ ...a, id: null }))) : '<p class="muted">尚未設定學分認定</p>'}</div>
      <div class="card"><h3>已報到清單　<span class="count" id="ck-count"></span></h3>
        <form id="ck" class="filters"><input name="q" class="grow" placeholder="刷學員證，或輸入醫師證號／會員證號／身分證號／姓名" autocomplete="off"><button class="btn primary">報到</button></form>
        <div id="ck-msg" class="ck-msg"></div><div id="ck-list"></div></div>
    </div><p class="kiosk-hint">按 Esc 鍵離開簽到畫面</p>`;
  const input = $('#ck [name=q]'), msg = $('#ck-msg');
  const draw = () => {
    $('#ck-count').textContent = `報到人數：${d.attendees.length}`;
    $('#ck-list').innerHTML = tableHtml([['name', '中文姓名'], ['doc_cert_no', '醫證號碼'], ['id_no', '身分證號'], ['time', '報到時間'], ['kind_label', '身分別'], ['method', '方式']], d.attendees, r => `<button class="btn sm danger ghost no-kiosk" data-del="${r.id}">刪除</button>`);
  };
  const say = (text, cls) => { msg.textContent = text; msg.className = 'ck-msg ' + cls; };
  const reload = async () => { d = await api('GET', `/api/admin/courses/${courseId}/attendance`); draw(); };
  async function checkin(body) {
    try {
      const r = await api('POST', `/api/admin/courses/${courseId}/checkin`, body);
      if (r.candidates) {
        const m = modal({ title: '符合的學員不只一位，請選擇', body: `<div class="choice-list">${r.candidates.map((x, i) => `<button type="button" class="btn block" data-i="${i}">${esc(x.label)}</button>`).join('')}</div>`, buttons: [{ label: '取消' }] });
        m.el.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { m.close(); const x = r.candidates[b.dataset.i]; checkin({ kind: x.kind, person_id: x.person_id }); } });
        return;
      }
      if (r.duplicate) say(`${r.name} 已經報到過了`, 'warn'); else { say(`✓ ${r.name} 報到成功（${r.time}）`, 'good'); await reload(); }
    } catch (e) { say(e.message, 'bad'); }
    input.value = ''; input.focus();
  }
  $('#ck').addEventListener('submit', e => { e.preventDefault(); const q = input.value.trim(); if (q) checkin({ q }); });
  view.onclick = async e => {
    const del = e.target.closest('[data-del]');
    if (del) { if (await confirmBox('確定刪除這筆簽到紀錄？相關的學分認定也會一併移除。', '刪除')) { await api('DELETE', `/api/admin/attendance/${del.dataset.del}`); await reload(); } return; }
    const act = e.target.dataset.act;
    if (act === 'kiosk') { document.body.classList.add('kiosk'); input.focus(); }
    if (act === 'roster') printHtml(reportPrint(await api('GET', `/api/admin/report/course_roster?course=${courseId}`)));
  };
  draw(); input.focus();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.body.classList.remove('kiosk'); });

// ───────────────────────── 線上教室（遠端即時教學）─────────────────────────
const liveTag = st => `<span class="tag ${st === '上課中' ? 'live-on' : st === '已結束' ? 'off' : 'warn'}">${st === '上課中' ? '● 上課中' : esc(st)}</span>`;
async function viewLive() {
  const rows = await api('GET', '/api/admin/live');
  view.innerHTML = `<div class="page-head"><h1>線上教室</h1><div class="actions"><a class="btn" href="#/settings/course">線上教室設定</a><a class="btn primary" href="#/e/courses/new">＋ 新增課程</a></div></div>
    <p class="muted">課程的「授課方式」設為「線上直播」或「實體＋線上」後會列在這裡。點選課程可取得講師連結、進入講師端，並在課後把線上出席轉入簽到紀錄。</p>
    <div class="card">${rows.length ? `<div class="table-wrap"><table class="grid click"><thead><tr><th>課程日期</th><th>時間</th><th>課程名稱</th><th>講師</th><th>授課方式</th><th>教室狀態</th><th>目前在線</th><th>曾進教室</th><th>已轉入簽到</th></tr></thead><tbody>${rows.map(r => `<tr data-id="${r.id}"${r.course_date === todayStr() ? ' class="today"' : ''}><td>${roc(r.course_date)}</td><td>${esc(r.start_time || '')}</td><td>${esc(r.name)}</td><td>${esc(r.lecturer || '')}</td><td>${esc(r.mode)}${r.live_url ? '<br><small>外部視訊會議</small>' : ''}</td><td>${liveTag(r.status)}</td><td>${r.online}</td><td>${r.joined}</td><td>${r.attended}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">目前沒有線上課程。請到「課程新增／課程查詢」把課程的授課方式改為「線上直播」。</div>'}</div>`;
  view.onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = `#/live/${tr.dataset.id}`; };
}

async function viewLiveRoom(id) {
  let d = await api('GET', `/api/admin/live/${id}`);
  const picked = new Set();
  let first = true;
  const hostLink = () => `${location.origin}/#/teach/${d.course.id}/${d.room.host_key}`;
  const render = () => {
    const c = d.course, r = d.room, n = d.rollcalls.length;
    if (first) { d.rows.filter(x => x.qualified && !x.attended).forEach(x => picked.add(x.member_id)); first = false; }
    for (const mid of [...picked]) if (!d.rows.some(x => x.member_id === mid && !x.attended)) picked.delete(mid);
    view.innerHTML = `<div class="page-head"><h1>線上教室：${esc(c.name)}</h1><div class="actions"><a class="btn" href="#/live">← 線上教室</a><a class="btn" href="#/e/courses/${c.id}">編輯課程</a><a class="btn primary" href="/#/teach/${c.id}" target="_blank" rel="noopener">進入講師端 ↗</a></div></div>
      <div class="card"><div class="live-info"><div><small>教室狀態</small><b>${liveTag(r.status)}</b></div><div><small>課程時間</small><b>${roc(c.course_date)} ${esc(c.start_time || '')}（${esc(c.hours ?? '')} 小時）</b></div><div><small>授課方式</small><b>${esc(c.mode)}${c.live_url ? '・外部視訊會議' : '・內建直播'}</b></div><div><small>最近一次開始</small><b>${r.started_at ? roc(r.started_at, true) : '—'}</b></div><div><small>結束</small><b>${r.ended_at ? roc(r.ended_at, true) : '—'}</b></div><div><small>實際上課時間</small><b>${r.minutes} 分鐘</b></div><div><small>目前在線</small><b>${d.online} 人</b></div></div></div>
      <div class="card"><h3>講師連結</h3><p class="muted">把這個連結交給講師，講師不需要帳號就能進入講師端開鏡頭、分享螢幕、點名與結束上課。請只給講師本人，不要公開張貼；重新產生後舊連結立即失效。公會人員可直接按右上角「進入講師端」。</p>
        <div class="filters"><input class="grow" id="host-link" readonly value="${esc(hostLink())}" aria-label="講師連結"><button class="btn primary" data-act="copy">複製連結</button><button class="btn danger" data-act="reset">重新產生</button></div></div>
      <div class="card"><div class="page-head sub"><h2>線上出席紀錄</h2><div class="actions"><button class="btn sm" data-act="reload">重新整理</button><button class="btn sm" data-act="csv">匯出 CSV</button></div></div>
        <p class="summary">系統依在線時間與點名回應預先勾選符合條件的學員：在線時間達實際上課時間的 ${d.rule.min_percent}%${d.rule.min_rollcalls ? `，且點名至少回應 ${d.rule.min_rollcalls} 次` : ''}。可自行增減勾選後再轉入簽到；條件可在「線上教室設定」調整。</p>
        ${d.rows.length ? `<div class="table-wrap"><table class="grid live-att"><thead><tr><th><input type="checkbox" id="pick-all" aria-label="全選"></th><th>會員證號</th><th>姓名</th><th>醫師證號</th><th>進入時間</th><th>最後在線</th><th>在線時間</th><th>占上課時間</th><th>點名回應</th><th>簽到紀錄</th></tr></thead><tbody>${d.rows.map(x => `<tr><td>${x.attended ? '' : `<input type="checkbox" data-pick="${x.member_id}"${picked.has(x.member_id) ? ' checked' : ''} aria-label="選取 ${esc(x.name)}">`}</td><td>${esc(x.member_no)}</td><td>${esc(x.name)}</td><td>${esc(x.doc_cert_no || '')}</td><td>${roc(x.first_join, true)}</td><td>${roc(x.last_seen, true)}</td><td>${x.minutes} 分</td><td>${x.percent}%${x.qualified ? '' : ' <span class="tag warn">未達條件</span>'}</td><td>${x.acks}／${n}</td><td>${x.attended ? `<span class="tag ok">已簽到（${esc(x.attended)}）</span>` : '<span class="muted">尚未</span>'}</td></tr>`).join('')}</tbody></table></div>
        <div class="form-foot"><span class="grow muted">轉入後即為這堂課的簽到紀錄，接著可到「認定管理」核給學分。</span><a class="btn" href="#/checkin/${c.id}">查看簽到紀錄</a><button class="btn primary" data-act="transfer">將勾選的 <span id="pick-n">${picked.size}</span> 人轉入簽到</button></div>` : '<div class="empty">還沒有會員進入這間教室</div>'}</div>
      <div class="card"><h3>點名紀錄</h3>${n ? tableHtml([['t', '點名時間'], ['seconds', '回應時限（秒）'], ['online', '當時在線'], ['acks', '已回應']], d.rollcalls.map(x => ({ ...x, t: roc(x.started_at, true) + String(x.started_at).slice(16, 19) }))) : '<p class="muted">這堂課還沒有點名。講師端在上課中可按「點名」，學員須在時限內回應。</p>'}</div>`;
  };
  render();
  view.onchange = e => {
    if (e.target.id === 'pick-all') { d.rows.filter(x => !x.attended).forEach(x => (e.target.checked ? picked.add(x.member_id) : picked.delete(x.member_id))); return render(); }
    const mid = Number(e.target.dataset.pick); if (!mid) return;
    if (e.target.checked) picked.add(mid); else picked.delete(mid);
    $('#pick-n').textContent = picked.size;
  };
  view.onclick = async e => {
    const act = e.target.dataset.act; if (!act) return;
    try {
      if (act === 'reload') { d = await api('GET', `/api/admin/live/${id}`); render(); }
      else if (act === 'copy') {
        const inp = $('#host-link');
        try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
        toast('已複製講師連結');
      } else if (act === 'reset') {
        if (!await confirmBox('重新產生後，舊的講師連結會立即失效，正在使用舊連結的講師端也會中斷。確定要重新產生嗎？', '重新產生')) return;
        d.room.host_key = (await api('POST', `/api/admin/live/${id}/reset-key`, {})).host_key; render(); toast('已重新產生講師連結');
      } else if (act === 'csv') {
        downloadCsv(`線上出席紀錄：${d.course.name}.csv`, [['member_no', '會員證號'], ['name', '姓名'], ['doc_cert_no', '醫師證號'], ['first_join', '進入時間'], ['last_seen', '最後在線'], ['minutes', '在線分鐘'], ['percent', '占上課時間%'], ['acks', '點名回應次數'], ['total', '點名次數'], ['att', '簽到紀錄']], d.rows.map(x => ({ ...x, total: d.rollcalls.length, att: x.attended || '' })));
      } else if (act === 'transfer') {
        if (!picked.size) return toast('請先勾選要轉入簽到的學員', 'err');
        if (!await confirmBox(`確定將勾選的 ${picked.size} 位學員登錄為這堂課的簽到紀錄（線上）嗎？`, '轉入簽到')) return;
        const res = await api('POST', `/api/admin/live/${id}/attendance`, { member_ids: [...picked] });
        picked.clear(); d = await api('GET', `/api/admin/live/${id}`); render();
        toast(`已轉入 ${res.added} 人${res.skipped ? `（${res.skipped} 人原本已有簽到紀錄）` : ''}`);
      }
    } catch (err) { toast(err.message, 'err'); }
  };
}

// ───────────────────────── 認定管理 ─────────────────────────
async function viewGrants(query) {
  let acc = null, list = null;
  view.innerHTML = `<div class="page-head"><h1>認定管理</h1></div><p class="muted">先選擇課程與認定字號，再勾選學分被承認的到課學員。</p>
    <div class="card filters"><label class="wide">課程${pickerHtml('course', '/api/admin/e/courses/options', '', '')}</label><label>認定字號<select id="acc-sel"><option value="">請先選擇課程</option></select></label></div><div id="gr"></div>`;
  bindInputs(view);
  const sel = $('#acc-sel');
  async function loadCourse(courseId, pickAcc) {
    const d = await api('GET', `/api/admin/courses/${courseId}/attendance`);
    sel.innerHTML = d.accreditations.length ? opts(d.accreditations.map(a => [a.id, `${a.cert_no}（${a.society || ''}，${a.credits ?? ''} 學分）`]), pickAcc) : '<option value="">此課程尚未設定學分認定</option>';
    if (d.accreditations.length) await loadAcc(sel.value); else $('#gr').innerHTML = '';
    return d;
  }
  async function loadAcc(id) {
    const d = await api('GET', `/api/admin/accreditations/${id}/grants`);
    acc = d.accreditation; list = d.attendees;
    $('#gr').innerHTML = `<div class="card"><div class="page-head sub"><h2>${esc(acc.cert_no)}　到課名單（${list.length} 人）</h2><div class="actions"><button class="btn sm" data-act="all">全選</button><button class="btn sm" data-act="none">全不選</button><button class="btn sm" data-act="csv">匯出學會申報檔</button><button class="btn primary" data-act="save">儲存認定</button></div></div>
      ${d.any ? '' : '<p class="summary">此認定字號尚未設定承認名單，已預設全部勾選，確認後請按「儲存認定」。</p>'}
      ${list.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>承認</th><th>中文姓名</th><th>醫師證號</th><th>身分別</th><th>報到時間</th><th>方式</th></tr></thead><tbody>${list.map(a => `<tr><td><input type="checkbox" value="${a.id}"${a.granted || !d.any ? ' checked' : ''}></td><td>${esc(a.name)}</td><td>${esc(a.doc_cert_no)}</td><td>${esc(a.kind_label)}</td><td>${esc(a.time)}</td><td>${esc(a.method || '現場')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">此課程尚無簽到紀錄</div>'}</div>`;
  }
  $('.picker', view).addEventListener('pick', e => loadCourse(e.detail.id).catch(err => toast(err.message, 'err')));
  sel.addEventListener('change', () => sel.value && loadAcc(sel.value).catch(err => toast(err.message, 'err')));
  view.onclick = async e => {
    const act = e.target.dataset.act;
    if (!act || !acc) return;
    const boxes = $$('#gr tbody input[type=checkbox]');
    if (act === 'all' || act === 'none') boxes.forEach(b => { b.checked = act === 'all'; });
    if (act === 'save') { try { const r = await api('PUT', `/api/admin/accreditations/${acc.id}/grants`, { attendance_ids: boxes.filter(b => b.checked).map(b => Number(b.value)) }); toast(`已儲存，承認 ${r.count} 人`); await loadAcc(acc.id); } catch (err) { toast(err.message, 'err'); } }
    if (act === 'csv') location.href = `/api/admin/accreditations/${acc.id}/grants-export`;
  };
  if (query.acc) {
    const a = await api('GET', `/api/admin/e/accreditations/${query.acc}`);
    if (a.course_id) { $('.picker input[type=hidden]', view).value = a.course_id; $('.picker-text', view).value = a.course_id__label || ''; await loadCourse(a.course_id, a.id); }
    else $('#gr').innerHTML = '<div class="empty card">此認定字號尚未指定課程，請先在「學分認定」補上認定課程。</div>';
  }
}

// ───────────────────────── 學員證製作（Code 39 條碼）─────────────────────────
const C39 = { 0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100', A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000', F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100', K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010', P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110', U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000', Z: '011010000', '-': '010000101', '*': '010010100' };
function barcodeSvg(text) {
  const chars = ('*' + String(text || '').toUpperCase().replace(/[^0-9A-Z-]/g, '') + '*').split('');
  let x = 0, bars = '';
  for (const ch of chars) {
    const pat = C39[ch];
    for (let i = 0; i < 9; i++) { const w = pat[i] === '1' ? 3 : 1; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="40"/>`; x += w; }
    x += 1;
  }
  return `<svg viewBox="0 0 ${x} 40" preserveAspectRatio="none" class="barcode" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
}
async function viewCards() {
  const cards = [];
  view.innerHTML = `<div class="page-head"><h1>學員證製作</h1><div class="actions"><button class="btn primary" data-act="print">列印學員證</button></div></div>
    <div class="card filters"><label>年度（民國）<input type="number" id="cy" value="${rocYear()}"></label><label class="wide">加入學員${pickerHtml('p', '/api/admin/attendees', '', '', '輸入姓名、醫師證號或會員證號')}</label><label class="wide">或加入整堂課的報到學員${pickerHtml('c', '/api/admin/e/courses/options', '', '', '選擇課程')}</label></div>
    <div id="cards"></div><p class="muted">條碼內容為醫師證號（Code 39），可用條碼機於簽到畫面刷讀。大量印製前請先用實際的條碼機試刷一張。</p>`;
  bindInputs(view);
  const draw = () => { $('#cards').innerHTML = cards.length ? `<div class="card">${tableHtml([['name', '中文姓名'], ['doc_cert_no', '醫師證號'], ['kind_label', '會員別']], cards.map((c, i) => ({ ...c, id: i })), r => `<button class="btn sm danger ghost" data-rm="${r.id}">移除</button>`)}</div>` : '<div class="empty card">製作清單是空的，請由上方加入學員</div>'; };
  const add = c => { if (c.doc_cert_no && !cards.some(x => x.key === c.key)) cards.push(c); };
  const [pp, cp] = $$('.picker', view);
  pp.addEventListener('pick', e => { const r = e.detail; add({ key: r.id, name: r.name, doc_cert_no: r.doc_cert_no, kind_label: r.id[0] === 'm' ? '會員' : '非會員' }); $('.picker-text', pp).value = ''; $('input[type=hidden]', pp).value = ''; draw(); });
  cp.addEventListener('pick', async e => { const d = await api('GET', `/api/admin/courses/${e.detail.id}/attendance`); d.attendees.forEach(a => add({ key: `${a.kind}:${a.person_id}`, name: a.name, doc_cert_no: a.doc_cert_no, kind_label: a.kind_label })); draw(); });
  view.onclick = e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { cards.splice(Number(rm.dataset.rm), 1); return draw(); }
    if (e.target.dataset.act === 'print') {
      if (!cards.length) return toast('製作清單是空的', 'err');
      printHtml(`<div class="id-cards">${cards.map(c => `<div class="id-card"><div class="id-org">${esc(META.site)}</div><div class="id-title">學術課程學員證　${esc($('#cy').value)} 年度</div><div class="id-name">${esc(c.name)}</div><div class="id-no">醫師證號 ${esc(c.doc_cert_no)}　${esc(c.kind_label)}</div>${barcodeSvg(c.doc_cert_no)}</div>`).join('')}</div>`);
    }
  };
  draw();
}

// ───────────────────────── 網站會員：會籍變更、密碼變更 ─────────────────────────
async function viewRequests() {
  let status = '未處理';
  view.innerHTML = `<div class="page-head"><h1>會籍變更</h1></div><p class="muted">會員由公會網站送出的資料修改申請。處理完成後，會員登入網站即可看到處理狀態。</p>
    <div class="tabs" id="rq-tabs">${['未處理', '已處理', '退回', '全部'].map(s => `<a role="button" tabindex="0" data-s="${s}" class="${s === status ? 'on' : ''}">${s}</a>`).join('')}</div><div id="rq"></div>`;
  const load = async () => {
    const d = await api('GET', '/api/admin/e/change_requests?' + qs({ size: 100, f_status: status === '全部' ? '' : status }));
    $('#rq').innerHTML = d.rows.length ? `<div class="table-wrap card"><table class="grid click"><thead><tr><th>送出時間</th><th>會員</th><th>處理狀態</th><th>處理人員</th><th>處理時間</th></tr></thead><tbody>${d.rows.map(r => `<tr data-id="${r.id}"><td>${roc(r.submitted_at, true)}</td><td>${esc(r.member_id__label)}</td><td><span class="tag ${r.status === '未處理' ? 'warn' : r.status === '已處理' ? 'ok' : 'off'}">${esc(r.status)}</span></td><td>${esc(r.handled_by || '')}</td><td>${roc(r.handled_at, true)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty card">沒有資料</div>';
  };
  view.onclick = async e => {
    const tab = e.target.closest('[data-s]');
    if (tab) { status = tab.dataset.s; $$('#rq-tabs a').forEach(a => a.classList.toggle('on', a === tab)); return load(); }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const d = await api('GET', `/api/admin/change-requests/${tr.dataset.id}`), r = d.request;
    const handle = action => async (close, el) => { await api('POST', `/api/admin/change-requests/${r.id}/handle`, { action, reply: $('[name=reply]', el).value }); close(); toast('已更新處理狀態'); load(); };
    modal({
      title: `會籍變更申請：${r.member_id__label}`, wide: true,
      body: `<table class="grid"><thead><tr><th>欄位</th><th>目前資料</th><th>申請變更為</th></tr></thead><tbody>${d.diff.map(x => `<tr><td>${esc(x.label)}${x.manual ? '<br><small class="muted">需手動更新</small>' : ''}</td><td>${esc(x.current)}</td><td><b>${esc(x.requested)}</b></td></tr>`).join('')}</tbody></table>
        ${r.note ? `<p><b>會員說明：</b>${esc(r.note)}</p>` : ''}
        <label class="stack">處理說明（會員可見）<input name="reply" value="${esc(r.reply || '')}"${r.status === '未處理' ? '' : ' disabled'}></label>
        ${r.status === '未處理' ? '<p class="muted">「套用並完成」會直接把申請內容寫入會員資料並留下異動紀錄；服務院所需由會務人員到會員資料手動更新。</p>' : `<p class="muted">已由 ${esc(r.handled_by || '')} 於 ${roc(r.handled_at, true)} 處理（${esc(r.status)}）。</p>`}`,
      buttons: r.status === '未處理' ? [{ label: '退回', cls: 'danger ghost', onClick: handle('reject') }, { label: '僅標記變更完成', onClick: handle('done') }, { label: '套用並完成', cls: 'primary', onClick: handle('apply') }] : [{ label: '關閉' }],
    });
  };
  await load();
}

async function viewWebpw() {
  view.innerHTML = `<div class="page-head"><h1>會員密碼變更</h1></div><p class="muted">會員忘記網站密碼時，可在此重新設定。系統只儲存加密後的密碼，無法查看原密碼。</p>
    <form class="card filters" id="wp"><input name="q" class="grow" placeholder="會員證號、醫師證號或中文姓名" autofocus><button class="btn primary">查詢</button></form><div id="wpr"></div>`;
  let rows = [];
  $('#wp').addEventListener('submit', async e => {
    e.preventDefault();
    rows = await api('GET', '/api/admin/webpw/search?' + qs({ q: e.target.q.value.trim() }));
    $('#wpr').innerHTML = `<div class="card">${tableHtml([['member_no', '會員證號'], ['name', '中文姓名'], ['doc_cert_no', '醫師證號'], ['status', '會員狀態'], ['pw', '網站密碼']], rows.map(r => ({ ...r, pw: r.has_pw ? '已設定' : '未設定' })), r => `<button class="btn sm" data-pw="${r.id}">重設密碼</button>`)}</div>`;
  });
  view.onclick = e => {
    const b = e.target.closest('[data-pw]');
    if (!b) return;
    const r = rows.find(x => String(x.id) === b.dataset.pw);
    modal({
      title: `重設網站密碼：${r.name}（${r.member_no}）`,
      body: '<form class="stack"><label>新密碼（至少 8 碼）<input type="password" name="p1" autocomplete="new-password"></label><label>再次輸入<input type="password" name="p2" autocomplete="new-password"></label></form><p class="muted">重設後該會員已登入的裝置會被登出。</p>',
      buttons: [{ label: '取消' }, { label: '重設密碼', cls: 'primary', onClick: async (close, el) => {
        const f = $('form', el);
        if (f.p1.value !== f.p2.value) throw new Error('兩次輸入的密碼不一致');
        await api('POST', `/api/admin/webpw/${r.id}`, { password: f.p1.value });
        close(); toast('密碼已重設');
      } }],
    });
  };
}

// ───────────────────────── 康樂活動報名結果 ─────────────────────────
async function viewEventRegs(id) {
  const d = await api('GET', `/api/admin/events/${id}/registrations`);
  const columns = [['no', '序號'], ['name', '姓名'], ['member_no', '會員證號'], ...d.fields.map(f => ['f_' + f, f]), ['at', '報名時間']];
  const rows = d.rows.map((r, i) => ({ no: i + 1, name: r.name, member_no: r.member_no, at: roc(r.created_at, true), ...Object.fromEntries(d.fields.map(f => ['f_' + f, r.data[f] || ''])) }));
  const data = { site: META.site, title: `康樂活動報名清單：${d.event.name}`, summary: `活動日期 ${roc(d.event.event_date)}　報名人數 ${rows.length} 人`, columns, rows };
  view.innerHTML = `<div class="page-head"><h1>已報名資訊：${esc(d.event.name)}</h1><div class="actions"><a class="btn" href="#/e/events/${id}">← 返回活動</a><button class="btn" data-act="csv">匯出 CSV</button><button class="btn primary" data-act="print">列印清單</button></div></div>
    <div class="card"><p class="summary">${esc(data.summary)}</p>${tableHtml(columns, rows)}</div>`;
  view.onclick = e => {
    if (e.target.dataset.act === 'csv') downloadCsv(`${data.title}.csv`, columns, rows);
    if (e.target.dataset.act === 'print') printHtml(reportPrint(data));
  };
}

// ───────────────────────── 系統設定（預設值）─────────────────────────
async function viewSettings(module) {
  const keys = Object.entries(META.settings).filter(([, m]) => m.module === module);
  if (!keys.length) throw new Error('找不到頁面');
  const vals = await api('GET', '/api/admin/settings');
  view.onclick = null;
  view.innerHTML = `<div class="page-head"><h1>${esc(META.modules[module])}：設定</h1></div>
    <form class="card form" id="st"><div class="form-grid one">${keys.map(([k, m]) => `<div class="field"><label>${esc(m.label)}</label>${m.type === 'file' ? fileHtml(k, vals[k]) : m.type === 'textarea' ? `<textarea name="${k}" rows="3">${esc(vals[k])}</textarea>` : `<input name="${k}" type="${m.type === 'number' ? 'number' : 'text'}" value="${esc(vals[k])}">`}</div>`).join('')}</div>
    <div class="form-foot"><span class="grow"></span><button class="btn primary">存檔</button></div></form>`;
  bindInputs(view);
  $('#st').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('PUT', '/api/admin/settings', Object.fromEntries(keys.map(([k]) => [k, e.target.elements[k].value]))); toast('已存檔'); } catch (err) { toast(err.message, 'err'); }
  });
}

boot();
