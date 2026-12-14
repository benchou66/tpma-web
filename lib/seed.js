'use strict';
// 首次啟動（資料庫為空）時建立代碼表與示範資料。所有人名、證號、院所皆為虛構。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { run, get, tx, nowStr, fmtDate, hashPassword, setSetting, DATA_DIR, UPLOAD_DIR } = require('./db');

function ins(table, obj) {
  const now = nowStr();
  const o = { ...obj, created_at: now, updated_at: now };
  const ks = Object.keys(o);
  return run(`INSERT INTO ${table} (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`, ...ks.map(k => o[k])).id;
}

let sv = 20261214;
const rnd = () => { sv = (sv + 0x6D2B79F5) | 0; let t = Math.imul(sv ^ (sv >>> 15), 1 | sv); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return fmtDate(d); };
const newPassword = () => 'Tpma-' + crypto.randomBytes(6).toString('base64url');
// 部署到雲端主機時讀不到 data/初始帳號.txt，可改用環境變數指定初始密碼（至少 8 碼，否則仍隨機產生）
const envPassword = key => { const v = process.env[key]; return v && v.length >= 8 ? v : null; };

function codes(kind, items) {
  const map = {};
  items.forEach((it, i) => {
    const [code, name] = Array.isArray(it) ? it : [String(i + 1), it];
    map[name] = ins('codes', { kind, code, name, sort: (i + 1) * 10, enabled: 1 });
  });
  return map;
}

function sampleFile(name, text) {
  const stored = crypto.randomBytes(8).toString('hex') + '-' + name;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), '﻿' + text, 'utf8');
  return '/uploads/' + stored;
}

function seed() {
  const Y = new Date().getFullYear() - 1911; // 民國年

  // ── 代碼表 ──
  const edu = codes('education', ['臺灣大學醫學院', '陽明交通大學醫學院', '臺北醫學大學', '國防醫學院', '中國醫藥大學', '高雄醫學大學', '中山醫學大學', '長庚大學', '成功大學醫學院', '輔仁大學醫學院', '慈濟大學', '馬偕醫學院', '國外醫學院']);
  const bp = codes('birthplace', ['臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市', '基隆市', '新竹市', '新竹縣', '苗栗縣', '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣', '其他']);
  const md = codes('main_dept', ['內科', '外科', '兒科', '婦產科', '家庭醫學科', '骨科', '眼科', '耳鼻喉科', '皮膚科', '精神科', '復健科', '神經科', '泌尿科', '放射線科', '麻醉科', '急診醫學科', '病理科', '其他']);
  const sd = codes('sub_dept', ['一般內科', '心臟內科', '胸腔內科', '腸胃內科', '腎臟內科', '新陳代謝科', '感染科', '一般外科', '心臟血管外科', '整形外科', '小兒科', '婦產科', '家庭醫學科', '骨科', '眼科', '耳鼻喉科', '皮膚科', '精神科', '復健科', '神經內科', '泌尿科', '核子醫學科']);
  // 專科醫師分科及甄審辦法第 8 條（民國 115 年 4 月 28 日修正）
  const sp = codes('specialty', ['家庭醫學科', '內科', '外科', '兒科', '婦產科', '骨科', '神經外科', '泌尿科', '耳鼻喉頭頸外科', '眼科', '皮膚科', '神經科', '精神科', '復健科', '麻醉科', '放射診斷科', '放射腫瘤科', '解剖病理科', '臨床病理科', '核子醫學科', '急診醫學科', '職業醫學科', '整形外科', '重症醫學科', '感染科']);
  const ec = codes('exam_cert', ['台檢醫', '專高醫', '其他']);
  const dc = codes('doc_cert', ['醫字', '其他']);
  const org = codes('org', ['理事會', '監事會', '會員代表大會', '學術委員會', '醫療保險委員會', '會刊編輯委員會', '康樂福利委員會']);
  const pos = codes('position', ['理事長', '副理事長', '常務理事', '理事', '常務監事', '監事', '主任委員', '委員', '會員代表', '總幹事']);
  const DIST = [['100', '中正區'], ['103', '大同區'], ['104', '中山區'], ['105', '松山區'], ['106', '大安區'], ['108', '萬華區'], ['110', '信義區'], ['111', '士林區'], ['112', '北投區'], ['114', '內湖區'], ['115', '南港區'], ['116', '文山區']];
  const dist = codes('district', DIST);
  codes('zip', DIST.map(([c, n]) => [c, '臺北市' + n]));
  const ct = codes('change_type', [['0', '不詳'], ['1', '會員新入會'], ['2', '會員退會'], ['3', '會員再入會'], ['4', '會員去逝'], ['5', '會員現況變更'], ['6', '會員出國'], ['7', '會員返國'], ['8', '服務院所異動']]);
  const soc = codes('society', ['台灣內科醫學會', '台灣外科醫學會', '台灣兒科醫學會', '台灣婦產科醫學會', '台灣家庭醫學醫學會', '中華民國放射線醫學會', '台灣麻醉醫學會', '台灣急診醫學會', '台灣復健醫學會']);
  const cd = codes('credit_dept', ['專業課程', '醫學倫理', '醫療相關法規', '醫療品質', '感染管制', '性別議題', '內科', '外科', '兒科', '婦產科', '家庭醫學科']);
  const msc = codes('ms_category', ['原著', '綜論', '病例報告', '醫學新知', '會員園地']);
  const arc = codes('article_category', ['臨床醫學', '基礎醫學', '公共衛生', '醫療政策', '醫學人文']);
  const jorg = codes('j_org', ['醫學中心', '區域醫院', '地區醫院', '基層診所', '學術機構']);
  const lc = codes('link_category', ['政府機關', '醫療團體', '法規查詢']);
  const sc = codes('shortcut_category', ['常用服務', '繼續教育', '健保與法規']);
  const clc = codes('cancer_link_category', ['政府資源', '民間團體']);

  // ── 設定 ──
  const settings = {
    fee_annual: 3000, fee_join: 2000, fee_card: 200, review_fee: 1000,
    cert_signer: '', cert_text: '茲證明 {name} 醫師（醫師證號：{doc_cert_no}）為本會會員，會員證號 {member_no}，特此證明。',
    site_name: '台北市醫師公會', site_notice: '系統示範環境：目前所有會員、課程、公告皆為測試資料。',
    banner_image: '', banner_title: '守護市民健康，與醫師同行', banner_sub: '會務服務・繼續教育・醫療新知，一站完成',
    contact_addr: '', contact_tel: '', contact_fax: '', contact_email: '',
  };
  for (const [k, v] of Object.entries(settings)) setSetting(k, v);

  // ── 後台帳號（隨機初始密碼，寫入 data/初始帳號.txt）──
  const staff = [
    ['admin', '系統管理員', ',admin,'],
    ['member01', '會務承辦', ',member,'],
    ['course01', '學術承辦', ',course,'],
    ['web01', '網站編輯', ',web,journal,'],
  ].map(([username, name, perms]) => {
    const fromEnv = username === 'admin' ? envPassword('TPMA_ADMIN_PASSWORD') : null;
    const pw = fromEnv || newPassword();
    ins('users', { username, name, perms, enabled: 1, password: hashPassword(pw) });
    return { username, name, shown: fromEnv ? '（由環境變數 TPMA_ADMIN_PASSWORD 指定）' : pw };
  });
  const memberEnvPw = envPassword('TPMA_MEMBER_PASSWORD');
  const memberPw = memberEnvPw || newPassword();
  const memberHash = hashPassword(memberPw);

  // ── 醫療院所（虛構）──
  const HOSP = [['仁安診所', '中正區'], ['康健聯合診所', '大安區'], ['北城綜合醫院', '中山區'], ['安和內科診所', '信義區'], ['博愛小兒科診所', '士林區'], ['景美家庭醫學診所', '文山區'], ['松山婦產科診所', '松山區'], ['明德耳鼻喉科診所', '北投區'], ['內湖骨科診所', '內湖區'], ['萬華眼科診所', '萬華區'], ['南港復健科診所', '南港區'], ['大同皮膚科診所', '大同區']];
  const hospitals = HOSP.map(([name, d], i) => ({
    id: ins('hospitals', { code: String(1001 + i), name, district: dist[d], address: `臺北市${d}示範路 ${(i + 1) * 12} 號`, tel: `02-0000-${pad(1100 + i, 4)}`, status: '營業中' }),
    name, d,
  }));

  // ── 會員（虛構）──
  const SUR = '王李張劉陳楊黃趙吳周徐孫馬朱胡林郭何高羅鄭梁謝宋唐許鄧馮韓曹曾彭蕭蔡潘田董袁于余'.split('');
  const GM = ['志明', '建宏', '俊傑', '家豪', '冠宇', '承恩', '柏翰', '宗翰', '明哲', '信宏', '文彬', '國華', '正雄', '世昌', '育誠', '啟文', '昭仁', '維倫', '書豪', '彥廷'];
  const GF = ['淑芬', '美玲', '雅婷', '怡君', '佩珊', '詩涵', '欣怡', '惠雯', '婉婷', '靜宜', '麗華', '秀英', '雅雯', '心怡', '玉珍', '慧君', '曉薇', '芳瑜', '郁婷', '宜蓁'];
  const vals = o => Object.values(o);
  const members = [];
  for (let i = 0; i < 40; i++) {
    const gender = i % 3 === 0 ? '女' : '男';
    const name = SUR[i] + (gender === '男' ? GM : GF)[i % 20];
    const by = rint(1955, 1992);
    const h = pick(hospitals);
    const status = i === 37 ? '退會' : i === 38 ? '出國' : '正常';
    const join = `${by + rint(28, 33)}-${pad(rint(1, 12))}-${pad(rint(1, 28))}`;
    const spec = [pick(vals(sp))]; if (rnd() < 0.3) { const x = pick(vals(sp)); if (!spec.includes(x)) spec.push(x); }
    const member_no = String(20001 + i);
    const id = ins('members', {
      member_no, name, gender, birthday: `${by}-${pad(rint(1, 12))}-${pad(rint(1, 28))}`, birthplace: pick(vals(bp)),
      id_type: '身分證', id_no: (gender === '男' ? 'A1' : 'A2') + pad(i + 1, 8), email: `member${member_no}@example.com`,
      contact_zip: DIST.find(x => x[1] === h.d)[0], contact_addr: `臺北市${h.d}示範路 ${i + 1} 號`, contact_tel: `02-0000-${pad(2000 + i, 4)}`, mobile: `0900-000-${pad(i + 1, 3)}`,
      exam_cert: ec['台檢醫'], exam_cert_no: String(10001 + i * 3), exam_cert_date: `${by + 26}-07-01`,
      doc_cert: dc['醫字'], doc_cert_no: pad(30001 + i * 7, 6), doc_cert_date: `${by + 26}-09-01`,
      education: pick(vals(edu)), grad_date: `${by + 25}-06-15`, practice_date: `${by + 27}-01-10`,
      specialties: ',' + spec.join(',') + ',', hospital_id: h.id, sub_dept: pick(vals(sd)), main_dept: pick(vals(md)),
      practice_type: pick(['服務', '服務', '開業', '負責醫師']), join_date: join, status, district: dist[h.d], group_no: pad(rint(1, 14)),
      mail_general: '通訊地址', mail_arrears: '通訊地址', mail_official: '通訊地址',
      flag_no_hosp_pay: 0, flag_no_yijie: 0, flag_no_list_yijie: 0, flag_no_journal: 0, flag_no_mail: 0, flag_no_list_contact: 0, flag_no_list_roster: 0,
      web_password: memberHash,
    });
    run('INSERT INTO member_changes (member_id, change_date, change_type, note, staff, created_at) VALUES (?,?,?,?,?,?)', id, join, ct['會員新入會'], null, '系統', nowStr());
    if (status === '退會') run('INSERT INTO member_changes (member_id, change_date, change_type, note, staff, created_at) VALUES (?,?,?,?,?,?)', id, dayOffset(-90), ct['會員退會'], '遷出臺北市', '系統', nowStr());
    if (status === '出國') run('INSERT INTO member_changes (member_id, change_date, change_type, note, staff, created_at) VALUES (?,?,?,?,?,?)', id, dayOffset(-200), ct['會員出國'], '出國進修', '系統', nowStr());
    members.push({ id, name, status, member_no });
  }

  // ── 組織幹部、收費 ──
  [[0, '理事會', '理事長'], [1, '理事會', '常務理事'], [2, '理事會', '常務理事'], [3, '理事會', '理事'], [4, '理事會', '理事'], [5, '理事會', '理事'], [6, '監事會', '常務監事'], [7, '監事會', '監事'], [8, '監事會', '監事']]
    .forEach(([mi, o, p], i) => ins('officers', { member_id: members[mi].id, org: org[o], position: pos[p], term: '示範屆', sort: (i + 1) * 10, show_web: 1 }));
  let rc = 1;
  for (const [i, m] of members.entries()) {
    if (m.status !== '正常') continue;
    ins('payments', { member_id: m.id, fee_type: '常年會費', year: Y - 1, amount: 3000, paid_date: `${Y - 1 + 1911}-${pad(rint(1, 6))}-${pad(rint(1, 28))}`, receipt_no: `R${Y - 1}${pad(rc++, 4)}`, staff: '會務承辦' });
    if (i % 4 !== 0) ins('payments', { member_id: m.id, fee_type: '常年會費', year: Y, amount: 3000, paid_date: `${Y + 1911}-${pad(rint(1, 6))}-${pad(rint(1, 28))}`, receipt_no: `R${Y}${pad(rc++, 4)}`, staff: '會務承辦' });
  }

  // ── 非會員、課程、學分認定、簽到 ──
  const guests = [['方立群', '038811', '臺北市立示範醫院'], ['紀雅筑', '038954', '新北示範診所'], ['石宏達', '039120', '桃園示範醫院'], ['湯佩君', '039377', '基隆示範診所'], ['康哲維', '039502', '新北示範醫院']]
    .map(([name, cert, hospital], i) => ({ id: ins('guests', { name, birthday: `19${70 + i * 3}-0${i + 1}-15`, doc_cert_no: cert, id_no: 'B1' + pad(i + 1, 8), hospital, tel: `02-0000-${pad(3000 + i, 4)}` }), name }));
  const COURSES = [[-70, '高血壓治療新知'], [-49, '糖尿病照護實務'], [-35, '抗生素合理使用'], [-21, '兒童氣喘診療指引'], [-7, '醫療法規與病人安全'], [7, '感染管制實務'], [14, '長期照護與在宅醫療'], [28, '醫學倫理案例研討'], [42, '骨質疏鬆症之診斷與治療'], [0, '遠距醫療實務與法規']];
  const MODES = { '遠距醫療實務與法規': '線上直播', '感染管制實務': '線上直播', '長期照護與在宅醫療': '實體＋線上' }; // 示範用的線上課程，其餘為實體
  const socNames = Object.keys(soc);
  COURSES.forEach(([off, name], i) => {
    const date = dayOffset(off);
    const cid = ins('courses', {
      code: `C${Y}${pad(i + 1, 3)}`, name, course_date: date, start_time: '13:00', hours: 2,
      lecturer: SUR[(i * 5 + 3) % SUR.length] + GM[(i * 3 + 1) % 20] + ' 醫師', lecturer_title: pick(HOSP)[0] + ' 主治醫師',
      location: MODES[name] === '線上直播' ? '線上教室' : '本會會議室', mode: MODES[name] || '實體', published: 1,
      summary: `本課程說明「${name}」之最新臨床指引與實務經驗，歡迎會員踴躍參加。${MODES[name] ? '\n\n本課程提供線上直播，會員登入後可由本頁進入線上教室上課。' : ''}`,
    });
    const accs = [0, 1].map(k => ins('accreditations', {
      cert_no: `${['內', '家', '倫'][(i + k) % 3]}字第${Y}${pad(i * 2 + k + 1, 4)}號`, society: soc[socNames[(i + k * 4) % socNames.length]],
      credit_dept: k === 0 ? cd['專業課程'] : pick(vals(cd)), credits: k === 0 ? 2 : 1, course_id: cid,
    }));
    if (off < 0) {
      const people = [...members.filter(m => m.status === '正常' && rnd() < 0.45).map(m => ['m', m.id]), ...guests.filter(() => rnd() < 0.4).map(g => ['g', g.id])];
      for (const [kind, pid] of people) {
        const aid = run('INSERT INTO attendance (course_id, kind, person_id, checkin_at) VALUES (?,?,?,?)', cid, kind, pid, `${date} 12:${pad(rint(30, 59))}:${pad(rint(0, 59))}`).id;
        run('INSERT INTO credit_grants (accreditation_id, attendance_id) VALUES (?,?)', accs[0], aid);
        if (rnd() < 0.5) run('INSERT INTO credit_grants (accreditation_id, attendance_id) VALUES (?,?)', accs[1], aid);
      }
    }
  });

  // ── 會刊 ──
  const revs = [['莊文山', '教授', '學術機構', '心臟內科'], ['邱慧如', '主任', '醫學中心', '兒科感染'], ['賴正義', '主治醫師', '區域醫院', '公共衛生'], ['游淑貞', '副教授', '學術機構', '醫學倫理']]
    .map(([name, title, o, expertise]) => ins('reviewers', { name, title, org: jorg[o], expertise, active: 1 }));
  [['示範醫學圖書館', '交換'], ['示範衛生單位', '贈閱'], ['示範診所', '訂閱']].forEach(([name, kind]) => ins('subscribers', { name, kind, copies: 1, start_date: `${Y + 1911}-01-01`, end_date: `${Y + 1911}-12-31`, active: 1 }));
  const iss = [1, 2, 3].map(n => ins('issues', { volume: Y - 44, issue_no: n, publish_date: `${Y + 1911}-${pad(n * 3)}-01`, title: ['基層醫療的下一步', '高齡社會的整合照護', '數位醫療與病人安全'][n - 1], editor: '會刊編輯委員會' }));
  [['基層診所慢性病整合照護經驗', '原著', '已刊登', 0], ['流感疫苗接種率之區域差異', '原著', '已刊登', 1], ['罕見皮膚病例報告一則', '病例報告', '接受', 2], ['遠距醫療法規發展綜論', '綜論', '複審中', null], ['行醫三十年隨筆', '會員園地', '初審中', null], ['兒童過敏性鼻炎治療新知', '醫學新知', '退稿', null]]
    .forEach(([title, c, status, ii], i) => ins('manuscripts', {
      ms_no: `M${Y}${pad(i + 1, 3)}`, title, author: members[10 + i].name, ms_category: msc[c], article_category: pick(vals(arc)), received_date: dayOffset(-150 + i * 20), status,
      reviewer1: revs[i % 4], reviewer2: ['複審中', '接受', '已刊登'].includes(status) ? revs[(i + 1) % 4] : null, review_fee: ['複審中', '接受', '已刊登'].includes(status) ? 1000 : null, issue_id: ii == null ? null : iss[ii],
    }));

  // ── 公會網站內容 ──
  [['最新公告', '民眾', -2, `${Y + 1} 年度常年會費繳納通知`, `${Y + 1} 年度常年會費即日起開始收繳，請各位會員於期限內完成繳納。\n\n繳費方式：\n一、親至本會繳納\n二、郵政劃撥\n三、由服務院所代繳\n\n如有疑問請洽本會會務組。`],
    ['最新公告', '會員', -5, '會員代表大會開會通知', '本會訂於下月召開會員代表大會，敬請各位代表準時出席。\n議程與提案資料請於會員專區下載。'],
    ['最新消息', '民眾', -8, '流感疫苗接種計畫開始，請民眾踴躍接種', '本年度公費流感疫苗已開始接種，符合資格的民眾請攜帶健保卡至合約院所接種。'],
    ['熱門消息', '民眾', -12, '學術演講課程表已公布', '下一季學術演講課程已公布於「學術活動」專區，會員可線上查詢學分認定資訊。'],
    ['最新消息', '民眾', -20, '本會網站改版上線', '為提供更便利的服務，本會網站全新改版。會員專區新增線上會籍變更申請、學分查詢與活動報名功能。'],
    ['同工專欄', '會員', -25, '會務人員服務時間調整', '自下月起，會務服務時間調整為週一至週五 9:00–17:30。'],
    ['熱門消息', '民眾', -33, '醫師節慶祝活動報名開始', '醫師節慶祝活動即日起開放報名，詳情請見「康樂活動」專區。']]
    .forEach(([category, access, off, title, body]) => ins('news', { title, category, access, publish_date: dayOffset(off), published: 1, body }));

  [['高血壓的居家量測與用藥原則', '心臟內科', '民眾', '高血壓是常見的慢性病。居家量測建議採「722 原則」：連續七天、早晚各一次、每次量兩遍取平均。\n\n## 用藥原則\n規律服藥、不可自行停藥；若出現頭暈、水腫等不適，請回診與醫師討論。'],
    ['基層院所抗生素使用實務', '感染科', '會員', '本文整理門診常見感染症之抗生素選用原則，並說明抗藥性監測的最新趨勢，供會員臨床參考。\n\n## 上呼吸道感染\n多數為病毒感染，不需使用抗生素。'],
    ['兒童發燒的處置建議', '小兒科', '民眾', '發燒本身不是疾病，而是身體對抗感染的反應。家長應觀察孩子的活動力與精神狀況。\n\n## 何時需要就醫\n三個月以下嬰兒發燒、持續高燒超過三天、或出現活動力明顯下降時，請儘速就醫。']]
    .forEach(([title, dept, access, body], i) => ins('lectures', { title, author: members[20 + i].name + ' 醫師', source: '本會學術委員會', sub_dept: sd[dept], access, publish_date: dayOffset(-10 - i * 9), published: 1, body }));

  [['入會申請書', '入會申請書（範例）.txt'], ['會籍異動申請表', '會籍異動申請表（範例）.txt'], ['會員證書補（換）發申請表', '會員證書補換發申請表（範例）.txt']]
    .forEach(([description, fn], i) => ins('forms', { description, sort: (i + 1) * 10, file: sampleFile(fn, `${description}\r\n\r\n（此為系統示範檔案，請至後台「表格下載」上傳正式表格。）\r\n`) }));

  const ev1 = ins('events', { name: '會員健行活動', location: '陽明山國家公園', event_date: dayOffset(35), reg_deadline: dayOffset(21), published: 1, reg_fields: '聯絡電話,眷屬人數,餐飲葷素', content: '一、活動時間：當日上午 8:30 集合\n二、集合地點：陽明山公車總站\n三、參加辦法：限本會會員及眷屬，請於截止日前完成線上報名\n四、活動內容：健行約 6 公里，午餐由本會提供' });
  ins('events', { name: '會員桌球聯誼賽', location: '本會活動中心', event_date: dayOffset(-40), reg_deadline: dayOffset(-55), published: 1, reg_fields: '聯絡電話,參賽組別', content: '比賽採分組循環賽制，分為男子組、女子組與長青組。', results: '男子組　冠軍：' + members[1].name + '　亞軍：' + members[4].name + '\n女子組　冠軍：' + members[3].name + '\n長青組　冠軍：' + members[7].name });
  members.slice(11, 16).forEach((m, i) => run('INSERT INTO event_regs (event_id, member_id, data, created_at) VALUES (?,?,?,?)', ev1, m.id, JSON.stringify({ 聯絡電話: `0900-000-${pad(12 + i, 3)}`, 眷屬人數: String(i % 3), 餐飲葷素: i % 2 ? '素' : '葷' }), nowStr()));

  [['示範醫學會', '心臟衰竭治療研討會', 20, 1], ['示範醫院教學部', '基層醫師超音波工作坊', 33, 1], ['示範基金會', '失智症照護講座', 45, 0]]
    .forEach(([org_name, activity_name, off, approved], i) => ins('ext_activities', { org_name, contact: SUR[30 + i] + '小姐', contact_tel: `02-0000-${pad(4000 + i, 4)}`, activity_name, activity_date: dayOffset(off), location: '示範會議中心', credits: '申請中', approved, content: `${activity_name}，歡迎醫師踴躍參加。` }));

  [['醫師法', 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=L0020001'], ['醫療法', 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=L0020021'], ['專科醫師分科及甄審辦法（民國 115 年 4 月 28 日修正）', 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=L0020028']]
    .forEach(([description, url], i) => ins('laws', { description, access: '民眾', publish_date: dayOffset(-30 * (i + 1)), url }));

  DIST.forEach(([, d], i) => ins('health_centers', { district: d, name: `${d}健康服務中心`, sort: (i + 1) * 10 }));

  [['衛生福利部', '政府機關', 'https://www.mohw.gov.tw'], ['衛生福利部中央健康保險署', '政府機關', 'https://www.nhi.gov.tw'], ['衛生福利部疾病管制署', '政府機關', 'https://www.cdc.gov.tw'], ['臺北市政府衛生局', '政府機關', 'https://health.gov.taipei'], ['中華民國醫師公會全國聯合會', '醫療團體', 'https://www.tma.tw'], ['全國法規資料庫', '法規查詢', 'https://law.moj.gov.tw']]
    .forEach(([name, c, url]) => ins('links', { name, category: lc[c], url }));

  [['會籍資料與變更申請', '常用服務', '#/member/profile'], ['繳費紀錄查詢', '常用服務', '#/member/payments'], ['表格下載', '常用服務', '#/forms'], ['學術課程表', '繼續教育', '#/courses'], ['我的學分與到課紀錄', '繼續教育', '#/member/credits'], ['健保署', '健保與法規', 'https://www.nhi.gov.tw'], ['法令規章', '健保與法規', '#/laws']]
    .forEach(([title, c, url], i) => ins('shortcuts', { title, category: sc[c], url, sort: (i + 1) * 10 }));

  ins('change_requests', { member_id: members[5].id, submitted_at: nowStr(), data: JSON.stringify({ mobile: '0900-111-222', contact_addr: '臺北市大安區示範二路 88 號 5 樓' }), note: '搬家，請更新通訊地址與手機。', status: '未處理' });
  ins('change_requests', { member_id: members[9].id, submitted_at: dayOffset(-12) + ' 10:20:00', data: JSON.stringify({ email: 'new-mail@example.com' }), note: '', status: '已處理', handled_at: dayOffset(-11) + ' 09:05:00', handled_by: '會務承辦', reply: '已更新。' });

  const b1 = ins('forum_boards', { name: '執業經驗交流', board_type: '會員討論區', sort: 10, description: '臨床與執業經驗分享、個案討論。' });
  ins('forum_boards', { name: '健保申報討論', board_type: '會員討論區', sort: 20, description: '健保給付規定、申報實務與核刪經驗交流。' });
  ins('forum_boards', { name: '會務建言', board_type: '會員討論區', sort: 30, description: '對公會會務的意見與建議。' });
  const b4 = ins('forum_boards', { name: '癌症防治問答', board_type: '癌症討論區', sort: 10, description: '癌症篩檢、治療與照護相關問題討論。' });
  const t1 = ins('forum_posts', { board_id: b1, title: '診所導入電子病歷的經驗分享', body: '最近診所剛完成電子病歷系統導入，想跟各位分享過程中遇到的問題，也想請教大家的做法。', author_name: members[2].name, posted_at: dayOffset(-6) + ' 21:10:00' });
  ins('forum_posts', { board_id: b1, parent_id: t1, title: null, body: '我們去年導入，建議先從掛號與批價模組開始，醫令模組等人員熟悉後再上線。', author_name: members[8].name, posted_at: dayOffset(-5) + ' 08:42:00' });
  const t2 = ins('forum_posts', { board_id: b4, title: '大腸癌篩檢的建議年齡', body: '請問目前公費糞便潛血檢查的補助對象與間隔為何？', author_name: members[12].name, posted_at: dayOffset(-9) + ' 14:00:00' });
  ins('forum_posts', { board_id: b4, parent_id: t2, title: null, body: '補助資格與間隔請以國民健康署最新公告為準，可至「相關網站」連結查詢。', author_name: members[0].name, posted_at: dayOffset(-8) + ' 09:30:00' });

  [['認識癌症篩檢', '定期篩檢可以早期發現、早期治療。請依年齡與風險因子，與您的醫師討論合適的篩檢項目與頻率。\n\n## 常見篩檢項目\n子宮頸抹片、乳房攝影、糞便潛血檢查、口腔黏膜檢查等。'],
    ['癌症治療期間的營養照護', '治療期間維持足夠的熱量與蛋白質攝取，有助於體力恢復。若有食慾不振、口腔潰瘍等情形，請與醫療團隊討論。'],
    ['陪伴癌症病人的家屬須知', '照顧者同樣需要被照顧。適度休息、尋求支持團體的協助，才能走得長遠。']]
    .forEach(([title, body], i) => ins('cancer_articles', { title, author: '本會醫療保險委員會', publish_date: dayOffset(-15 - i * 20), published: 1, body }));
  [['衛生福利部國民健康署', '政府資源', 'https://www.hpa.gov.tw'], ['台灣癌症基金會', '民間團體', 'https://www.canceraway.org.tw'], ['癌症希望基金會', '民間團體', 'https://www.ecancer.org.tw']]
    .forEach(([name, c, url]) => ins('cancer_links', { name, category: clc[c], url }));
  [['北城綜合醫院 癌症中心'], ['示範醫學中心 腫瘤醫學部']].forEach(([name], i) => ins('cancer_hospitals', { name, tel: `02-0000-${pad(5000 + i, 4)}`, address: '臺北市示範路 1 號', description: '提供癌症篩檢、診斷、治療與安寧照護諮詢。' }));

  ins('pages', { slug: 'about', title: '公會簡介', body: '（示範內容，請至後台「公會網站管理 → 靜態頁面」修改）\n\n## 宗旨\n本會以聯合全市醫師、增進醫學知識、砥礪醫德、共謀醫療事業發展及協助政府推行醫療衛生政策為宗旨。\n\n## 主要會務\n會員入會與會籍管理、醫師繼續教育學術課程、會刊發行、會員福利與康樂活動、醫療法規與健保事務協調。\n\n## 組織\n會員代表大會為最高權力機構，理事會、監事會分別負責會務執行與監察，下設各委員會推動專責事務。' });
  ins('pages', { slug: 'contact', title: '聯絡我們', body: '（示範內容，請至後台「公會網站管理 → 靜態頁面」修改）\n\n## 服務時間\n週一至週五 9:00–17:30\n\n## 聯絡方式\n會址、電話與電子郵件請於後台「首頁與網站設定」填寫後，將顯示於網站頁尾。' });

  // ── 初始帳號檔 ──
  const lines = [
    '台北市醫師公會網站系統 — 初始帳號（首次啟動時自動產生）', `產生時間：${nowStr()}`, '',
    '【後台管理】 http://localhost:3100/admin',
    ...staff.map(s => `  ${s.username.padEnd(10)} / ${s.shown}    ${s.name}`), '',
    '【前台會員專區】 http://localhost:3100/#/login',
    `  會員證號 20001 ～ 20040（示範會員），初始密碼皆為： ${memberEnvPw ? '（由環境變數 TPMA_MEMBER_PASSWORD 指定）' : memberPw}`, '',
    '※ 以上帳號與所有會員、課程、公告皆為示範資料。',
    '※ 正式使用前請登入後台變更密碼，並刪除本檔案。',
  ];
  fs.writeFileSync(path.join(DATA_DIR, '初始帳號.txt'), '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
}

function seedIfEmpty() {
  if (get('SELECT COUNT(*) AS n FROM users').n > 0) return false;
  tx(seed);
  return true;
}

module.exports = { seedIfEmpty };
