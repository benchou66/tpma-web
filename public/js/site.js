'use strict';
// 公會網站前台（民眾區＋會員專區）
let ME = null, SET = {};
const view = $('#view');

const NAV = [
  ['首頁', '#/'],
  ['關於公會', '#/about', [['公會簡介', '#/about'], ['理監事名錄', '#/officers'], ['聯絡我們', '#/contact']]],
  ['消息公告', '#/news'],
  ['講座專欄', '#/lectures'],
  ['學術活動', '#/courses', [['學術課程', '#/courses'], ['其他單位活動', '#/activities']]],
  ['康樂活動', '#/events'],
  ['便民服務', '#/forms', [['表格下載', '#/forms'], ['法令規章', '#/laws'], ['衛生所', '#/health'], ['相關網站', '#/links']]],
  ['癌症諮詢', '#/cancer'],
  ['會員專區', '#/member'],
];
const MEMBER_MENU = [['會員首頁', '#/member'], ['會籍資料與變更', '#/member/profile'], ['繳費紀錄', '#/member/payments'], ['學分與到課紀錄', '#/member/credits'], ['活動報名紀錄', '#/member/regs'], ['會員討論區', '#/forum/member'], ['變更密碼', '#/member/password']];

// ───────────────────────── 外框 ─────────────────────────
function renderChrome() {
  const name = SET.site_name || '台北市醫師公會';
  document.title = name;
  const n = $('#notice');
  n.hidden = !SET.site_notice; n.textContent = SET.site_notice || '';
  $('#hdr').innerHTML = `<div class="wrap hdr-top"><a class="logo" href="#/"><span class="logo-mark" aria-hidden="true">醫</span><span class="logo-text">${esc(name)}</span></a><span class="grow"></span>
    <div class="hdr-user">${ME ? `<a class="hello" href="#/member">${esc(ME.name)} 醫師</a><button class="btn sm" data-act="logout">登出</button>` : '<a class="btn sm primary" href="#/login">會員登入</a>'}</div>
    <button class="nav-toggle" aria-label="開啟選單">☰</button></div>
    <nav class="main-nav" aria-label="主選單"><ul class="wrap">${NAV.map(([t, h, sub]) => `<li><a href="${h}">${t}</a>${sub ? `<ul>${sub.map(([st, sh]) => `<li><a href="${sh}">${st}</a></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></nav>`;
  const contact = [SET.contact_addr && `會址：${esc(SET.contact_addr)}`, SET.contact_tel && `電話：${esc(SET.contact_tel)}`, SET.contact_fax && `傳真：${esc(SET.contact_fax)}`, SET.contact_email && `信箱：${esc(SET.contact_email)}`].filter(Boolean);
  $('#ftr').innerHTML = `<div class="wrap ftr-grid"><div><div class="ftr-name">${esc(name)}</div>${contact.length ? `<p>${contact.join('　')}</p>` : ''}</div>
    <div class="ftr-links"><a href="#/about">公會簡介</a><a href="#/contact">聯絡我們</a><a href="#/links">相關網站</a><a href="/admin">會務管理後台</a></div></div>`;
  $('.nav-toggle').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('.main-nav').addEventListener('click', e => { if (e.target.closest('a')) document.body.classList.remove('nav-open'); });
  const out = $('[data-act=logout]');
  if (out) out.addEventListener('click', async () => { await api('POST', '/api/site/logout'); ME = null; renderChrome(); toast('您已登出'); if (location.hash.startsWith('#/member') || location.hash.startsWith('#/forum/member')) location.hash = '#/'; else route(); });
}

const shell = (title, body, sub) => `<div class="page-title"><div class="wrap"><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div><div class="wrap page-body">${body}</div>`;
const lockTag = access => (access === '會員' ? ' <span class="tag lock">會員限定</span>' : '');
const back = (href, text) => `<p class="back-link"><a href="${href}">← ${esc(text)}</a></p>`;
const noData = text => `<div class="empty card">${esc(text || '目前沒有資料')}</div>`;
// 線上課程的標示：直播進行中顯示紅色「直播中」，其餘顯示授課方式
const modeTag = c => (!c.mode || c.mode === '實體' ? '' : c.live_status === '上課中' ? ' <span class="tag live-on">● 直播中</span>' : ` <span class="tag brand">${c.mode === '線上直播' ? '線上' : '實體＋線上'}</span>`);
const newsLi = r => `<li><a href="#/news/${r.id}"><time>${roc(r.publish_date)}</time><span class="tag brand">${esc(r.category)}</span><span class="t">${esc(r.title)}${lockTag(r.access)}</span></a></li>`;
const needLogin = msg => shell('會員專區', `<div class="card gate"><h2>${esc(msg || '請先登入會員')}</h2><p>此內容僅提供本會會員閱讀或使用。</p><a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">會員登入</a></div>`);

// ───────────────────────── 路由 ─────────────────────────
const ROUTES = [
  [/^$/, home], [/^about$/, () => staticPage('about')], [/^contact$/, () => staticPage('contact')], [/^officers$/, officers],
  [/^news$/, newsList], [/^news\/(\d+)$/, newsItem], [/^lectures$/, lectures], [/^lectures\/(\d+)$/, lecture],
  [/^courses$/, courses], [/^courses\/(\d+)$/, course], [/^activities$/, activities],
  [/^live\/(\d+)$/, (q, id) => Live.viewer(id)], [/^teach\/(\d+)(?:\/([\w-]+))?$/, (q, id, key) => Live.host(id, key)], // 線上教室：學員端／講師端（js/live.js）
  [/^events$/, events], [/^events\/(\d+)$/, eventItem],
  [/^forms$/, forms], [/^laws$/, laws], [/^health$/, health], [/^links$/, links],
  [/^cancer$/, cancer], [/^cancer\/(\d+)$/, cancerArticle],
  [/^forum\/(member|cancer)$/, forum], [/^board\/(\d+)$/, board], [/^topic\/(\d+)$/, topic],
  [/^login$/, login], [/^member$/, memberHome], [/^member\/(profile|payments|credits|regs|password)$/, memberPage],
];
async function route() {
  const { path, query } = parseHash(), key = path.join('/');
  Live.stop(); // 離開線上教室時關閉連線與鏡頭
  const top = ['live', 'teach'].includes(path[0]) ? '#/courses' : '#/' + (path[0] || '');
  $$('.main-nav > ul > li').forEach(li => li.classList.toggle('on', $$('a', li).some(a => a.getAttribute('href') === top) || (top === '#/' && $('a', li).getAttribute('href') === '#/')));
  view.onclick = null;
  for (const [re, fn] of ROUTES) {
    const m = re.exec(key);
    if (!m) continue;
    try { await fn(query, ...m.slice(1)); }
    catch (e) { view.innerHTML = e.status === 401 ? needLogin(e.message) : shell('找不到內容', `<div class="empty card">${esc(e.message)}</div>`); }
    window.scrollTo(0, 0);
    return;
  }
  view.innerHTML = shell('找不到頁面', noData('您要找的頁面不存在。') + back('#/', '回首頁'));
}
window.addEventListener('hashchange', route);

// ───────────────────────── 首頁 ─────────────────────────
async function home() {
  const d = await api('GET', '/api/site/home');
  const hero = SET.banner_image ? ` style="background-image: linear-gradient(90deg, rgba(9,52,54,.92) 0%, rgba(9,52,54,.55) 60%, rgba(9,52,54,.2) 100%), url('${esc(encodeURI(SET.banner_image))}')"` : '';
  view.innerHTML = `<section class="hero"${hero}><div class="wrap"><p class="hero-kicker">${esc(SET.site_name || '')}</p><h1>${esc(SET.banner_title || '')}</h1><p class="hero-sub">${esc(SET.banner_sub || '')}</p>
      <div class="hero-actions"><a class="btn lg accent" href="#/courses">查詢學術課程</a><a class="btn lg light" href="#/member">${ME ? '進入會員專區' : '會員登入'}</a></div></div></section>
    ${(d.live_now || []).length ? `<div class="wrap live-now">${d.live_now.map(c => `<a href="#/live/${c.id}"><span class="tag live-on">● 直播中</span><b>${esc(c.name)}</b><span class="muted">${esc(c.lecturer || '')}</span><span class="go">進入線上教室 →</span></a>`).join('')}</div>` : ''}
    <div class="wrap home-grid">
      <section><div class="sec-head"><h2>最新消息</h2><a href="#/news">全部消息 →</a></div><ul class="news-list">${d.news.map(newsLi).join('') || '<li class="muted">目前沒有消息</li>'}</ul></section>
      <aside>
        <section class="card"><div class="sec-head"><h2>近期學術課程</h2><a href="#/courses">課程表 →</a></div>${d.courses.map(c => `<a class="mini" href="#/courses/${c.id}"><span class="mini-date"><b>${Number(c.course_date.slice(8))}</b>${Number(c.course_date.slice(5, 7))} 月</span><span><b>${esc(c.name)}</b>${modeTag(c)}<small>${esc(c.start_time || '')}　${esc(c.lecturer || '')}</small></span></a>`).join('') || '<p class="muted">目前沒有排定的課程</p>'}</section>
        ${d.events.length ? `<section class="card"><div class="sec-head"><h2>康樂活動</h2><a href="#/events">全部 →</a></div>${d.events.map(e => `<a class="mini" href="#/events/${e.id}"><span class="mini-date"><b>${Number(e.event_date.slice(8))}</b>${Number(e.event_date.slice(5, 7))} 月</span><span><b>${esc(e.name)}</b><small>${esc(e.location || '')}　報名至 ${roc(e.reg_deadline)}</small></span></a>`).join('')}</section>` : ''}
      </aside>
    </div>
    <section class="quick"><div class="wrap"><h2>便民服務</h2><div class="tiles">${[['表格下載', '入會、異動、證書申請表', '#/forms'], ['法令規章', '醫療相關法規查詢', '#/laws'], ['衛生所', '各行政區健康服務中心', '#/health'], ['癌症諮詢', '篩檢、治療與照護資訊', '#/cancer'], ['其他單位活動', '各學會、醫院活動登錄', '#/activities'], ['相關網站', '政府機關與醫療團體', '#/links']].map(([t, s, h]) => `<a class="tile" href="${h}"><b>${t}</b><span>${s}</span></a>`).join('')}</div></div></section>
    ${d.lectures.length ? `<div class="wrap page-body"><div class="sec-head"><h2>講座專欄</h2><a href="#/lectures">全部專欄 →</a></div><div class="cards-3">${d.lectures.map(l => `<a class="card link-card" href="#/lectures/${l.id}"><h3>${esc(l.title)}${lockTag(l.access)}</h3><p class="muted">${esc(l.author || '')}　${roc(l.publish_date)}</p></a>`).join('')}</div></div>` : ''}`;
}

// ───────────────────────── 關於公會 ─────────────────────────
async function staticPage(slug) {
  const p = await api('GET', `/api/site/page/${slug}`);
  view.innerHTML = shell(p.title, `<article class="card prose">${richText(p.body)}</article>`);
}
async function officers() {
  const rows = await api('GET', '/api/site/officers');
  const groups = {};
  rows.forEach(r => (groups[r.org] = groups[r.org] || []).push(r));
  view.innerHTML = shell('理監事名錄', Object.entries(groups).map(([org, list]) => `<h2 class="group-title">${esc(org)}${list[0].term ? `<small>${esc(list[0].term)}</small>` : ''}</h2><div class="people">${list.map(o => `<div class="card person">${o.photo ? `<img src="${esc(encodeURI(o.photo))}" alt="">` : `<div class="avatar" aria-hidden="true">${esc(o.name.slice(0, 1))}</div>`}<div><span class="tag brand">${esc(o.position)}</span><h3>${esc(o.name)}</h3><p class="muted">${esc(o.hospital || '')}</p>${o.intro ? `<p>${esc(o.intro)}</p>` : ''}</div></div>`).join('')}</div>`).join('') || noData());
}

// ───────────────────────── 消息公告、講座專欄 ─────────────────────────
async function newsList(q) {
  const cats = ['最新公告', '熱門消息', '最新消息', '同工專欄'], cat = cats.includes(q.cat) ? q.cat : '', page = Number(q.page) || 1;
  const d = await api('GET', '/api/site/news?' + qs({ category: cat, page }));
  const pages = Math.max(1, Math.ceil(d.total / d.size));
  view.innerHTML = shell('消息公告', `<div class="tabs"><a href="#/news" class="${cat ? '' : 'on'}">全部</a>${cats.map(c => `<a href="#/news?cat=${encodeURIComponent(c)}" class="${c === cat ? 'on' : ''}">${c}</a>`).join('')}</div>
    <ul class="news-list card">${d.rows.map(newsLi).join('') || '<li class="muted">目前沒有消息</li>'}</ul>
    ${pages > 1 ? `<div class="pager">${page > 1 ? `<a class="btn sm" href="#/news?${qs({ cat, page: page - 1 })}">‹ 上一頁</a>` : ''}<span>第 ${page} / ${pages} 頁</span>${page < pages ? `<a class="btn sm" href="#/news?${qs({ cat, page: page + 1 })}">下一頁 ›</a>` : ''}</div>` : ''}
    ${ME ? '' : '<p class="muted hint">部分公告僅限會員閱讀，登入後即可看到。</p>'}`);
}
const article = (r, meta, backHref, backText) => shell(r.title, `<article class="card prose"><p class="meta">${meta}</p>${richText(r.body)}${r.attachment ? `<p class="attach">附加檔案：${fileLink(r.attachment)}</p>` : ''}</article>${back(backHref, backText)}`);
async function newsItem(q, id) {
  const r = await api('GET', `/api/site/news/${id}`);
  view.innerHTML = article(r, `<span class="tag brand">${esc(r.category)}</span> ${roc(r.publish_date)}${lockTag(r.access)}`, '#/news', '返回消息公告');
}
async function lectures() {
  const rows = await api('GET', '/api/site/lectures');
  view.innerHTML = shell('講座專欄', `<div class="cards-3">${rows.map(l => `<a class="card link-card" href="#/lectures/${l.id}">${l.dept ? `<span class="tag brand">${esc(l.dept)}</span>` : ''}<h3>${esc(l.title)}${lockTag(l.access)}</h3><p class="muted">${esc(l.author || '')}　${roc(l.publish_date)}</p></a>`).join('')}</div>${rows.length ? '' : noData()}`, '由本會醫師撰寫的醫療新知與衛教文章');
}
async function lecture(q, id) {
  const r = await api('GET', `/api/site/lectures/${id}`);
  view.innerHTML = article(r, `${r.dept ? `<span class="tag brand">${esc(r.dept)}</span> ` : ''}作者：${esc(r.author || '')}　${r.source ? `資料來源：${esc(r.source)}　` : ''}${roc(r.publish_date)}${lockTag(r.access)}`, '#/lectures', '返回講座專欄');
}

// ───────────────────────── 學術活動 ─────────────────────────
async function courses(q) {
  const past = q.when === 'past';
  const rows = await api('GET', '/api/site/courses' + (past ? '?when=past' : ''));
  view.innerHTML = shell('學術課程', `<div class="tabs"><a href="#/courses" class="${past ? '' : 'on'}">即將舉行</a><a href="#/courses?when=past" class="${past ? 'on' : ''}">已結束</a></div>
    ${rows.length ? `<div class="table-wrap card flush"><table class="grid click"><thead><tr><th>日期</th><th>時間</th><th>課程名稱</th><th>講師</th><th>時數</th><th>學分認定</th></tr></thead><tbody>${rows.map(c => `<tr data-href="#/courses/${c.id}"><td>${roc(c.course_date)}</td><td>${esc(c.start_time || '')}</td><td><a href="#/courses/${c.id}">${esc(c.name)}</a>${modeTag(c)}</td><td>${esc(c.lecturer || '')}</td><td>${esc(c.hours ?? '')}</td><td class="small">${esc(c.accs || '—')}</td></tr>`).join('')}</tbody></table></div>` : noData(past ? '沒有已結束的課程' : '目前沒有排定的課程')}`, '醫師繼續教育課程與學分認定資訊');
  view.onclick = e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.hash = tr.dataset.href; };
}
async function course(q, id) {
  const d = await api('GET', `/api/site/courses/${id}`), c = d.course, online = c.mode && c.mode !== '實體';
  view.innerHTML = shell(c.name, `<div class="detail-grid"><article class="card prose"><h3>課程簡介</h3>${richText(c.summary || '（尚無簡介）')}
      <h3>授課講義</h3>${d.files.length ? `<ul class="file-list">${d.files.map(f => `<li>${fileLink(f)}</li>`).join('')}</ul>` : d.files_locked ? `<p class="muted">講義僅提供會員下載，請先 <a href="#/login?next=${encodeURIComponent(location.hash)}">登入會員</a>。</p>` : '<p class="muted">尚未提供講義</p>'}</article>
    <aside class="card">${online ? `<div class="live-box${c.live_status === '上課中' ? ' on' : ''}"><div class="row-head"><h3>線上教室</h3><span class="tag ${c.live_status === '上課中' ? 'live-on' : c.live_status === '已結束' ? 'off' : 'warn'}">${c.live_status === '上課中' ? '● 直播中' : esc(c.live_status || '未開始')}</span></div>
        <p class="muted small">本課程可在線上即時上課。會員登入後進入教室，系統會記錄出席時間與點名回應，課後由公會登錄到課。</p><a class="btn primary block" href="#/live/${c.id}">${c.live_status === '已結束' ? '查看我的出席紀錄' : '進入線上教室'}</a></div>` : ''}
      <dl class="kv"><dt>課程日期</dt><dd>${roc(c.course_date)}</dd><dt>課程時間</dt><dd>${esc(c.start_time || '')}</dd><dt>課程時數</dt><dd>${esc(c.hours ?? '')} 小時</dd><dt>授課方式</dt><dd>${esc(c.mode || '實體')}</dd><dt>講師</dt><dd>${esc(c.lecturer || '')}${c.lecturer_title ? `<small>${esc(c.lecturer_title)}</small>` : ''}</dd><dt>地點</dt><dd>${esc(c.location || '')}</dd></dl>
      <h3>學分認定</h3>${d.accreditations.length ? `<ul class="acc-list">${d.accreditations.map(a => `<li><b>${esc(a.society || '')}</b><span>${esc(a.dept || '')}　${esc(a.credits ?? '')} 學分</span><small>${esc(a.cert_no)}</small></li>`).join('')}</ul>` : '<p class="muted">申請中</p>'}</aside></div>${back('#/courses', '返回學術課程')}`);
}
async function activities() {
  const rows = await api('GET', '/api/site/activities');
  view.innerHTML = shell('其他單位活動', `${rows.length ? `<div class="stack-list">${rows.map(a => `<div class="card"><div class="row-head"><h3>${esc(a.activity_name)}</h3><span class="tag brand">${roc(a.activity_date)}</span></div><p class="muted">主辦：${esc(a.org_name)}　地點：${esc(a.location || '—')}　學分：${esc(a.credits || '—')}</p>${a.content ? `<p>${esc(a.content)}</p>` : ''}</div>`).join('')}</div>` : noData('目前沒有公佈中的活動')}
    <section class="card form-card"><h2>活動登錄</h2><p class="muted">各醫學會、醫療院所舉辦之學術活動，可在此登錄，經本會審核後公佈。</p>
      <form id="ext" class="form-grid"><label>申請單位名稱＊<input name="org_name" required maxlength="100"></label><label>聯絡人＊<input name="contact" required maxlength="50"></label><label>聯絡電話＊<input name="contact_tel" required maxlength="30"></label><label>聯絡信箱<input name="contact_email" type="email" maxlength="100"></label>
        <label class="span-2">活動名稱＊<input name="activity_name" required maxlength="150"></label><label>活動日期＊<input name="activity_date" type="date" required></label><label>學分說明<input name="credits" maxlength="100"></label><label class="span-2">活動地點<input name="location" maxlength="150"></label>
        <label class="span-2">活動內容<textarea name="content" rows="4" maxlength="3000"></textarea></label><div class="span-2 form-foot"><button class="btn primary">送出登錄</button></div></form></section>`, '各學會、醫院舉辦之學術活動');
  $('#ext').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', '/api/site/activities', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('已送出，待本會審核後公佈'); } catch (err) { toast(err.message, 'err'); }
  });
}

// ───────────────────────── 康樂活動 ─────────────────────────
async function events() {
  const rows = await api('GET', '/api/site/events'), t = todayStr();
  view.innerHTML = shell('康樂活動', rows.length ? `<div class="cards-3">${rows.map(e => `<a class="card link-card" href="#/events/${e.id}"><span class="tag ${e.event_date >= t ? 'ok' : 'off'}">${e.event_date >= t ? (e.reg_deadline >= t ? '報名中' : '報名截止') : '已結束'}</span><h3>${esc(e.name)}</h3><p class="muted">${roc(e.event_date)}　${esc(e.location || '')}</p>${e.has_results ? '<p class="small">已公佈活動成績</p>' : ''}</a>`).join('')}</div>` : noData(), '會員聯誼與康樂活動');
}
async function eventItem(q, id) {
  const d = await api('GET', `/api/site/events/${id}`), ev = d.event;
  let reg;
  if (!d.open) reg = `<p class="muted">報名已於 ${roc(ev.reg_deadline)} 截止。</p>${d.my_reg ? '<p class="good">您已完成報名。</p>' : ''}`;
  else if (!ME) reg = `<p>報名限本會會員，請先登入。</p><a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">會員登入</a>`;
  else reg = `<form id="reg" class="stack">${d.my_reg ? '<p class="good">您已報名，可在下方修改資料。</p>' : ''}${ev.reg_fields.map((f, i) => `<label>${esc(f)}＊<input name="f${i}" required maxlength="200" value="${esc(d.my_reg ? d.my_reg.data[f] || '' : '')}"></label>`).join('')}
      <div class="form-foot"><button class="btn primary">${d.my_reg ? '更新報名資料' : '送出報名'}</button>${d.my_reg ? '<button type="button" class="btn danger ghost" data-act="cancel">取消報名</button>' : ''}</div></form>`;
  view.innerHTML = shell(ev.name, `<div class="detail-grid"><article class="card prose"><h3>活動內容說明</h3>${richText(ev.content)}${ev.results ? `<h3>活動成績</h3><div class="results">${richText(ev.results)}</div>` : ''}</article>
    <aside class="card"><dl class="kv"><dt>活動日期</dt><dd>${roc(ev.event_date)}</dd><dt>活動地點</dt><dd>${esc(ev.location || '')}</dd><dt>報名截止</dt><dd>${roc(ev.reg_deadline)}</dd><dt>已報名</dt><dd>${d.count} 人</dd></dl><h3>線上報名</h3>${reg}</aside></div>${back('#/events', '返回康樂活動')}`);
  const form = $('#reg');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', `/api/site/events/${id}/register`, { data: Object.fromEntries(ev.reg_fields.map((f, i) => [f, form.elements['f' + i].value])) }); toast('報名成功'); route(); } catch (err) { toast(err.message, 'err'); }
  });
  const cancel = $('[data-act=cancel]', form);
  if (cancel) cancel.addEventListener('click', async () => { if (await confirmBox('確定取消報名？', '取消報名')) { await api('DELETE', `/api/site/events/${id}/register`); toast('已取消報名'); route(); } });
}

// ───────────────────────── 便民服務 ─────────────────────────
async function forms() {
  const rows = await api('GET', '/api/site/forms');
  view.innerHTML = shell('表格下載', rows.length ? `<div class="table-wrap card flush"><table class="grid"><thead><tr><th>表格名稱</th><th>下載</th><th>填寫說明</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.description)}</td><td>${fileLink(r.file, '下載表格')}</td><td>${fileLink(r.help_file, '說明檔') || '—'}</td></tr>`).join('')}</tbody></table></div>` : noData(), '會務相關申請表格');
}
async function laws() {
  const rows = await api('GET', '/api/site/laws');
  view.innerHTML = shell('法令規章', rows.length ? `<div class="table-wrap card flush"><table class="grid"><thead><tr><th>法令規章</th><th>公佈日期</th><th>連結／檔案</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.description)}</td><td>${roc(r.publish_date)}</td><td>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">法規條文 ↗</a>` : ''} ${fileLink(r.file, '下載')}</td></tr>`).join('')}</tbody></table></div>` : noData(), '醫療相關法令與規章');
}
async function health() {
  const rows = await api('GET', '/api/site/health-centers');
  view.innerHTML = shell('衛生所', rows.length ? `<div class="table-wrap card flush"><table class="grid"><thead><tr><th>行政區</th><th>名稱</th><th>地址</th><th>電話</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.district)}</td><td>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)} ↗</a>` : esc(r.name)}</td><td>${esc(r.address || '—')}</td><td>${esc(r.tel || '—')}</td></tr>`).join('')}</tbody></table></div>` : noData(), '臺北市各行政區健康服務中心');
}
const linkGroups = rows => { const g = {}; rows.forEach(r => (g[r.category || '其他'] = g[r.category || '其他'] || []).push(r)); return Object.entries(g).map(([c, list]) => `<h2 class="group-title">${esc(c)}</h2><div class="cards-3">${list.map(l => `<a class="card link-card" href="${esc(l.url)}" target="_blank" rel="noopener"><h3>${esc(l.name)} ↗</h3>${l.description ? `<p class="muted">${esc(l.description)}</p>` : ''}<p class="small url">${esc(l.url.replace(/^https?:\/\//, ''))}</p></a>`).join('')}</div>`).join(''); };
async function links() {
  const rows = await api('GET', '/api/site/links');
  view.innerHTML = shell('相關網站', rows.length ? linkGroups(rows) : noData());
}

// ───────────────────────── 癌症諮詢 ─────────────────────────
async function cancer(q) {
  const tab = ['links', 'hospitals', 'forum'].includes(q.tab) ? q.tab : 'articles';
  const d = await api('GET', '/api/site/cancer');
  let body;
  if (tab === 'articles') body = d.articles.length ? `<div class="stack-list">${d.articles.map(a => `<a class="card link-card" href="#/cancer/${a.id}"><h3>${esc(a.title)}</h3><p class="muted">${esc(a.author || '')}　${roc(a.publish_date)}</p></a>`).join('')}</div>` : noData();
  else if (tab === 'links') body = d.links.length ? linkGroups(d.links) : noData();
  else if (tab === 'hospitals') body = d.hospitals.length ? `<div class="stack-list">${d.hospitals.map(h => `<div class="card"><h3>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.name)} ↗</a>` : esc(h.name)}</h3><p class="muted">${esc(h.address || '')}　${esc(h.tel || '')}</p>${h.description ? `<p>${esc(h.description)}</p>` : ''}</div>`).join('')}</div>` : noData();
  else body = await boardsHtml('cancer');
  view.innerHTML = shell('癌症諮詢', `<div class="tabs">${[['articles', '諮詢文章'], ['links', '相關網站'], ['hospitals', '相關院所'], ['forum', '討論區']].map(([k, l]) => `<a href="#/cancer?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>${body}`, '癌症篩檢、治療與照護資訊');
}
async function cancerArticle(q, id) {
  const r = await api('GET', `/api/site/cancer/articles/${id}`);
  view.innerHTML = article(r, `${esc(r.author || '')}　${roc(r.publish_date)}`, '#/cancer', '返回癌症諮詢');
}

// ───────────────────────── 討論區 ─────────────────────────
async function boardsHtml(type) {
  const rows = await api('GET', `/api/site/forum/${type}`);
  return rows.length ? `<div class="stack-list">${rows.map(b => `<a class="card link-card board" href="#/board/${b.id}"><div><h3>${esc(b.name)}</h3><p class="muted">${esc(b.description || '')}</p></div><div class="board-stat"><b>${b.topics}</b> 篇主題${b.last_post ? `<small>最後發表 ${roc(b.last_post, true)}</small>` : ''}</div></a>`).join('')}</div>` : noData('尚未開設討論區');
}
async function forum(q, type) {
  if (type === 'cancer') { location.hash = '#/cancer?tab=forum'; return; }
  view.innerHTML = memberShell('會員討論區', await boardsHtml('member'));
}
const postForm = (isTopic) => (ME ? `<form id="post" class="card stack form-card"><h3>${isTopic ? '發表新主題' : '回覆'}</h3>${isTopic ? '<label>標題<input name="title" required maxlength="100"></label>' : ''}<label>內文<textarea name="body" rows="5" required maxlength="5000"></textarea></label><div class="form-foot"><button class="btn primary">${isTopic ? '發表文章' : '送出回覆'}</button><span class="muted">將以「${esc(ME.name)}」的名義發表</span></div></form>` : `<div class="card gate small-gate"><p>發表文章需先登入會員。</p><a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">會員登入</a></div>`);
async function board(q, id) {
  const d = await api('GET', `/api/site/boards/${id}`), b = d.board;
  const backHref = b.board_type === '癌症討論區' ? '#/cancer?tab=forum' : '#/forum/member';
  view.innerHTML = shell(b.name, `<p class="muted">${esc(b.description || '')}</p>
    ${d.topics.length ? `<div class="table-wrap card flush"><table class="grid click"><thead><tr><th>主題</th><th>發表人</th><th>回覆</th><th>最後更新</th></tr></thead><tbody>${d.topics.map(t => `<tr data-href="#/topic/${t.id}"><td><a href="#/topic/${t.id}">${esc(t.title)}</a></td><td>${esc(t.author_name)}</td><td>${t.replies}</td><td>${roc(t.last_at, true)}</td></tr>`).join('')}</tbody></table></div>` : noData('尚無文章，歡迎發表第一篇')}
    ${postForm(true)}${back(backHref, '返回討論區列表')}`, b.board_type);
  view.onclick = e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.hash = tr.dataset.href; };
  const f = $('#post');
  if (f) f.addEventListener('submit', async e => { e.preventDefault(); try { const r = await api('POST', `/api/site/boards/${id}/topics`, { title: f.title.value, body: f.body.value }); toast('已發表'); location.hash = `#/topic/${r.id}`; } catch (err) { toast(err.message, 'err'); } });
}
async function topic(q, id) {
  const d = await api('GET', `/api/site/topics/${id}`), t = d.topic;
  const post = (p, first) => `<div class="card post${first ? ' first' : ''}"><div class="post-meta"><b>${esc(p.author_name)}</b><time>${roc(p.posted_at, true)}</time></div><div class="prose">${richText(p.body)}</div></div>`;
  view.innerHTML = shell(t.title, `<div class="stack-list">${post(t, true)}${d.replies.map(r => post(r)).join('')}</div>${postForm(false)}${back(`#/board/${d.board.id}`, `返回「${d.board.name}」`)}`, d.board.name);
  const f = $('#post');
  if (f) f.addEventListener('submit', async e => { e.preventDefault(); try { await api('POST', `/api/site/topics/${id}/replies`, { body: f.body.value }); toast('已回覆'); route(); } catch (err) { toast(err.message, 'err'); } });
}

// ───────────────────────── 會員登入／會員專區 ─────────────────────────
async function login(q) {
  if (ME) { location.hash = q.next || '#/member'; return; }
  view.innerHTML = shell('會員登入', `<form class="card login-card stack" id="lg"><label>會員證號<input name="member_no" autocomplete="username" required autofocus></label><label>網站密碼<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="form-err" id="lg-err"></p><button class="btn primary block">登入</button><p class="muted small">忘記密碼請洽本會會務人員協助重設。連續輸入錯誤 5 次將暫時鎖定 5 分鐘。</p></form>`);
  $('#lg').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('POST', '/api/site/login', { member_no: f.member_no.value.trim(), password: f.password.value });
      await loadMe(); renderChrome(); toast(`${ME.name} 醫師，歡迎回來`);
      const next = q.next && q.next.startsWith('#/') ? q.next : '#/member';
      if (location.hash === next) route(); else location.hash = next;
    } catch (err) { $('#lg-err').textContent = err.message; f.password.value = ''; f.password.focus(); }
  });
}
const memberShell = (title, body) => shell('會員專區', `<div class="member-layout"><nav class="member-menu card" aria-label="會員專區選單">${MEMBER_MENU.map(([t, h]) => `<a href="${h}" class="${location.hash.split('?')[0] === h ? 'on' : ''}">${t}</a>`).join('')}</nav><div class="member-main"><h2>${esc(title)}</h2>${body}</div></div>`, ME ? `${ME.name} 醫師（會員證號 ${ME.member_no}）` : '');

async function memberHome() {
  if (!ME) { view.innerHTML = needLogin(); return; }
  const d = await api('GET', '/api/site/my/home');
  const groups = {};
  d.shortcuts.forEach(s => (groups[s.category || '其他'] = groups[s.category || '其他'] || []).push(s));
  view.innerHTML = memberShell('會員首頁', `<div class="status-row"><div class="card status ${d.paid ? 'good-b' : 'warn-b'}"><small>${d.year} 年度常年會費</small><b>${d.paid ? '已繳納' : '尚未繳納'}</b><a href="#/member/payments">繳費紀錄 →</a></div>
      <div class="card status"><small>會籍變更申請</small><b>${d.pending ? `${d.pending} 件處理中` : '無待處理申請'}</b><a href="#/member/profile">會籍資料 →</a></div></div>
    <h3 class="sub">網站捷徑</h3><div class="shortcut-groups">${Object.entries(groups).map(([c, list]) => `<div class="card"><h4>${esc(c)}</h4>${list.map(s => { const ext = /^https?:\/\//i.test(s.url), url = ext || s.url.startsWith('#/') ? s.url : '#/'; return `<a href="${esc(url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(s.title)}${ext ? ' ↗' : ''}</a>`; }).join('')}</div>`).join('')}</div>
    <h3 class="sub">會員公告</h3><ul class="news-list card">${d.notices.map(newsLi).join('') || '<li class="muted">目前沒有會員公告</li>'}</ul>`);
}

async function memberPage(q, which) {
  if (!ME) { view.innerHTML = needLogin(); return; }
  if (which === 'profile') {
    const d = await api('GET', '/api/site/my/profile'), p = d.profile;
    const rows = [['會員證號', p.member_no], ['中文姓名', p.name], ['英文姓名', p.name_en], ['性別', p.gender], ['出生日期', roc(p.birthday)], ['醫師證號', p.doc_cert_no], ['入會日期', roc(p.join_date)], ['會員狀態', p.status], ['區別／組別', `${p.district || ''}　${p.group_no || ''}`], ['服務院所', p.hospital_name], ['服務科別', p.sub_dept], ['專科別', p.specialties], ['學歷', p.education]];
    view.innerHTML = memberShell('會籍資料與變更', `<div class="card"><dl class="kv wide">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl></div>
      <h3 class="sub">申請變更聯絡資料</h3><form id="cr" class="card form-grid">${Object.entries(d.fields).map(([k, l]) => `<label${/addr/.test(k) ? ' class="span-2"' : ''}>${esc(l)}<input name="${k}" value="${esc(p[k] || '')}" maxlength="200"></label>`).join('')}
        <label class="span-2">補充說明<input name="note" maxlength="300" placeholder="例如：診所搬遷、更換服務院所"></label><div class="span-2 form-foot"><button class="btn primary">送出變更申請</button><span class="muted">送出後由會務人員審核處理，處理狀態會顯示在下方。</span></div></form>
      <h3 class="sub">申請紀錄</h3>${d.requests.length ? `<div class="stack-list">${d.requests.map(r => `<div class="card"><div class="row-head"><b>${roc(r.submitted_at, true)} 送出</b><span class="tag ${r.status === '未處理' ? 'warn' : r.status === '已處理' ? 'ok' : 'off'}">${esc(r.status)}</span></div><ul class="plain">${r.data.map(x => `<li>${esc(x.label)} → <b>${esc(x.value)}</b></li>`).join('')}</ul>${r.reply ? `<p class="muted">處理說明：${esc(r.reply)}</p>` : ''}</div>`).join('')}</div>` : noData('尚無申請紀錄')}`);
    $('#cr').addEventListener('submit', async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target)), note = fd.note; delete fd.note;
      try { await api('POST', '/api/site/my/change-request', { changes: fd, note }); toast('已送出變更申請'); route(); } catch (err) { toast(err.message, 'err'); }
    });
  } else if (which === 'payments') {
    const rows = await api('GET', '/api/site/my/payments');
    view.innerHTML = memberShell('繳費紀錄', rows.length ? `<div class="table-wrap card flush"><table class="grid"><thead><tr><th>收費日期</th><th>項目</th><th>年度</th><th>金額</th><th>收據號碼</th></tr></thead><tbody>${rows.map(r => `<tr><td>${roc(r.paid_date)}</td><td>${esc(r.fee_type)}</td><td>${esc(r.year ?? '')}</td><td>${Number(r.amount).toLocaleString()}</td><td>${esc(r.receipt_no || '')}</td></tr>`).join('')}</tbody></table></div>` : noData('尚無繳費紀錄'));
  } else if (which === 'credits') {
    const rows = await api('GET', '/api/site/my/credits');
    const total = rows.reduce((s, r) => s + (Number(r.credit_sum) || 0), 0);
    view.innerHTML = memberShell('學分與到課紀錄', `<p class="summary">共到課 ${rows.length} 堂，已認定學分合計 <b>${total}</b> 學分。如需紙本證明書請洽本會學術組。</p>${rows.length ? `<div class="table-wrap card flush"><table class="grid"><thead><tr><th>課程日期</th><th>課程名稱</th><th>時數</th><th>報到時間</th><th>方式</th><th>已認定學分</th></tr></thead><tbody>${rows.map(r => `<tr><td>${roc(r.course_date)}</td><td><a href="#/courses/${r.id}">${esc(r.name)}</a></td><td>${esc(r.hours ?? '')}</td><td>${esc((r.checkin_at || '').slice(11, 16))}</td><td>${esc(r.method || '現場')}</td><td class="small">${esc(r.credits || '尚未認定')}</td></tr>`).join('')}</tbody></table></div>` : noData('尚無到課紀錄')}`);
  } else if (which === 'regs') {
    const rows = await api('GET', '/api/site/my/registrations');
    view.innerHTML = memberShell('活動報名紀錄', rows.length ? `<div class="stack-list">${rows.map(r => `<a class="card link-card" href="#/events/${r.id}"><div class="row-head"><h3>${esc(r.name)}</h3><span class="tag brand">${roc(r.event_date)}</span></div><p class="muted">${esc(r.location || '')}　${Object.entries(r.data).map(([k, v]) => `${esc(k)}：${esc(v)}`).join('　')}</p></a>`).join('')}</div>` : noData('尚未報名任何活動'));
  } else {
    view.innerHTML = memberShell('變更密碼', `<form id="pw" class="card stack narrow"><label>目前密碼<input type="password" name="old" autocomplete="current-password" required></label><label>新密碼（至少 8 碼）<input type="password" name="n1" autocomplete="new-password" required minlength="8"></label><label>再次輸入新密碼<input type="password" name="n2" autocomplete="new-password" required></label><p class="form-err" id="pw-err"></p><div class="form-foot"><button class="btn primary">變更密碼</button></div></form>`);
    $('#pw').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      if (f.n1.value !== f.n2.value) { $('#pw-err').textContent = '兩次輸入的新密碼不一致'; return; }
      try { await api('POST', '/api/site/my/password', { old: f.old.value, new: f.n1.value }); f.reset(); $('#pw-err').textContent = ''; toast('密碼已變更'); } catch (err) { $('#pw-err').textContent = err.message; }
    });
  }
}

async function loadMe() { const d = await api('GET', '/api/site/me'); ME = d.member; SET = d.settings; }
(async () => {
  try { await loadMe(); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  renderChrome();
  route();
})();
