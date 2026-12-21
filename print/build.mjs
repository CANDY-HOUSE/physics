// 產生《物理學的公理化與幾何化》繁體中文版 A5 內頁 PDF
// 用法：node build.mjs [輸出檔名]
import { launch } from './cdp.mjs';
import { mergePdfs } from './merge.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const OUT = process.argv[2] || join(HERE, 'out', '物理學的公理化與幾何化-A5-內頁.pdf');
const SCALE = 12 / 17;   // 內文 17px → 12px（9pt）；版面以 685px 寬排好，再縮成 128mm 的版心
const VIEW_W = 685;
const RANGE = 35;       // Chrome 一次印太多頁會失敗，分段印再合併

const css = readFileSync(join(HERE, 'print.css'), 'utf8') + (process.env.EXTRA_CSS || '');
const prepare = readFileSync(join(HERE, 'prepare.js'), 'utf8');
const c = await launch({ width: VIEW_W, height: 900 });
await c.send('Page.enable'); await c.send('Runtime.enable');
c.on(m => { if (m.method === 'Runtime.exceptionThrown') console.error('PAGE EXCEPTION', m.params.exceptionDetails.exception?.description?.slice(0, 300)); });
// 淺色主題；「減少動態」讓每張動畫圖停在作者為它設計的靜止畫面
await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
await c.send('Emulation.setDeviceMetricsOverride', { width: VIEW_W, height: 900, deviceScaleFactor: 2, mobile: false });
// 樣式在文件一開始就放進去，讓頁面上的 JS 以紙本的版心寬度計算圖的大小
await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const add = () => { const s = document.createElement('style'); s.id = 'book-print-css'; s.textContent = ${JSON.stringify(css)}; (document.head || document.documentElement).appendChild(s); };
  if (document.head) add(); else new MutationObserver((_, o) => { if (document.head) { o.disconnect(); add(); } }).observe(document, { childList: true, subtree: true });
  // WebGL 畫布保留畫面，之後才能轉成圖片（直接列印會褪色）
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) { if (/webgl/.test(type)) attrs = Object.assign({}, attrs, { preserveDrawingBuffer: true }); return gc.call(this, type, attrs); };
})()` });
const loaded = new Promise(r => c.on(m => { if (m.method === 'Page.loadEventFired') r(); }));
await c.send('Page.navigate', { url: 'file://' + join(ROOT, 'index.html') });
await loaded;
const settle = `(async () => { await document.fonts.ready; if (window.MathJax && MathJax.startup) await MathJax.startup.promise; await new Promise(r => setTimeout(r, 2500)); await document.fonts.ready; })()`;
await c.evaluate(settle);
console.log('prepare', JSON.stringify(await c.evaluate(prepare)));
await c.evaluate(settle);

async function printOnce(pageRanges) {
  const r = await c.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, scale: SCALE, pageRanges, generateTaggedPDF: false, transferMode: 'ReturnAsStream' });
  const chunks = [];
  for (;;) {
    const x = await c.send('IO.read', { handle: r.stream, size: 1 << 20 });
    chunks.push(Buffer.from(x.data, x.base64Encoded ? 'base64' : 'utf8'));
    if (x.eof) break;
  }
  await c.send('IO.close', { handle: r.stream });
  return Buffer.concat(chunks);
}

// 讀出 PDF 裡每一頁的物件編號（依頁序）與具名目的地（標題 id → 第幾頁）
function inspect(buf) {
  const s = buf.toString('latin1');
  const idx = new Map();
  for (const m of s.matchAll(/(?:^|[\r\n])(\d+) 0 obj\b/g)) idx.set(+m[1], m.index);
  const body = id => { const at = idx.get(id); if (at === undefined) return ''; return s.slice(at, s.indexOf('endobj', at)); };
  const cat = s.lastIndexOf('/Type /Catalog');
  const catBody = s.slice(s.lastIndexOf(' 0 obj', cat), s.indexOf('endobj', cat));
  const pagesId = +/\/Pages (\d+) 0 R/.exec(catBody)[1];
  const order = [];
  const walk = id => {
    const b = body(id);
    if (/\/Type \/Pages\b/.test(b)) { for (const k of /\/Kids \[([^\]]*)\]/.exec(b)[1].matchAll(/(\d+) 0 R/g)) walk(+k[1]); }
    else order.push(id);
  };
  walk(pagesId);
  const dests = {};
  const dm = /\/Dests (\d+) 0 R/.exec(catBody);
  if (dm) for (const m of body(+dm[1]).matchAll(/\/([^\s\[\]<>\/()]+) \[(\d+) 0 R/g)) dests[m[1]] = order.indexOf(+m[2]) + 1;
  return { pages: order.length, dests };
}

async function printAll() {
  const parts = []; const dests = {}; let start = 1;
  for (;;) {
    let buf = null, err = null;
    for (let attempt = 0; attempt < 5 && !buf; attempt++) {
      try { buf = await printOnce(`${start}-${start + RANGE - 1}`); }
      catch (e) { err = e; if (/exceeds page count/.test(e.message)) break; }
    }
    if (!buf) { if (err && /exceeds page count/.test(err.message)) break; throw err; }
    const info = inspect(buf);
    for (const [k, v] of Object.entries(info.dests)) if (v > 0) dests[k] = start + v - 1;
    parts.push(buf);
    if (info.pages < RANGE) { start += info.pages; break; }
    start += RANGE;
  }
  return { parts, dests, pages: start - 1 };
}

const ids = await c.evaluate(`[...document.querySelectorAll('.bk-toc .p')].map(p => p.dataset.for)`);
const partIds = ids.filter(id => /^part-/.test(id));
const fill = d => c.evaluate(`(() => { const d = ${JSON.stringify(d)}; for (const p of document.querySelectorAll('.bk-toc .p')) p.textContent = d[p.dataset.for] ?? ''; })()`);

let r = await printAll();
console.log('pass 1 pages', r.pages, JSON.stringify(r.dests));
for (const id of ids) if (!r.dests[id]) throw new Error('目錄項目找不到頁碼：' + id);
// 每一部都從右頁（奇數頁）開始：落在偶數頁的，前面補一張空白頁
let shift = 0; const need = [];
for (const id of partIds) { if ((r.dests[id] + shift) % 2 === 0) { need.push(id); shift++; } }
if (need.length) await c.evaluate(`(() => { for (const id of ${JSON.stringify(need)}) { const b = document.createElement('div'); b.className = 'bk-blank'; document.getElementById(id).before(b); } })()`);
// 填頁碼後再印；印出來的頁碼要和填進去的一致才算完成
let last = null;
for (let pass = 2; pass <= 5; pass++) {
  if (pass > 2 || need.length) r = await printAll();
  const now = JSON.stringify(ids.map(id => r.dests[id]));
  console.log('pass', pass, 'pages', r.pages, now);
  if (now === last) break;
  await fill(r.dests); last = now;
  if (pass === 5) throw new Error('頁碼沒有收斂');
}
const bad = partIds.filter(id => r.dests[id] % 2 === 0);
if (bad.length) throw new Error('沒有從右頁開始：' + bad.join(', '));

const meta = await c.evaluate(`({ title: document.querySelector('.sb-title').textContent.trim(), author: document.querySelector('.sb-author').textContent.replace(/^作者\\s*/, '').trim() })`);
const merged = mergePdfs(r.parts, meta);
if (merged.pages !== r.pages) throw new Error(`合併後頁數不對：${merged.pages} ≠ ${r.pages}`);
writeFileSync(OUT, merged.pdf);
console.log('parts MB', r.parts.map(b => (b.length / 1e6).toFixed(1)).join(' + '), '→', (merged.pdf.length / 1e6).toFixed(1));
writeFileSync(join(HERE, 'out', 'toc.json'), JSON.stringify({ pages: r.pages, dests: r.dests }, null, 1));
console.log('wrote', OUT);
c.close();
