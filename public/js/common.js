'use strict';
// 前台與後台共用的小工具
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(method, url, body) {
  const opt = { method, headers: { 'X-Requested-With': 'tpma' }, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(url, opt);
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error((data && data.error) || '系統發生錯誤'); e.status = r.status; throw e; }
  return data;
}

// 西元日期字串 → 民國年顯示（115/12/14）
function roc(s, withTime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s || '');
  if (!m) return s || '';
  return `${m[1] - 1911}/${m[2]}/${m[3]}` + (withTime && m[4] ? ` ${m[4]}:${m[5]}` : '');
}
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const rocYear = () => new Date().getFullYear() - 1911;
const qs = obj => Object.entries(obj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const fileLabel = p => decodeURIComponent(String(p || '').split('/').pop()).replace(/^[0-9a-f]{16}-/, '');
const fileLink = (p, text) => (p ? `<a class="file-link" href="${esc(encodeURI(p))}" target="_blank" rel="noopener">${esc(text || fileLabel(p))}</a>` : '');
// 純文字內容 → 段落；「## 」開頭的行顯示為小標題
function richText(s) {
  return String(s || '').split(/\n{2,}/).map(block => {
    const t = block.trim();
    if (!t) return '';
    if (t.startsWith('## ')) { const [h, ...rest] = t.split('\n'); return `<h3>${esc(h.slice(3))}</h3>` + (rest.length ? `<p>${esc(rest.join('\n')).replace(/\n/g, '<br>')}</p>` : ''); }
    return `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

function toast(msg, type) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'toast ' + (type || 'ok');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), type === 'err' ? 5000 : 2600);
}

// modal({ title, body(html), buttons: [{ label, cls, onClick(close, el) }], wide })
function modal({ title, body, buttons = [], wide }) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="dialog${wide ? ' wide' : ''}" role="dialog" aria-modal="true"><div class="dialog-head"><h3>${esc(title)}</h3><button type="button" class="x" aria-label="關閉">×</button></div><div class="dialog-body">${body}</div><div class="dialog-foot"></div></div>`;
  const close = () => ov.remove();
  $('.x', ov).addEventListener('click', close);
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  const foot = $('.dialog-foot', ov);
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn ' + (b.cls || ''); btn.textContent = b.label;
    btn.addEventListener('click', async () => {
      if (!b.onClick) return close();
      btn.disabled = true;
      try { await b.onClick(close, ov); } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; }
    });
    foot.appendChild(btn);
  }
  if (!buttons.length) foot.remove();
  document.body.appendChild(ov);
  const first = $('input:not([type=hidden]), select, textarea', ov);
  if (first) first.focus();
  return { el: ov, close };
}
const confirmBox = (msg, okLabel = '確定') => new Promise(resolve => {
  modal({ title: '請確認', body: `<p>${esc(msg)}</p>`, buttons: [{ label: '取消', onClick: c => { c(); resolve(false); } }, { label: okLabel, cls: 'primary', onClick: c => { c(); resolve(true); } }] });
});

function downloadCsv(filename, columns, rows) {
  const cell = v => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const text = '﻿' + [columns.map(c => cell(c[1])).join(','), ...rows.map(r => columns.map(c => cell(r[c[0]])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 目前路由：#/path?a=1 → { path: ['path'], query: { a: '1' } }
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, q = ''] = h.split('?');
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(q)) };
}
