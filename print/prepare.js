// 在頁面裡執行：加上書名頁與目錄，並把互動控制整理成紙上看得懂的樣子
(async () => {
  const main = document.querySelector('main');
  const hide = el => el.classList.add('bk-hide');

  // ---- 書名頁：書名與作者取自側欄 ----
  const title = document.querySelector('.sb-title').textContent.trim();          // 物理學的公理化與幾何化
  const author = document.querySelector('.sb-author').textContent.replace(/^作者\s*/, '').trim(); // 古哲明 Jerming Gu
  // 書名分三行，同封面：物理學的／公理化／與幾何化
  const cut = title.indexOf('的') + 1, rest = title.slice(cut), and = rest.indexOf('與');
  const lines = and > 0 ? [title.slice(0, cut), rest.slice(0, and), rest.slice(and)] : [title.slice(0, cut), rest];
  const front = document.createElement('section');
  front.className = 'bk-title';
  const bt = document.createElement('div'); bt.className = 'bk-t';
  for (const l of lines) { const sp = document.createElement('span'); sp.textContent = l; bt.appendChild(sp); }
  const ba = document.createElement('div'); ba.className = 'bk-a'; ba.textContent = author.replace(' ', '　');
  front.append(bt, ba);

  const blank = document.createElement('div');
  blank.className = 'bk-blank';

  // ---- 目錄：照側欄選單（menu）的內容與順序 ----
  const toc = document.createElement('section');
  toc.className = 'bk-toc';
  const h = document.createElement('h1'); h.textContent = '目錄'; toc.appendChild(h);
  const row = (text, href, cls) => {
    const r = document.createElement(href ? 'a' : 'div');
    r.className = 'bk-row ' + cls;
    if (href) r.setAttribute('href', href);
    const t = document.createElement('span'); t.className = 't'; t.textContent = text; r.appendChild(t);
    if (href) {
      const d = document.createElement('span'); d.className = 'dots'; r.appendChild(d);
      const p = document.createElement('span'); p.className = 'p'; p.dataset.for = href.slice(1); p.textContent = '000'; r.appendChild(p);
    }
    toc.appendChild(r);
  };
  for (const li of document.querySelectorAll('ol.sb-parts > li')) {
    if (li.classList.contains('pending')) { row(li.textContent.trim(), null, 'part pending'); continue; }
    const a = li.querySelector(':scope > a');
    const secs = li.querySelectorAll('ol.sb-secs a');
    row(a.textContent.trim(), a.getAttribute('href'), secs.length ? 'part' : 'part about');
    for (const s of secs) row(s.textContent.trim(), s.getAttribute('href'), 'sec');
  }
  main.prepend(front, blank, toc);

  // 書名頁的字體（本機字體）要確實載入
  const faces = [...document.fonts].filter(f => /^"?Cover/.test(f.family));
  for (const f of faces) { try { await f.load(); } catch (e) {} }
  const coverFonts = faces.map(f => f.family + ':' + f.status).join(' ');

  // ---- 互動控制 ----
  for (const ctl of main.querySelectorAll('.fig-ctl')) {
    for (const r of ctl.querySelectorAll('.row')) {
      if (r.querySelector(':scope > button')) { hide(r); continue; }           // 播放鍵＋時間軸
      for (const lab of r.querySelectorAll(':scope > label')) {
        const cb = lab.querySelector('input[type=checkbox]');
        if (cb) { hide(lab); continue; }                                        // 勾選框是螢幕上的開關，紙上不印
        if (/播放速度|箭頭比例/.test(lab.textContent)) { hide(lab); continue; }  // 只對動畫有意義
        const sel = lab.querySelector('select');
        if (sel) { const s = document.createElement('span'); s.textContent = sel.selectedOptions[0].textContent; sel.after(s); hide(sel); }
      }
      if (![...r.children].some(k => !k.classList.contains('bk-hide'))) hide(r);
    }
    if (![...ctl.querySelectorAll('.row')].some(r => !r.classList.contains('bk-hide'))) hide(ctl);
  }
  // 「拖曳可旋轉視角」之類的操作提示
  for (const el of main.querySelectorAll('figure span, figure small, figure div')) {
    if (el.children.length === 0 && /^拖曳可旋轉視角/.test(el.textContent.trim())) hide(el);
  }
  // ---- 行內算式和緊跟著的標點不可以被換行拆開（否則一行會以逗號開頭） ----
  let glue = 0;
  for (const mj of main.querySelectorAll('mjx-container:not([display="true"])')) {
    if (mj.closest('svg, .bk-toc')) continue;
    let node = mj;
    while (!node.nextSibling && node.parentElement && /^(STRONG|B|EM|I|SPAN|A)$/.test(node.parentElement.tagName)) node = node.parentElement;
    const n = node.nextSibling;
    if (!n || n.nodeType !== 3 || !/^[，。、；：！？）」』〉》】,.;:!?)]/.test(n.data)) continue;
    const w = document.createElement('span'); w.style.whiteSpace = 'nowrap';
    node.before(w); w.append(node, document.createTextNode(n.data[0])); n.data = n.data.slice(1); glue++;
  }

  // ---- 很高的多行算式：拆成一行一塊，才能在行與行之間分頁（否則整塊移到下一頁，上一頁留下大片空白） ----
  // 每一塊是原算式的複本、只留一行，欄寬照原本量到的定死。每一塊和原算式一樣是捲動容器（overflow），
  // Chrome 列印時不會切進它裡面，行內的基線對齊才保得住（可分割的表格，列印時同一行的各格會變成靠上對齊）。
  // 每一塊上下各帶原本的留白，相鄰兩塊用負的上邊界疊掉，總高度和原本一樣。
  // 只處理「整條算式就是一張對齊表」的情況；拆完若任何一格的位置、大小和原本差超過 1px 就不拆。
  let brk = 0, brkTried = 0, brkDev = 0;
  const ROWS = ':scope > mjx-math > mjx-mtable > mjx-table > mjx-itable > mjx-mtr';
  for (const c of [...main.querySelectorAll('mjx-container[display="true"]')]) {
    const m = c.firstElementChild;
    if (!m || m.tagName !== 'MJX-MATH' || m.children.length !== 1 || m.firstElementChild.tagName !== 'MJX-MTABLE') continue;
    if (c.querySelector('mjx-labels, mjx-mlabeledtr') || c.closest('svg, table, .box')) continue;
    if (c.getBoundingClientRect().height < 240) continue;
    const rows = [...c.querySelectorAll(ROWS)];
    if (rows.length < 4 || rows.some(r => r.children.length !== rows[0].children.length)) continue;
    brkTried++;
    const box = e => e.getBoundingClientRect();
    const o = box(c);
    const ref = rows.map(r => { const b = box(r); return { h: b.height, x: b.left - o.left, cells: [...r.children].map(td => { const t = box(td); return [t.left - b.left, t.width]; }) }; });
    const widths = [...rows[0].children].map(td => getComputedStyle(td).width);
    const cst = getComputedStyle(c), pad = parseFloat(cst.paddingTop) + parseFloat(cst.paddingBottom);
    const parts = rows.map((_, i) => {
      const k = c.cloneNode(true);
      k.querySelectorAll(ROWS).forEach((r, j) => { if (j !== i) r.style.display = 'none'; else [...r.children].forEach((td, x) => { td.style.width = widths[x]; td.style.minWidth = widths[x]; }); });
      k.classList.add('bk-part'); if (i === 0) k.classList.add('bk-first'); if (i === rows.length - 1) k.classList.add('bk-last');
      if (i > 0) k.style.setProperty('margin-top', -pad + 'px', 'important');
      return k;
    });
    c.before(...parts); c.classList.add('bk-hide');
    let dev = 0;
    parts.forEach((k, i) => {
      const r = k.querySelectorAll(ROWS)[i], b = box(r), kb = box(k);
      dev = Math.max(dev, Math.abs(b.height - ref[i].h), Math.abs(b.left - kb.left - ref[i].x));
      [...r.children].forEach((td, x) => { const t = box(td); dev = Math.max(dev, Math.abs(t.left - b.left - ref[i].cells[x][0]), Math.abs(t.width - ref[i].cells[x][1])); });
    });
    dev = Math.max(dev, Math.abs(box(parts[parts.length - 1]).bottom - box(parts[0]).top - o.height));   // 從第一塊頂到最後一塊底，要和原本一樣高
    brkDev = Math.max(brkDev, dev);
    if (dev > 1) { parts.forEach(k => k.remove()); c.classList.remove('bk-hide'); } else brk++;
  }

  // ---- 1.9 的第二個三角形：靜止畫面是「壓扁到 E 與 pc 幾乎平行」的結局，只用到畫布的下半；紙上把上下的空白裁掉 ----
  const crop = [];
  for (const id of ['tm']) {
    const svg = document.getElementById(id);
    if (!svg || !svg.viewBox || !svg.viewBox.baseVal.height) continue;
    const R = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, vx = vb.x, vy = vb.y, vw = vb.width, vh = vb.height, k = vh / R.height;
    let top = Infinity, bot = -Infinity;
    for (const el of svg.querySelectorAll('polygon, polyline, line, path, circle, ellipse, rect, text, foreignObject')) {
      if (el.closest('defs, mask, clipPath')) continue;
      let off = false;
      for (let a = el; a && a !== svg; a = a.parentElement) { const st = getComputedStyle(a); if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) off = true; }
      const b = el.getBoundingClientRect();
      if (off || (!b.width && !b.height)) continue;
      top = Math.min(top, b.top); bot = Math.max(bot, b.bottom);
    }
    if (top === Infinity) continue;
    const pad = 10, y0 = Math.max(vy, vy + (top - R.top - pad) * k), y1 = Math.min(vy + vh, vy + (bot - R.top + pad) * k);
    if (y1 - y0 < vh * 0.85) { svg.setAttribute('viewBox', [vx, +y0.toFixed(1), vw, +(y1 - y0).toFixed(1)].join(' ')); crop.push(id + ' ' + Math.round(R.height) + '→' + Math.round(svg.getBoundingClientRect().height) + 'px'); }
  }

  // ---- 把會動的東西停在固定的一格 ----
  // SVG 內建動畫：紙上只能印一格。每張圖停在「該出現的都出現了」的那一刻（秒），
  // 是把每張圖在一個週期內的 12 個時刻逐一看過後挑的；表上沒有的圖停在最長週期的 40% 處。
  // 順序＝圖在書裡出現的順序（1.2 光鐘、1.6×2、1.7×2、2.1 Doppler、2.2×2、2.3×2、3.1×2、3.2×3、3.3×3、3.4×2、3.5×4、3.6、3.7、3.8×2）
  const SMIL_T = [1.08, 1.5, 1.5, 1.5, 1.5, 2.5, 4.8, 19.75, 19.75, 4.4, 4, 8.4, 7, 9.6, 3, 4, 4, 4.6687, 4, 0.067, 0.56, 1.8, 2.4, 2.4, 3, 2.5, 3.6, 2.5];
  let smil = 0;
  for (const svg of main.querySelectorAll('svg')) {
    if (svg.ownerSVGElement || svg.closest('.fig-ctl')) continue;
    const an = svg.querySelectorAll('animate, animateTransform, animateMotion, set');
    if (!an.length) continue;
    let d = 0; an.forEach(a => { const v = parseFloat(a.getAttribute('dur')); if (v > d) d = v; });
    svg.pauseAnimations(); svg.setCurrentTime(smil < SMIL_T.length ? SMIL_T[smil] : (d ? d * 0.4 : 1)); smil++;
  }
  // 影片：停在 40% 處
  for (const v of main.querySelectorAll('video')) {
    v.pause();
    if (v.duration) { await new Promise(r => { v.addEventListener('seeked', r, { once: true }); v.currentTime = v.duration * 0.4; setTimeout(r, 3000); }); }
  }
  // 動圖（GIF）：紙上只能印一格，第一格書還合著；換成翻到一半、立體頁面彈出來的那一格
  const GIF_FRAME = { 'popup3DFlipBook.gif': 270 };
  const gif = [];
  for (const im of main.querySelectorAll('img[src$=".gif"]')) {
    const name = im.getAttribute('src').split('/').pop();
    try {
      const buf = await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('GET', im.src); x.responseType = 'arraybuffer'; x.onload = () => ok(x.response); x.onerror = () => no(new Error('讀不到 ' + name)); x.send(); });
      const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
      await dec.tracks.ready;
      const n = dec.tracks.selectedTrack.frameCount;
      const k = Math.min(n - 1, name in GIF_FRAME ? GIF_FRAME[name] : Math.round((n - 1) * 0.6));
      const { image } = await dec.decode({ frameIndex: k });
      const cv = document.createElement('canvas'); cv.width = image.displayWidth; cv.height = image.displayHeight;
      cv.getContext('2d').drawImage(image, 0, 0); image.close();
      im.loading = 'eager'; im.src = cv.toDataURL('image/jpeg', 0.92);
      await im.decode();
      gif.push(name + ' ' + k + '/' + n);
    } catch (e) { gif.push(name + ' 失敗：' + e.message); }
  }
  // ---- 3D 圖（three.js）：畫出指定的時刻，再換成圖片（直接列印會褪色，而且每次停的時刻不一樣） ----
  const H3 = window.__helix3d || {};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const freeze = async (cv, dark) => {
    const b = cv.getBoundingClientRect(), img = new Image();
    img.src = cv.toDataURL('image/png');
    try { await img.decode(); } catch (e) {}
    img.className = cv.className;
    img.style.cssText = 'display:block;margin:0 auto;border-radius:6px;width:' + b.width + 'px;height:' + b.height + 'px;' + (dark ? 'background:#1e1f22;' : '');
    cv.after(img); hide(cv);
  };
  // 這五張大圖上的字是為深色頁面設計的（近白色），紙上給它們和網站深色主題一樣的底色，字才看得見。
  // 時刻（秒）：選每張圖把結論畫出來的那一刻
  const T3 = [['unify3d', 'unify', 2.0], ['shapes3d', 'shapes', 0.9], ['order3d', 'order', 5.6], ['squash3d', 'squash', 15], ['eleven3d', 'eleven', 1]];
  let gl = 0;
  for (const [id, key, t] of T3) {
    const fig = document.getElementById(id), h = H3[key], cv = fig && fig.querySelector('canvas');
    if (!cv || !h) continue;
    cv.scrollIntoView({ block: 'center' }); await sleep(500);
    h.renderOnce(t);
    await freeze(cv, true); gl++;
  }
  // 14 張小圖（弦與駐波）：振動都是 cos(ωt)，t = 0 是振幅最大的那一刻
  let modes = 0;
  if (H3.modes) {
    H3.modes.renderOnce(0);
    for (const it of H3.modes.items) { await freeze(it.cv, false); modes++; }
  }
  // 其餘的 WebGL 畫布（若有）：捲到畫面內讓它畫出來，再換成圖片
  for (const cv of main.querySelectorAll('canvas:not(.bk-hide)')) {
    if (cv.getContext('2d')) continue;
    cv.scrollIntoView({ block: 'center' }); await sleep(1800);
    await freeze(cv, false); gl++;
  }
  // 2D 畫布：捲到畫面內讓它畫一格
  for (const cv of main.querySelectorAll('canvas:not(.bk-hide)')) { cv.scrollIntoView({ block: 'center' }); await sleep(250); }
  scrollTo(0, 0);
  await document.fonts.ready;
  return { smil, gl, modes, gif, crop, glue, brk, brkTried, brkDev: +brkDev.toFixed(2), rows: toc.querySelectorAll('.bk-row').length, coverFonts };
})()
