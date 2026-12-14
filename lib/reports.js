'use strict';
// 報表定義：每張報表回傳 { columns: [[key, label]...], rows, summary?, certificate? }
const { all, get, today } = require('./db');
const { HttpError } = require('./crud');

const rocNow = () => new Date().getFullYear() - 1911;
const range = p => [p.from || '0000-01-01', p.to || '9999-12-31'];
const roc = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${m[1] - 1911}/${m[2]}/${m[3]}` : ''; };
const CODE = col => `(SELECT name FROM codes WHERE id = ${col})`;

function attendee(v) {
  const m = /^([mg]):(\d+)$/.exec(v || '');
  if (!m) throw new HttpError(400, '請選擇學員');
  const row = get(`SELECT name, doc_cert_no FROM ${m[1] === 'm' ? 'members' : 'guests'} WHERE id = ?`, m[2]);
  if (!row) throw new HttpError(404, '學員不存在');
  return { kind: m[1], id: Number(m[2]), name: row.name, doc_cert_no: row.doc_cert_no || '' };
}

const P = {
  from: { name: 'from', label: '起始日期', type: 'date' },
  to: { name: 'to', label: '結束日期', type: 'date' },
  attendee: { name: 'attendee', label: '學員（會員或非會員）', type: 'attendee', required: true },
};

const reports = {
  // ───────────── 會員資訊管理 ─────────────
  member_roster: {
    module: 'member', label: '會員名冊',
    params: [{ name: 'sort', label: '排序', type: 'select', options: ['筆劃', '區組別', '會員證號'] }, { name: 'status', label: '會員狀態', type: 'select', options: ['正常', '全部'] }],
    run(p) {
      const rows = all(`SELECT t.member_no, t.name, t.gender, ${CODE('t.district')} AS district, t.group_no,
        (SELECT name FROM hospitals WHERE id = t.hospital_id) AS hospital, t.contact_tel, t.status
        FROM members t WHERE t.flag_no_list_roster = 0 ${p.status === '全部' ? '' : "AND t.status = '正常'"}
        ORDER BY ${p.sort === '區組別' ? 'district, t.group_no, CAST(t.member_no AS INTEGER)' : 'CAST(t.member_no AS INTEGER)'}`);
      if (!p.sort || p.sort === '筆劃') rows.sort((a, b) => a.name.localeCompare(b.name, 'zh-TW-u-co-stroke'));
      return { columns: [['member_no', '會員證號'], ['name', '中文姓名'], ['gender', '性別'], ['district', '區別'], ['group_no', '組別'], ['hospital', '服務院所'], ['contact_tel', '通訊電話'], ['status', '狀態']], rows, summary: `共 ${rows.length} 人（已排除「不列名會員名冊」者）` };
    },
  },
  birthday: {
    module: 'member', label: '會員生日名冊',
    params: [{ name: 'month', label: '月份', type: 'month' }],
    run(p) {
      const month = String(parseInt(p.month) || new Date().getMonth() + 1).padStart(2, '0');
      const rows = all(`SELECT t.member_no, t.name, t.gender, t.birthday,
        (CAST(strftime('%Y','now','localtime') AS INTEGER) - CAST(strftime('%Y', t.birthday) AS INTEGER)) AS age,
        (SELECT name FROM hospitals WHERE id = t.hospital_id) AS hospital, t.contact_addr
        FROM members t WHERE t.status = '正常' AND strftime('%m', t.birthday) = ? ORDER BY strftime('%d', t.birthday)`, month)
        .map(r => ({ ...r, birthday: roc(r.birthday) }));
      return { columns: [['member_no', '會員證號'], ['name', '中文姓名'], ['gender', '性別'], ['birthday', '出生日期'], ['age', '今年歲數'], ['hospital', '服務院所'], ['contact_addr', '通訊地址']], rows, summary: `${Number(month)} 月壽星共 ${rows.length} 人` };
    },
  },
  fee_status: {
    module: 'member', label: '繳費狀況一覽表',
    params: [{ name: 'year', label: '年度（民國）', type: 'rocyear' }, { name: 'only', label: '顯示', type: 'select', options: ['全部', '未繳', '已繳'] }],
    run(p) {
      const year = parseInt(p.year) || rocNow();
      let rows = all(`SELECT t.member_no, t.name, ${CODE('t.district')} AS district, t.group_no, p.paid_date, p.amount, p.receipt_no
        FROM members t LEFT JOIN payments p ON p.member_id = t.id AND p.fee_type = '常年會費' AND p.year = ?
        WHERE t.status = '正常' ORDER BY (p.id IS NULL) DESC, CAST(t.member_no AS INTEGER)`, year)
        .map(r => ({ ...r, state: r.paid_date ? '已繳' : '未繳', paid_date: roc(r.paid_date) }));
      const paid = rows.filter(r => r.state === '已繳').length, unpaid = rows.length - paid;
      if (p.only === '未繳' || p.only === '已繳') rows = rows.filter(r => r.state === p.only);
      return { columns: [['member_no', '會員證號'], ['name', '中文姓名'], ['district', '區別'], ['group_no', '組別'], ['state', '繳費狀況'], ['paid_date', '繳費日期'], ['amount', '金額'], ['receipt_no', '收據號碼']], rows, summary: `民國 ${year} 年度常年會費：已繳 ${paid} 人、未繳 ${unpaid} 人` };
    },
  },
  payment_book: {
    module: 'member', label: '會員繳費簿',
    params: [P.from, P.to, { name: 'fee_type', label: '收費項目', type: 'select', options: ['全部', '常年會費', '入會費', '換證費'] }],
    run(p) {
      const [a, b] = range(p);
      const ft = ['常年會費', '入會費', '換證費'].includes(p.fee_type) ? p.fee_type : null;
      const rows = all(`SELECT p.paid_date, m.member_no, m.name, p.fee_type, p.year, p.amount, p.receipt_no, p.staff
        FROM payments p JOIN members m ON m.id = p.member_id WHERE p.paid_date BETWEEN ? AND ? ${ft ? 'AND p.fee_type = ?' : ''} ORDER BY p.paid_date, p.id`, a, b, ...(ft ? [ft] : []))
        .map(r => ({ ...r, paid_date: roc(r.paid_date) }));
      const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      return { columns: [['paid_date', '收費日期'], ['member_no', '會員證號'], ['name', '中文姓名'], ['fee_type', '收費項目'], ['year', '年度'], ['amount', '金額'], ['receipt_no', '收據號碼'], ['staff', '經手人']], rows, summary: `共 ${rows.length} 筆，合計 ${total.toLocaleString()} 元` };
    },
  },
  change_detail: {
    module: 'member', label: '異動明細',
    params: [P.from, P.to],
    run(p) {
      const [a, b] = range(p);
      const rows = all(`SELECT c.change_date, m.member_no, m.name, ${CODE('c.change_type')} AS change_name, c.note, c.staff
        FROM member_changes c JOIN members m ON m.id = c.member_id WHERE c.change_date BETWEEN ? AND ? ORDER BY c.change_date DESC, c.id DESC`, a, b)
        .map(r => ({ ...r, change_date: roc(r.change_date) }));
      return { columns: [['change_date', '異動日期'], ['member_no', '會員證號'], ['name', '中文姓名'], ['change_name', '異動名稱'], ['note', '異動備註'], ['staff', '經手人']], rows, summary: `共 ${rows.length} 筆` };
    },
  },
  change_summary: {
    module: 'member', label: '異動總表',
    params: [P.from, P.to],
    run(p) {
      const [a, b] = range(p);
      const rows = all(`SELECT COALESCE(${CODE('c.change_type')}, '不詳') AS change_name, COUNT(*) AS n FROM member_changes c WHERE c.change_date BETWEEN ? AND ? GROUP BY c.change_type ORDER BY n DESC`, a, b);
      return { columns: [['change_name', '異動名稱'], ['n', '筆數']], rows, summary: `合計 ${rows.reduce((s, r) => s + r.n, 0)} 筆` };
    },
  },
  officer_list: {
    module: 'member', label: '組織幹部名單',
    params: [],
    run() {
      const rows = all(`SELECT ${CODE('o.org')} AS org, ${CODE('o.position')} AS position, m.name, m.member_no, o.term,
        (SELECT name FROM hospitals WHERE id = m.hospital_id) AS hospital, m.contact_tel
        FROM officers o JOIN members m ON m.id = o.member_id ORDER BY o.sort, o.id`);
      return { columns: [['org', '組織'], ['position', '職務'], ['name', '姓名'], ['member_no', '會員證號'], ['term', '屆別'], ['hospital', '服務院所'], ['contact_tel', '電話']], rows };
    },
  },
  pension_status: {
    module: 'member', label: '退休金領取狀況',
    params: [],
    run() {
      const rows = all(`SELECT m.member_no, m.name, p.apply_date, p.amount, p.paid_date, p.status, p.note FROM pensions p JOIN members m ON m.id = p.member_id ORDER BY p.apply_date DESC`)
        .map(r => ({ ...r, apply_date: roc(r.apply_date), paid_date: roc(r.paid_date) }));
      return { columns: [['member_no', '會員證號'], ['name', '中文姓名'], ['apply_date', '申請日期'], ['amount', '金額'], ['paid_date', '領取日期'], ['status', '狀態'], ['note', '備註']], rows };
    },
  },

  // ───────────── 學術課程管理 ─────────────
  course_list: {
    module: 'course', label: '課程一覽表',
    params: [P.from, P.to],
    run(p) {
      const [a, b] = range(p);
      const rows = all(`SELECT c.course_date, c.start_time, c.name, c.lecturer, c.hours,
        (SELECT COUNT(*) FROM attendance WHERE course_id = c.id) AS attendees,
        (SELECT group_concat(cert_no || '（' || credits || '）', '、') FROM accreditations WHERE course_id = c.id) AS accs
        FROM courses c WHERE c.course_date BETWEEN ? AND ? ORDER BY c.course_date, c.start_time`, a, b)
        .map(r => ({ ...r, course_date: roc(r.course_date) }));
      return { columns: [['course_date', '課程日期'], ['start_time', '時間'], ['name', '課程名稱'], ['lecturer', '講師'], ['hours', '時數'], ['attendees', '到課人數'], ['accs', '認定字號（學分）']], rows, summary: `共 ${rows.length} 堂課` };
    },
  },
  course_roster: {
    module: 'course', label: '簽到人員名冊',
    params: [{ name: 'course', label: '課程', type: 'ref', ref: 'courses', required: true }],
    run(p) {
      const c = get('SELECT * FROM courses WHERE id = ?', p.course);
      if (!c) throw new HttpError(400, '請選擇課程');
      const rows = all(`SELECT a.checkin_at, a.kind,
        CASE a.kind WHEN 'm' THEN (SELECT name FROM members WHERE id = a.person_id) ELSE (SELECT name FROM guests WHERE id = a.person_id) END AS name,
        CASE a.kind WHEN 'm' THEN (SELECT doc_cert_no FROM members WHERE id = a.person_id) ELSE (SELECT doc_cert_no FROM guests WHERE id = a.person_id) END AS doc_cert_no
        FROM attendance a WHERE a.course_id = ? ORDER BY a.checkin_at`, c.id)
        .map((r, i) => ({ no: i + 1, name: r.name, doc_cert_no: r.doc_cert_no, kind: r.kind === 'm' ? '會員' : '非會員', time: (r.checkin_at || '').slice(11, 16), sign: '' }));
      return { title: `簽到人員名冊：${c.name}`, columns: [['no', '序號'], ['name', '中文姓名'], ['doc_cert_no', '醫師證號'], ['kind', '身分別'], ['time', '報到時間'], ['sign', '簽名']], rows, summary: `課程日期 ${roc(c.course_date)} ${c.start_time || ''}　講師 ${c.lecturer || ''}　報到人數 ${rows.length} 人` };
    },
  },
  cert_general: {
    module: 'course', label: '證明書（不分科）',
    params: [P.attendee, P.from, P.to],
    run(p) {
      const who = attendee(p.attendee); const [a, b] = range(p);
      const rows = all(`SELECT c.course_date, c.name, c.lecturer, c.hours FROM attendance t JOIN courses c ON c.id = t.course_id
        WHERE t.kind = ? AND t.person_id = ? AND c.course_date BETWEEN ? AND ? ORDER BY c.course_date`, who.kind, who.id, a, b)
        .map(r => ({ ...r, course_date: roc(r.course_date) }));
      const hours = rows.reduce((s, r) => s + (Number(r.hours) || 0), 0);
      return {
        title: '學術課程上課證明書', certificate: true,
        columns: [['course_date', '課程日期'], ['name', '課程名稱'], ['lecturer', '講師'], ['hours', '時數']], rows,
        summary: `茲證明 ${who.name} 醫師（醫師證號：${who.doc_cert_no || '—'}）${p.from || p.to ? `於 ${roc(p.from) || '　'} 至 ${roc(p.to) || roc(today())} 期間` : ''}參加本會學術課程共 ${rows.length} 堂、合計 ${hours} 小時，特此證明。`,
      };
    },
  },
  cert_dept: {
    module: 'course', label: '證明書（分科）',
    params: [P.attendee, { name: 'year', label: '年度（民國）', type: 'rocyear' }, { name: 'credit_dept', label: '學分科別', type: 'code', kind: 'credit_dept' }],
    run(p) {
      const who = attendee(p.attendee); const year = parseInt(p.year) || rocNow();
      const dept = parseInt(p.credit_dept) || null;
      const rows = all(`SELECT c.course_date, c.name, ac.cert_no, ${CODE('ac.society')} AS society, ${CODE('ac.credit_dept')} AS dept, ac.credits
        FROM attendance t JOIN courses c ON c.id = t.course_id JOIN credit_grants g ON g.attendance_id = t.id JOIN accreditations ac ON ac.id = g.accreditation_id
        WHERE t.kind = ? AND t.person_id = ? AND c.course_date BETWEEN ? AND ? ${dept ? 'AND ac.credit_dept = ?' : ''} ORDER BY c.course_date`,
        who.kind, who.id, `${year + 1911}-01-01`, `${year + 1911}-12-31`, ...(dept ? [dept] : []))
        .map(r => ({ ...r, course_date: roc(r.course_date) }));
      const credits = rows.reduce((s, r) => s + (Number(r.credits) || 0), 0);
      return {
        title: '繼續教育學分證明書', certificate: true,
        columns: [['course_date', '課程日期'], ['name', '課程名稱'], ['cert_no', '認定字號'], ['society', '醫學會'], ['dept', '學分科別'], ['credits', '學分數']], rows,
        summary: `茲證明 ${who.name} 醫師（醫師證號：${who.doc_cert_no || '—'}）於民國 ${year} 年度參加本會學術課程，經認定學分合計 ${credits} 學分，特此證明。`,
      };
    },
  },
  personal_attendance: {
    module: 'course', label: '個人到課統計表',
    params: [P.attendee, P.from, P.to],
    run(p) {
      const who = attendee(p.attendee); const [a, b] = range(p);
      const rows = all(`SELECT c.course_date, c.name, c.hours, t.checkin_at,
        (SELECT group_concat(ac.cert_no || '（' || ac.credits || '）', '、') FROM credit_grants g JOIN accreditations ac ON ac.id = g.accreditation_id WHERE g.attendance_id = t.id) AS credits
        FROM attendance t JOIN courses c ON c.id = t.course_id WHERE t.kind = ? AND t.person_id = ? AND c.course_date BETWEEN ? AND ? ORDER BY c.course_date`, who.kind, who.id, a, b)
        .map(r => ({ ...r, course_date: roc(r.course_date), checkin_at: (r.checkin_at || '').slice(11, 16) }));
      return { title: `個人到課統計表：${who.name}`, columns: [['course_date', '課程日期'], ['name', '課程名稱'], ['hours', '時數'], ['checkin_at', '報到時間'], ['credits', '已認定學分']], rows, summary: `${who.name}（醫師證號 ${who.doc_cert_no || '—'}）共到課 ${rows.length} 堂` };
    },
  },

  // ───────────── 會刊編輯管理 ─────────────
  submission_stats: {
    module: 'journal', label: '投稿統計表',
    params: [{ name: 'year', label: '收稿年度（民國）', type: 'rocyear' }],
    run(p) {
      const year = parseInt(p.year) || rocNow();
      const ST = ['收稿', '初審中', '複審中', '修改中', '接受', '退稿', '已刊登'];
      const raw = all(`SELECT COALESCE(${CODE('ms_category')}, '未分類') AS cat, status, COUNT(*) AS n FROM manuscripts WHERE received_date BETWEEN ? AND ? GROUP BY ms_category, status`, `${year + 1911}-01-01`, `${year + 1911}-12-31`);
      const byCat = {};
      for (const r of raw) { byCat[r.cat] = byCat[r.cat] || { cat: r.cat, total: 0 }; byCat[r.cat][r.status] = r.n; byCat[r.cat].total += r.n; }
      const rows = Object.values(byCat);
      return { columns: [['cat', '稿件分類'], ...ST.map(s => [s, s]), ['total', '合計']], rows, summary: `民國 ${year} 年度收稿共 ${rows.reduce((s, r) => s + r.total, 0)} 篇` };
    },
  },
  review_fees: {
    module: 'journal', label: '複審費用統計表',
    params: [P.from, P.to],
    run(p) {
      const [a, b] = range(p);
      const rows = all(`SELECT r.name, COUNT(*) AS n, SUM(COALESCE(m.review_fee, 0)) AS fee FROM manuscripts m JOIN reviewers r ON r.id = m.reviewer2
        WHERE COALESCE(m.received_date, '') BETWEEN ? AND ? GROUP BY r.id ORDER BY fee DESC`, a, b);
      return { columns: [['name', '複審編審'], ['n', '審查篇數'], ['fee', '複審費用合計']], rows, summary: `合計 ${rows.reduce((s, r) => s + (r.fee || 0), 0).toLocaleString()} 元` };
    },
  },
};

const meta = () => Object.entries(reports).map(([key, r]) => ({ key, module: r.module, label: r.label, params: r.params }));
module.exports = { reports, meta };
