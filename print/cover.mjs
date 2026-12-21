// 產生封面 PDF：第 1 頁＝封面正面（A5）；第 2 頁＝展開圖（封底＋書背＋封面）
// 用法：node cover.mjs [書背寬度mm]      不給寬度時，用內頁頁數估算：每張紙 0.11mm（先跑 build.mjs）
import { launch } from './cdp.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const tocFile = join(HERE, 'out', 'toc.json');
const pages = existsSync(tocFile) ? JSON.parse(readFileSync(tocFile, 'utf8')).pages : 0;
// 書背寬度：頁數 ÷ 2 × 紙厚 0.11mm，取到 0.5mm；印刷廠若給了數字，以印刷廠為準
const SPINE = +(process.argv[2] || (pages ? Math.round(pages / 2 * 0.11 * 2) / 2 : 8));
const OUT = join(HERE, 'out', '物理學的公理化與幾何化-封面.pdf');
const KRAFT = '#c6a57c';    // 牛皮紙色

// 書名、作者取自網站側欄
const src = readFileSync(join(ROOT, 'index.html'), 'utf8');
const title = />([^<]+)<\/a>/.exec(src.slice(src.indexOf('class="sb-title"')))[1].trim();
const author = />([^<]+)<\/a>/.exec(src.slice(src.indexOf('class="sb-author"')))[1].replace(/^作者\s*/, '').trim();
const cut = title.indexOf('的') + 1;
const [zh, ...en] = author.split(' ');
// 書名拆成三行（物理學的／公理化／與幾何化），字放到封面寬度放得下的最大：最長那行左右各留 6mm
const rest = title.slice(cut), and = rest.indexOf('與');
const lines = and > 0 ? [title.slice(0, cut), rest.slice(0, and), rest.slice(and)] : [title.slice(0, cut), rest];
const SIDE = 6;
const TSIZE = (148 - 2 * SIDE) / Math.max(...lines.map(l => l.length));
const front = `<div class="front"><div class="t">${lines.map(l => `<span>${l}</span>`).join('')}</div><div class="a">${zh}　${en.join(' ')}</div></div>`;
const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${title}　封面</title>
<style>
/* 正面：英文 Helvetica Bold（同照片），中文 Hiragino Sans W7；書背：英文 Times New Roman Bold，中文 Hiragino Mincho W6 */
/* 封面與書背同一組字體：宋體-繁 Bold（Songti TC Bold），英文用 Times New Roman Bold */
@font-face { font-family: "CoverLatin"; src: local("TimesNewRomanPS-BoldMT"); unicode-range: U+0020-007E; }
@font-face { font-family: "CoverSong"; src: local("STSongti-TC-Bold"); }
@page one { size: 148mm 210mm; margin: 0; }
@page spread { size: ${148 * 2 + SPINE}mm 210mm; margin: 0; }
html, body { margin: 0; }
* { box-sizing: border-box; }
.sheet { display: flex; height: 210mm; background: ${KRAFT}; color: #111; break-after: page; overflow: hidden; }
.sheet.one { page: one; width: 148mm; }
.sheet.spread { page: spread; width: ${148 * 2 + SPINE}mm; break-after: auto; }
.front, .back { position: relative; width: 148mm; height: 210mm; flex: none; }
.front { font-family: "CoverLatin", "CoverSong", serif; text-align: center; }
.front .t { position: absolute; left: 0; right: 0; top: 15mm; font-size: ${TSIZE.toFixed(2)}mm; line-height: 1.12; }
.front .t span { display: block; white-space: nowrap; }
.front .a { position: absolute; left: 0; right: 0; top: 160mm; font-size: 12.5mm; white-space: nowrap; }
.spine { position: relative; width: ${SPINE}mm; height: 210mm; flex: none; writing-mode: vertical-rl; font-family: "CoverLatin", "CoverSong", serif; line-height: ${SPINE}mm; white-space: nowrap; }
.spine .st { position: absolute; top: 10mm; left: 0; width: ${SPINE}mm; font-size: ${(SPINE * 0.75).toFixed(2)}mm; }
.spine .sa { position: absolute; bottom: 10mm; left: 0; width: ${SPINE}mm; font-size: ${(SPINE * 0.6).toFixed(2)}mm; }
</style></head><body>
<div class="sheet one">${front}</div>
<div class="sheet spread"><div class="back"></div><div class="spine"><div class="st">${title}</div><div class="sa">${zh}　${en.join(' ')}</div></div>${front}</div>
</body></html>`;
const file = join(HERE, 'out', 'cover.html');
writeFileSync(file, html);

const c = await launch({ width: 1200, height: 900 });
await c.send('Page.enable');
const loaded = new Promise(r => c.on(m => { if (m.method === 'Page.loadEventFired') r(); }));
await c.send('Page.navigate', { url: 'file://' + file });
await loaded;
const ok = await c.evaluate(`(async () => { await document.fonts.ready; const out = {}; for (const f of document.fonts) { try { await f.load(); } catch (e) {} out[f.family] = f.status; } return out; })()`);
if (Object.values(ok).some(v => v !== 'loaded')) throw new Error('封面字體沒有載入：' + JSON.stringify(ok));
const r = await c.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, generateTaggedPDF: false });
writeFileSync(OUT, Buffer.from(r.data, 'base64'));
console.log('title', lines.join('／'), TSIZE.toFixed(1) + 'mm', 'pages', pages, 'spine', SPINE, 'mm →', OUT);
c.close();
