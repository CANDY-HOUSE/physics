// 把 Chrome 分段印出的 PDF 依序接成一個檔：物件原封不動搬過去，只改編號。
// 只處理 Chrome（Skia）產生的那種結構：傳統 xref 表、沒有物件串流。
export function mergePdfs(bufs, meta = {}) {
  const out = []; let pos = 0; const offsets = [];
  const push = x => { const b = typeof x === 'string' ? Buffer.from(x, 'latin1') : x; out.push(b); pos += b.length; };
  push('%PDF-1.4\n%\xd3\xeb\xe9\xe1\n');
  const CATALOG = 1, PAGES = 2, DESTS = 3, INFO = 4;
  let next = 5;
  const kids = []; let count = 0; const dests = new Map();

  for (const buf of bufs) {
    const s = buf.toString('latin1');
    const sx = +/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-80))[1];
    const tr = s.indexOf('trailer', sx);
    const objs = []; let id = 0;
    for (const line of s.slice(sx, tr).split(/\r?\n/)) {
      const sub = /^(\d+) (\d+)\s*$/.exec(line); if (sub) { id = +sub[1]; continue; }
      const ent = /^(\d{10}) (\d{5}) ([nf])/.exec(line); if (ent) { if (ent[3] === 'n') objs.push({ id, off: +ent[1] }); id++; }
    }
    const trailer = s.slice(tr);
    const rootId = +/\/Root (\d+) 0 R/.exec(trailer)[1];
    const infoId = +(/\/Info (\d+) 0 R/.exec(trailer) || [0, -1])[1];
    const base = next; next += Math.max(...objs.map(o => o.id)) + 1;
    const renum = t => t.replace(/^(\d+) 0 obj/, (_, n) => `${base + +n} 0 obj`).replace(/(\d+) 0 R/g, (_, n) => `${base + +n} 0 R`);
    const sorted = [...objs].sort((a, b) => a.off - b.off);
    sorted.forEach((o, i) => { o.end = i + 1 < sorted.length ? sorted[i + 1].off : sx; });
    const cat = s.slice(objs.find(o => o.id === rootId).off, objs.find(o => o.id === rootId).end);
    const pagesId = +/\/Pages (\d+) 0 R/.exec(cat)[1];
    const destsId = +(/\/Dests (\d+) 0 R/.exec(cat) || [0, -1])[1];
    for (const o of sorted) {
      if (o.id === rootId || o.id === infoId) continue;
      const t = s.slice(o.off, o.end);
      const m = /^\d+ 0 obj\s*<<[\s\S]*?>>\s*stream\r?\n/.exec(t);   // 有資料串流的物件：只改前面的字典
      let head = renum(m ? m[0] : t);
      if (o.id === destsId) {
        for (const d of head.matchAll(/\/([^\s\[\]<>\/()]+) (\[\d+ 0 R[^\]]*\])/g)) if (!dests.has(d[1])) dests.set(d[1], d[2]);
        continue;
      }
      if (o.id === pagesId) {
        count += +/\/Count (\d+)/.exec(head)[1];
        kids.push(base + o.id);
        head = head.replace('<<', `<</Parent ${PAGES} 0 R\n`);
      }
      offsets[base + o.id] = pos;
      push(head);
      if (m) push(buf.subarray(o.off + m[0].length, o.end));
    }
  }

  const hex = str => '<FEFF' + [...str].map(ch => { const c = ch.codePointAt(0); if (c > 0xffff) { const v = c - 0x10000; return (0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16); } return c.toString(16).padStart(4, '0'); }).join('').toUpperCase() + '>';
  offsets[DESTS] = pos; push(`${DESTS} 0 obj\n<<${[...dests].map(([k, v]) => `/${k} ${v}`).join('\n')}>>\nendobj\n`);
  offsets[PAGES] = pos; push(`${PAGES} 0 obj\n<</Type /Pages\n/Count ${count}\n/Kids [${kids.map(k => k + ' 0 R').join(' ')}]>>\nendobj\n`);
  offsets[CATALOG] = pos; push(`${CATALOG} 0 obj\n<</Type /Catalog\n/Pages ${PAGES} 0 R\n/Dests ${DESTS} 0 R>>\nendobj\n`);
  offsets[INFO] = pos; push(`${INFO} 0 obj\n<<${meta.title ? `/Title ${hex(meta.title)}\n` : ''}${meta.author ? `/Author ${hex(meta.author)}\n` : ''}/Producer (Skia/PDF)>>\nendobj\n`);
  const xref = pos;
  let table = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let i = 1; i < next; i++) table += offsets[i] === undefined ? '0000000000 65535 f \n' : `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<</Size ${next}\n/Root ${CATALOG} 0 R\n/Info ${INFO} 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return { pdf: Buffer.concat(out), pages: count };
}
