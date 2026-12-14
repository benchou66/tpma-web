'use strict';
// 資料實體定義：資料表、後台清單與表單皆由此產生。
// 欄位型別：text / textarea / number / date / time / email / tel / url / bool / select
//           code（代碼表）/ ref（關聯其他實體）/ multicode / multiselect / file / password

const F = (name, label, type = 'text', extra = {}) => ({ name, label, type, ...extra });

const MODULES = {
  member: '會員資訊管理',
  course: '學術課程管理',
  journal: '會刊編輯管理',
  web: '公會網站管理',
  admin: '權限控管',
};

const CODE_KINDS = {
  education: { label: '學歷', module: 'member' },
  birthplace: { label: '出生地', module: 'member' },
  main_dept: { label: '主科別', module: 'member' },
  sub_dept: { label: '細科別', module: 'member' },
  specialty: { label: '專科別', module: 'member' },
  exam_cert: { label: '試院字號', module: 'member' },
  doc_cert: { label: '醫師字號', module: 'member' },
  org: { label: '組織', module: 'member' },
  position: { label: '職務', module: 'member' },
  zip: { label: '郵遞區號', module: 'member' },
  district: { label: '行政區分區設定', module: 'member' },
  change_type: { label: '異動名稱', module: 'member' },
  society: { label: '醫學會', module: 'course' },
  credit_dept: { label: '學分科別', module: 'course' },
  ms_category: { label: '稿件分類', module: 'journal' },
  article_category: { label: '文章分類', module: 'journal' },
  j_org: { label: '服務機構', module: 'journal' },
  link_category: { label: '網站分類', module: 'web' },
  shortcut_category: { label: '捷徑分類', module: 'web' },
  cancer_link_category: { label: '癌症相關網站類別', module: 'web' },
};

const MAIL = ['通訊地址', '戶籍地址', '院所地址'];
const ACCESS = ['民眾', '會員'];

const entities = {
  // ───────────── 會員資訊管理 ─────────────
  members: {
    label: '會員', module: 'member', title: 'name',
    titleSql: "name || '（' || member_no || '）'",
    order: 'CAST(member_no AS INTEGER) DESC',
    fields: [
      F('member_no', '會員證號', 'text', { required: true, unique: true, list: true, search: true, section: '基本資料' }),
      F('name', '中文姓名', 'text', { required: true, list: true, search: true }),
      F('name_en', '英文姓名'),
      F('gender', '性別', 'select', { options: ['男', '女'], list: true }),
      F('birthday', '出生日期', 'date'),
      F('birthplace', '出生地', 'code', { kind: 'birthplace' }),
      F('id_type', '證件別', 'select', { options: ['身分證', '護照', '居留證', '不詳'], default: '身分證' }),
      F('id_no', '身分證號', 'text', { search: true }),
      F('email', '電子郵件', 'email'),
      F('contact_zip', '通訊郵遞區號'),
      F('contact_addr', '通訊地址', 'text', { span: 2 }),
      F('contact_tel', '通訊電話', 'tel'),
      F('contact_fax', '通訊傳真', 'tel'),
      F('mobile', '手機', 'tel'),
      F('home_zip', '戶籍郵遞區號'),
      F('home_addr', '戶籍地址', 'text', { span: 2 }),
      F('home_tel', '戶籍電話', 'tel'),

      F('exam_cert', '試院字號', 'code', { kind: 'exam_cert', section: '證照與學歷' }),
      F('exam_cert_no', '試院證書號碼（字第…號）'),
      F('exam_cert_date', '試院發證日期', 'date'),
      F('doc_cert', '醫師字號', 'code', { kind: 'doc_cert' }),
      F('doc_cert_no', '醫師證號', 'text', { list: true, search: true }),
      F('doc_cert_date', '醫師發證日期', 'date'),
      F('education', '學歷', 'code', { kind: 'education' }),
      F('edu_cert_no', '學歷證號'),
      F('grad_date', '畢業日期', 'date'),
      F('practice_date', '執業日期', 'date'),
      F('specialties', '專科別', 'multicode', { kind: 'specialty', span: 3 }),
      F('experience', '經歷', 'textarea', { span: 3 }),

      F('hospital_id', '服務院所', 'ref', { ref: 'hospitals', list: true, section: '服務資料' }),
      F('sub_dept', '服務科別', 'code', { kind: 'sub_dept' }),
      F('main_dept', '主科別', 'code', { kind: 'main_dept' }),
      F('practice_type', '開業別', 'select', { options: ['服務', '開業', '負責醫師', '其他'], default: '服務' }),
      F('direct_tel', '個人專線', 'tel'),
      F('direct_fax', '個人傳真', 'tel'),

      F('join_date', '入會日期', 'date', { section: '會籍資料' }),
      F('status', '會員狀態', 'select', { options: ['正常', '退會', '出國', '去逝', '停權'], default: '正常', list: true }),
      F('district', '區別', 'code', { kind: 'district', list: true }),
      F('group_no', '組別', 'text', { list: true }),
      F('mail_general', '一般郵件寄送', 'select', { options: MAIL, default: '通訊地址' }),
      F('mail_arrears', '欠繳郵件寄送', 'select', { options: MAIL, default: '通訊地址' }),
      F('mail_official', '公文郵件寄送', 'select', { options: MAIL, default: '通訊地址' }),
      F('flag_no_hosp_pay', '不醫院代繳會費', 'bool'),
      F('flag_no_yijie', '不訂閱醫界', 'bool'),
      F('flag_no_list_yijie', '不列名醫界', 'bool'),
      F('flag_no_journal', '不訂閱會刊', 'bool'),
      F('flag_no_mail', '不寄送公文', 'bool'),
      F('flag_no_list_contact', '不列名通訊錄', 'bool'),
      F('flag_no_list_roster', '不列名會員名冊', 'bool'),
      F('note', '備註', 'textarea', { span: 3 }),
      F('web_password', '網站密碼', 'password', { section: '公會網站帳號', help: '會員登入前台用；留空表示不變更' }),
    ],
  },

  hospitals: {
    label: '醫療院所', module: 'member', title: 'name', order: 'code',
    fields: [
      F('code', '院所代碼', 'text', { required: true, unique: true, list: true, search: true }),
      F('name', '院所名稱', 'text', { required: true, list: true, search: true }),
      F('district', '區別', 'code', { kind: 'district', list: true, filter: true, help: '區別異動時，會同步更新所屬有效會員的區別' }),
      F('address', '院所地址', 'text', { span: 2, list: true }),
      F('tel', '院所電話', 'tel', { list: true }),
      F('fax', '院所傳真', 'tel'),
      F('owner', '負責醫師'),
      F('status', '狀態', 'select', { options: ['營業中', '已關閉'], default: '營業中', list: true, filter: true }),
      F('note', '備註', 'textarea', { span: 3 }),
    ],
  },

  payments: {
    label: '收費紀錄', module: 'member', title: 'receipt_no', order: 'paid_date DESC, id DESC',
    fields: [
      F('member_id', '會員', 'ref', { ref: 'members', required: true, list: true, search: true }),
      F('fee_type', '收費項目', 'select', { options: ['常年會費', '入會費', '換證費'], required: true, list: true, filter: true }),
      F('year', '年度（民國）', 'number', { list: true, filter: true }),
      F('amount', '金額', 'number', { required: true, list: true }),
      F('paid_date', '收費日期', 'date', { required: true, list: true }),
      F('receipt_no', '收據號碼', 'text', { list: true, search: true }),
      F('staff', '經手人', 'text', { readonly: true, list: true }),
      F('note', '備註', 'textarea', { span: 3 }),
    ],
  },

  pensions: {
    label: '退休金管理', module: 'member', title: 'status', order: 'apply_date DESC, id DESC',
    fields: [
      F('member_id', '會員', 'ref', { ref: 'members', required: true, list: true, search: true }),
      F('apply_date', '申請日期', 'date', { list: true }),
      F('amount', '金額', 'number', { list: true }),
      F('paid_date', '領取日期', 'date', { list: true }),
      F('status', '狀態', 'select', { options: ['申請中', '已領取', '不符資格'], default: '申請中', list: true, filter: true }),
      F('note', '備註', 'textarea', { span: 3 }),
    ],
  },

  officers: {
    label: '組織幹部', module: 'member', title: 'term', order: 'sort, id',
    fields: [
      F('member_id', '會員', 'ref', { ref: 'members', required: true, list: true, search: true }),
      F('org', '組織', 'code', { kind: 'org', required: true, list: true, filter: true }),
      F('position', '職務', 'code', { kind: 'position', required: true, list: true, filter: true }),
      F('term', '屆別', 'text', { list: true }),
      F('start_date', '起始日', 'date'),
      F('end_date', '結束日', 'date'),
      F('sort', '排序', 'number', { default: 100 }),
      F('show_web', '顯示於公會網站', 'bool', { default: 1, list: true }),
      F('photo', '照片', 'file'),
      F('intro', '經歷簡介', 'textarea', { span: 3 }),
    ],
  },

  // ───────────── 學術課程管理 ─────────────
  guests: {
    label: '非會員', module: 'course', title: 'name', order: 'id DESC',
    fields: [
      F('name', '中文姓名', 'text', { required: true, list: true, search: true }),
      F('birthday', '出生日期', 'date', { list: true }),
      F('doc_cert_no', '醫師證號', 'text', { list: true, search: true }),
      F('id_no', '身分證號', 'text', { search: true }),
      F('hospital', '服務機構', 'text', { list: true, search: true }),
      F('tel', '聯絡電話', 'tel', { list: true }),
      F('email', '電子郵件', 'email'),
    ],
  },

  courses: {
    label: '課程', module: 'course', alt: ['web'], title: 'name',
    titleSql: "name || '（' || course_date || '）'",
    order: 'course_date DESC, id DESC',
    fields: [
      F('code', '課程代碼', 'text', { list: true, search: true }),
      F('name', '課程名稱', 'text', { required: true, list: true, search: true, span: 2 }),
      F('course_date', '課程日期', 'date', { required: true, list: true }),
      F('start_time', '課程時間', 'time', { required: true, list: true }),
      F('hours', '課程時數', 'number', { list: true, default: 2 }),
      F('lecturer', '講師姓名', 'text', { list: true, search: true }),
      F('lecturer_title', '講師服務單位／職稱', 'text', { span: 2 }),
      F('location', '上課地點', 'text', { span: 2 }),
      F('published', '公佈於網站', 'bool', { default: 1, list: true }),
      F('summary', '課程簡介', 'textarea', { span: 3 }),
      F('mode', '授課方式', 'select', { options: ['實體', '線上直播', '實體＋線上'], required: true, default: '實體', list: true, filter: true, section: '遠端即時教學（線上教室）', help: '選「線上直播」或「實體＋線上」後，會員登入即可進入線上教室上課；講師連結請到「線上教室」取得' }),
      F('live_url', '外部視訊會議連結', 'url', { span: 2, help: '選填。人數較多時可改用 Google Meet、Teams、Zoom 等會議連結；留空則使用系統內建的直播畫面' }),
      F('file1', '授課附加檔案 1', 'file', { section: '授課附檔（會員登入後可下載）' }),
      F('file2', '授課附加檔案 2', 'file'),
      F('file3', '授課附加檔案 3', 'file'),
    ],
  },

  accreditations: {
    label: '學分認定', module: 'course', title: 'cert_no', order: 'id DESC',
    fields: [
      F('cert_no', '認定字號', 'text', { required: true, list: true, search: true }),
      F('society', '醫學會', 'code', { kind: 'society', required: true, list: true, filter: true }),
      F('credit_dept', '學分科別', 'code', { kind: 'credit_dept', required: true, list: true, filter: true }),
      F('credits', '學分數', 'number', { list: true }),
      F('course_id', '認定課程', 'ref', { ref: 'courses', list: true, search: true, span: 2, help: '可於事後補填' }),
      F('note', '備註', 'textarea', { span: 3 }),
    ],
  },

  // ───────────── 會刊編輯管理 ─────────────
  reviewers: {
    label: '編審', module: 'journal', title: 'name', order: 'id DESC',
    fields: [
      F('name', '姓名', 'text', { required: true, list: true, search: true }),
      F('title', '職稱', 'text', { list: true }),
      F('org', '服務機構', 'code', { kind: 'j_org', list: true, filter: true }),
      F('expertise', '專長領域', 'text', { list: true, search: true }),
      F('tel', '電話', 'tel'),
      F('email', '電子郵件', 'email'),
      F('address', '地址', 'text', { span: 2 }),
      F('active', '現任', 'bool', { default: 1, list: true }),
    ],
  },

  subscribers: {
    label: '訂戶', module: 'journal', title: 'name', order: 'id DESC',
    fields: [
      F('name', '訂戶名稱', 'text', { required: true, list: true, search: true }),
      F('org', '單位', 'text', { list: true, search: true }),
      F('kind', '類別', 'select', { options: ['訂閱', '贈閱', '交換'], default: '訂閱', list: true, filter: true }),
      F('copies', '份數', 'number', { default: 1, list: true }),
      F('zip', '郵遞區號'),
      F('address', '寄送地址', 'text', { span: 2 }),
      F('tel', '電話', 'tel'),
      F('email', '電子郵件', 'email'),
      F('start_date', '起訂日期', 'date', { list: true }),
      F('end_date', '到期日期', 'date', { list: true }),
      F('active', '有效', 'bool', { default: 1, list: true }),
    ],
  },

  issues: {
    label: '卷期', module: 'journal', title: 'title',
    titleSql: "'第 ' || volume || ' 卷第 ' || issue_no || ' 期'",
    order: 'CAST(volume AS INTEGER) DESC, CAST(issue_no AS INTEGER) DESC',
    fields: [
      F('volume', '卷', 'number', { required: true, list: true }),
      F('issue_no', '期', 'number', { required: true, list: true }),
      F('publish_date', '出刊日期', 'date', { list: true }),
      F('title', '本期主題', 'text', { list: true, search: true, span: 2 }),
      F('editor', '執行編輯', 'text', { list: true }),
      F('file', '電子檔', 'file'),
      F('note', '備註', 'textarea', { span: 3 }),
    ],
  },

  manuscripts: {
    label: '稿件', module: 'journal', title: 'title', order: 'received_date DESC, id DESC',
    fields: [
      F('ms_no', '稿件編號', 'text', { required: true, unique: true, list: true, search: true }),
      F('title', '稿件標題', 'text', { required: true, list: true, search: true, span: 2 }),
      F('author', '作者', 'text', { required: true, list: true, search: true }),
      F('author_org', '作者服務機構'),
      F('author_email', '作者電子郵件', 'email'),
      F('ms_category', '稿件分類', 'code', { kind: 'ms_category', list: true, filter: true }),
      F('article_category', '文章分類', 'code', { kind: 'article_category', filter: true }),
      F('received_date', '收稿日期', 'date', { list: true }),
      F('status', '稿件狀態', 'select', { options: ['收稿', '初審中', '複審中', '修改中', '接受', '退稿', '已刊登'], default: '收稿', list: true, filter: true }),
      F('reviewer1', '初審編審', 'ref', { ref: 'reviewers' }),
      F('reviewer2', '複審編審', 'ref', { ref: 'reviewers' }),
      F('review_fee', '複審費用', 'number'),
      F('issue_id', '刊登卷期', 'ref', { ref: 'issues', list: true }),
      F('file', '稿件檔案', 'file'),
      F('review_result', '審查意見', 'textarea', { span: 3 }),
    ],
  },

  // ───────────── 公會網站管理 ─────────────
  news: {
    label: '消息公告', module: 'web', title: 'title', order: 'publish_date DESC, id DESC',
    fields: [
      F('title', '消息標題', 'text', { required: true, list: true, search: true, span: 3 }),
      F('category', '資料分類', 'select', { options: ['最新公告', '熱門消息', '同工專欄', '最新消息'], required: true, list: true, filter: true }),
      F('access', '權限分類', 'select', { options: ACCESS, required: true, default: '民眾', list: true, filter: true, help: '「會員」＝登入後才看得到' }),
      F('publish_date', '公佈日期', 'date', { required: true, list: true }),
      F('published', '是否公佈', 'bool', { default: 1, list: true, filter: true }),
      F('attachment', '附加檔案', 'file', { span: 2 }),
      F('body', '消息本文', 'textarea', { required: true, search: true, span: 3, rows: 10 }),
    ],
  },

  lectures: {
    label: '講座專欄', module: 'web', title: 'title', order: 'publish_date DESC, id DESC',
    fields: [
      F('title', '專欄標題', 'text', { required: true, list: true, search: true, span: 3 }),
      F('author', '作者', 'text', { required: true, list: true, search: true }),
      F('source', '資料來源', 'text', { search: true }),
      F('sub_dept', '細科別分類', 'code', { kind: 'sub_dept', list: true, filter: true }),
      F('access', '權限分類', 'select', { options: ACCESS, required: true, default: '民眾', list: true, filter: true }),
      F('publish_date', '公佈日期', 'date', { required: true, list: true }),
      F('published', '是否公佈', 'bool', { default: 1, list: true }),
      F('attachment', '附加檔案', 'file', { span: 3 }),
      F('body', '專欄本文', 'textarea', { required: true, search: true, span: 3, rows: 12 }),
    ],
  },

  forms: {
    label: '表格下載', module: 'web', title: 'description', order: 'sort, id DESC',
    fields: [
      F('description', '表格描述', 'text', { required: true, list: true, search: true, span: 2 }),
      F('sort', '排序', 'number', { default: 100 }),
      F('file', '附加檔案', 'file', { required: true, list: true }),
      F('help_file', '表格說明檔', 'file'),
    ],
  },

  events: {
    label: '康樂活動', module: 'web', title: 'name', order: 'event_date DESC, id DESC',
    fields: [
      F('name', '活動名稱', 'text', { required: true, list: true, search: true, span: 2 }),
      F('location', '活動地點', 'text', { required: true, list: true, search: true }),
      F('event_date', '活動舉辦日期', 'date', { required: true, list: true }),
      F('reg_deadline', '報名截止日', 'date', { required: true, list: true }),
      F('published', '公佈於網站', 'bool', { default: 1, list: true }),
      F('reg_fields', '報名所需欄位', 'text', { required: true, span: 3, help: '以逗號分隔，例如：聯絡電話,眷屬人數,餐飲葷素' }),
      F('content', '活動內容說明', 'textarea', { required: true, span: 3, rows: 8 }),
      F('results', '活動成績內容', 'textarea', { span: 3, rows: 6, help: '活動結束後填入，將公佈於網站' }),
    ],
  },

  ext_activities: {
    label: '其他單位登錄審核', module: 'web', title: 'activity_name', order: 'id DESC',
    fields: [
      F('org_name', '申請單位名稱', 'text', { required: true, list: true, search: true }),
      F('contact', '聯絡人', 'text', { required: true, list: true, search: true }),
      F('contact_tel', '聯絡電話', 'tel'),
      F('contact_email', '聯絡信箱', 'email'),
      F('activity_name', '活動名稱', 'text', { required: true, list: true, search: true, span: 2 }),
      F('activity_date', '活動日期', 'date', { required: true, list: true }),
      F('location', '活動地點', 'text', { span: 2 }),
      F('credits', '學分說明'),
      F('approved', '核准公佈', 'bool', { list: true, filter: true }),
      F('content', '活動內容', 'textarea', { span: 3, rows: 6 }),
    ],
  },

  laws: {
    label: '法令規章', module: 'web', title: 'description', order: 'publish_date DESC, id DESC',
    fields: [
      F('description', '法令規章說明', 'text', { required: true, list: true, search: true, span: 3 }),
      F('access', '權限分類', 'select', { options: ACCESS, required: true, default: '民眾', list: true }),
      F('publish_date', '公佈日期', 'date', { list: true }),
      F('url', '法規連結', 'url', { span: 3 }),
      F('file', '附加檔案', 'file', { span: 3 }),
    ],
  },

  health_centers: {
    label: '衛生所', module: 'web', title: 'name', order: 'sort, id',
    fields: [
      F('district', '行政區名稱', 'text', { required: true, list: true, search: true }),
      F('name', '名稱', 'text', { required: true, list: true, search: true }),
      F('sort', '排序', 'number', { default: 100 }),
      F('address', '地址', 'text', { list: true, span: 2 }),
      F('tel', '電話', 'tel', { list: true }),
      F('url', '網址', 'url', { span: 3 }),
    ],
  },

  links: {
    label: '相關網站', module: 'web', title: 'name', order: 'category, id',
    fields: [
      F('name', '網站名稱', 'text', { required: true, list: true, search: true }),
      F('category', '網站分類', 'code', { kind: 'link_category', required: true, list: true, filter: true }),
      F('url', '網址', 'url', { required: true, list: true, search: true, span: 2 }),
      F('description', '說明', 'text', { span: 3 }),
    ],
  },

  shortcuts: {
    label: '網站捷徑', module: 'web', title: 'title', order: 'category, sort, id',
    fields: [
      F('title', '捷徑標題', 'text', { required: true, list: true, search: true }),
      F('category', '捷徑分類', 'code', { kind: 'shortcut_category', required: true, list: true, filter: true }),
      F('sort', '排序', 'number', { default: 100 }),
      F('url', '連結網址', 'text', { required: true, list: true, span: 3, help: '站內頁面填 #/news 這類路徑，站外填完整網址' }),
    ],
  },

  change_requests: {
    label: '會籍變更', module: 'web', alt: ['member'], title: 'status', order: 'id DESC', readonly: true,
    fields: [
      F('member_id', '會員', 'ref', { ref: 'members', list: true, search: true }),
      F('submitted_at', '送出時間', 'text', { list: true }),
      F('data', '變更內容', 'textarea'),
      F('note', '會員說明', 'textarea'),
      F('status', '處理狀態', 'select', { options: ['未處理', '已處理', '退回'], list: true, filter: true }),
      F('handled_at', '處理時間', 'text', { list: true }),
      F('handled_by', '處理人員', 'text', { list: true }),
      F('reply', '處理說明', 'textarea'),
    ],
  },

  forum_boards: {
    label: '討論區分類', module: 'web', title: 'name', order: 'board_type, sort, id',
    fields: [
      F('name', '討論區名稱', 'text', { required: true, list: true, search: true }),
      F('board_type', '所屬區域', 'select', { options: ['會員討論區', '癌症討論區'], required: true, default: '會員討論區', list: true, filter: true }),
      F('sort', '排序', 'number', { default: 100 }),
      F('description', '討論區說明', 'textarea', { required: true, list: true, search: true, span: 3 }),
    ],
  },

  forum_posts: {
    label: '討論區文章', module: 'web', title: 'title', order: 'id DESC',
    fields: [
      F('board_id', '討論區分類', 'ref', { ref: 'forum_boards', required: true, list: true, filter: true }),
      F('title', '標題', 'text', { list: true, search: true, span: 2 }),
      F('author_name', '發表人', 'text', { list: true, readonly: true }),
      F('posted_at', '發表時間', 'text', { list: true, readonly: true }),
      F('parent_id', '回覆主題編號（空白＝主題文章）', 'number', { list: true, readonly: true }),
      F('body', '內文', 'textarea', { search: true, span: 3, rows: 8 }),
    ],
  },

  cancer_articles: {
    label: '癌症諮詢文章', module: 'web', title: 'title', order: 'publish_date DESC, id DESC',
    fields: [
      F('title', '文章標題', 'text', { required: true, list: true, search: true, span: 3 }),
      F('author', '作者', 'text', { list: true }),
      F('publish_date', '公佈日期', 'date', { required: true, list: true }),
      F('published', '是否公佈', 'bool', { default: 1, list: true, filter: true }),
      F('body', '文章本文', 'textarea', { required: true, search: true, span: 3, rows: 12 }),
    ],
  },

  cancer_links: {
    label: '癌症相關網站', module: 'web', title: 'name', order: 'category, id',
    fields: [
      F('name', '網站名稱', 'text', { required: true, list: true, search: true }),
      F('category', '網站類別', 'code', { kind: 'cancer_link_category', required: true, list: true, filter: true }),
      F('url', '網址', 'url', { required: true, list: true, search: true, span: 2 }),
      F('description', '說明', 'text', { span: 3 }),
    ],
  },

  cancer_hospitals: {
    label: '癌症相關院所', module: 'web', title: 'name', order: 'id',
    fields: [
      F('name', '院所名稱', 'text', { required: true, list: true, search: true }),
      F('tel', '電話', 'tel', { list: true }),
      F('url', '網址', 'url'),
      F('address', '地址', 'text', { list: true, span: 3 }),
      F('description', '服務說明', 'textarea', { span: 3 }),
    ],
  },

  pages: {
    label: '靜態頁面', module: 'web', title: 'title', order: 'id',
    fields: [
      F('slug', '頁面代號', 'text', { required: true, unique: true, list: true, help: 'about＝公會簡介、contact＝聯絡我們' }),
      F('title', '頁面標題', 'text', { required: true, list: true, search: true, span: 2 }),
      F('body', '頁面內容', 'textarea', { required: true, search: true, span: 3, rows: 16, help: '以「## 」開頭的行會顯示為小標題' }),
    ],
  },

  // ───────────── 權限控管 ─────────────
  users: {
    label: '使用者帳號', module: 'admin', title: 'name', order: 'id',
    fields: [
      F('username', '登入帳號', 'text', { required: true, unique: true, list: true, search: true }),
      F('name', '姓名', 'text', { required: true, list: true, search: true }),
      F('password', '密碼', 'password', { requiredOnCreate: true, help: '至少 8 碼；編輯時留空表示不變更' }),
      F('perms', '可使用的系統', 'multiselect', { options: Object.entries(MODULES), list: true, span: 3, help: '勾選「權限控管」者為系統管理員，可使用全部功能' }),
      F('enabled', '啟用', 'bool', { default: 1, list: true }),
      F('last_login', '最後登入', 'text', { readonly: true, list: true }),
    ],
  },

  audit_log: {
    label: '操作紀錄', module: 'admin', title: 'action', order: 'id DESC', readonly: true,
    fields: [
      F('at', '時間', 'text', { list: true }),
      F('user', '人員', 'text', { list: true, search: true }),
      F('action', '動作', 'text', { list: true, search: true }),
      F('entity', '對象', 'text', { list: true, search: true }),
      F('entity_id', '編號', 'text', { list: true }),
      F('summary', '內容', 'text', { list: true, search: true }),
    ],
  },

  codes: {
    label: '代碼', module: 'member', title: 'name', order: 'kind, sort, code, id',
    fields: [
      F('kind', '代碼類別', 'select', { options: Object.keys(CODE_KINDS), required: true }),
      F('code', '代碼', 'text', { list: true, search: true }),
      F('name', '名稱', 'text', { required: true, list: true, search: true }),
      F('sort', '排序', 'number', { default: 100, list: true }),
      F('enabled', '啟用', 'bool', { default: 1, list: true }),
    ],
  },
};

for (const [key, e] of Object.entries(entities)) {
  e.key = key;
  e.titleSql = e.titleSql || e.title || 'name';
  e.order = e.order || 'id DESC';
}

module.exports = { entities, CODE_KINDS, MODULES };
