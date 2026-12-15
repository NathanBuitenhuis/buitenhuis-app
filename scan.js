/* Papieren opnames scannen (alleen kantoor).
 * Tussenoplossing voor de stapel papieren opnames: foto maken, bijsnijden, recht trekken,
 * scan-look, en per opname naar de server (actie 'scan', apps-script/Scan.gs).
 * Staat los van het digitale Opname-scherm, zodat het later makkelijk weg kan
 * (dit bestand, Scan.gs, het scherm in index.html en een paar regels in app.js). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH;
  const esc = (s) => BH().esc(s);
  const MAX_ZIJDE = 1800;     // lange kant van een gescande pagina
  const KWALITEIT = 0.75;     // JPEG
  const PER_VERZOEK = 4;      // pagina's per verzoek naar Apps Script
  const MAX_PDF = 15 * 1024 * 1024;

  let stapel = [];            // [{ id, paginas: [{ data, w, h } | { pdf, naam }], wo: {id,nr,klant}|null, notitie }]
  let doelKaart = null;       // kaartje waar de volgende pagina bij komt
  let lijst = null;           // gescande opnames van de server
  let open_ = {};             // welke scans staan open om na te kijken
  let zeker_ = {};            // eerste tik op "verwijderen" gehad
  let bezig_ = {};            // scan wordt opnieuw uitgelezen
  let bezig = false;

  /* ---------- concept bewaren in IndexedDB (localStorage is te klein voor foto's) ---------- */
  let dbBelofte = null;
  function db() {
    if (!dbBelofte) dbBelofte = new Promise((ok, nee) => {
      if (!window.indexedDB) { nee(new Error('geen IndexedDB')); return; }
      const r = indexedDB.open('bh_scan', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('concept');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => nee(r.error);
    });
    return dbBelofte;
  }
  async function bewaar() {
    try {
      const d = await db();
      await new Promise((ok, nee) => { const t = d.transaction('concept', 'readwrite'); t.objectStore('concept').put(stapel, 'stapel'); t.oncomplete = ok; t.onerror = () => nee(t.error); });
    } catch (e) { BH().toast('Concept bewaren lukte niet (geheugen vol?)'); }
  }
  async function laadConcept() {
    try {
      const d = await db();
      const v = await new Promise((ok, nee) => { const r = d.transaction('concept').objectStore('concept').get('stapel'); r.onsuccess = () => ok(r.result); r.onerror = () => nee(r.error); });
      if (Array.isArray(v)) stapel = v;
    } catch (e) { /* niets */ }
  }

  function nieuwId() { return 'SC-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function nieuweKaart() { const k = { id: nieuwId(), paginas: [], wo: null, notitie: '' }; stapel.push(k); return k; }
  function heeftPdf(k) { return k.paginas.some((p) => p.pdf); }

  /* ---------- scherm ---------- */
  let gestart = false;
  async function open() {
    if (!gestart) { gestart = true; await laadConcept(); }
    if (!stapel.length) nieuweKaart();
    teken();
    laadLijst();
    laadSync();
  }

  /* ---------- nu syncen (de iMac op kantoor pakt het op) ---------- */
  function tekenSync(st) {
    if (!st) return;
    let t = 'Gaat vanzelf op werkdagen om 10:00 en 15:00.';
    if (st.gevraagd) t = 'Sync gevraagd om ' + st.gevraagd + '. ' + (st.online ? 'De iMac op kantoor pakt het binnen een minuut op.' : 'Wacht op de iMac op kantoor (staat die aan, met het sync-tabblad open?).');
    else if (st.online) t = 'De iMac op kantoor staat klaar' + (st.laatste ? ', laatste sync ' + st.laatste : '') + '.';
    else t += st.laatste ? ' Laatste sync: ' + st.laatste + '.' : '';
    if (!st.online && !st.gevraagd) t += ' Let op: de iMac op kantoor doet nu niets' + (st.gezien ? ' (laatst gezien ' + st.gezien + ')' : '') + '. Is Bouwmakers daar nog ingelogd en staat het sync-tabblad open?';
    $('scSyncTekst').textContent = t;
  }
  async function laadSync() {
    const r = await BH().api(BH().metSleutel({ actie: 'syncStatus' }), true);
    if (r && r.ok) tekenSync(r.sync);
  }
  async function syncNu() {
    const r = await BH().api(BH().metSleutel({ actie: 'syncNu' }));
    if (!r || !r.ok) { BH().toast(serverFout(r)); return; }
    tekenSync(r.sync);
    BH().toast(r.sync && !r.sync.online
      ? 'Sync gevraagd, maar de iMac reageert nu niet (Bouwmakers uitgelogd of tabblad dicht?). Hij doet het zodra hij weer draait.'
      : 'Sync gevraagd. De iMac op kantoor pakt het binnen een minuut op.');
    // na een minuut of twee de lijst verversen
    setTimeout(() => { laadLijst(); laadSync(); }, 75000);
    setTimeout(() => { laadLijst(); laadSync(); }, 150000);
  }

  function woLabel(w) { return w ? (w.nr || '') + (w.klant ? ' · ' + w.klant : '') : ''; }
  function teken() {
    $('scStapel').innerHTML = stapel.map((k, ki) => {
      const pag = k.paginas.map((p, pi) => '<div class="scpag">' +
        (p.pdf ? '<div class="scpdf">📄<span>' + esc(p.naam || 'pdf') + '</span></div>' : '<img src="' + p.data + '" alt="pagina ' + (pi + 1) + '">') +
        '<div class="scpagnr">' + (pi + 1) + '</div><div class="scpagknop">' +
        (p.pdf ? '' : '<button data-act="draai" data-k="' + ki + '" data-p="' + pi + '" aria-label="Draaien">↻</button>') +
        (pi > 0 ? '<button data-act="links" data-k="' + ki + '" data-p="' + pi + '" aria-label="Naar voren">←</button>' : '') +
        '<button data-act="weg" data-k="' + ki + '" data-p="' + pi + '" aria-label="Verwijderen">✕</button></div></div>').join('');
      return '<section class="blok sckaart"><h2>Opname ' + (ki + 1) + (stapel.length > 1 ? '<button class="tekstknop scwegkaart" data-act="wegkaart" data-k="' + ki + '">Weg</button>' : '') + '</h2>' +
        '<div class="scpags">' + (pag || '<div class="leeg">Nog geen pagina\'s.</div>') + '</div>' +
        (heeftPdf(k) ? '' : '<div class="keus2"><button class="keusknop klein" data-act="camera" data-k="' + ki + '"><span>📷</span>Pagina toevoegen</button>' +
          '<button class="keusknop klein" data-act="bestand" data-k="' + ki + '"><span>📁</span>Uit bestand</button></div>') +
        '<details class="scmeer"' + (k.wo || k.notitie ? ' open' : '') + '><summary>Werkorder of notitie <span class="zacht">(mag leeg)</span></summary>' +
        '<div class="scwo">' + (k.wo ? '<div class="opgekozen">' + esc(woLabel(k.wo)) + ' <button class="tekstknop" data-act="wowis" data-k="' + ki + '">wijzig</button></div>' :
          '<input class="zoek" type="search" data-woz="' + ki + '" placeholder="Zoek W-nummer, klant of adres"><div class="keuzes" data-wol="' + ki + '"></div>') + '</div>' +
        '<label>Notitie<input data-not="' + ki + '" value="' + esc(k.notitie) + '" placeholder="Bijv. spoed of klant belt terug"></label></details>' +
        '</section>';
    }).join('');
    const n = stapel.filter((k) => k.paginas.length).length;
    $('scVerstuur').textContent = n > 1 ? 'Alles versturen (' + n + ' opnames)' : 'Versturen';
    $('scVerstuur').disabled = !n || bezig;
  }

  function zoekWo(ki, q) {
    q = String(q || '').trim().toLowerCase();
    const el = document.querySelector('[data-wol="' + ki + '"]');
    if (!el) return;
    if (q.length < 2) { el.innerHTML = ''; return; }
    const kaal = q.replace(/^w-?0*/, '');
    const ws = (BH().data().werkorders || []).filter((w) => (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(kaal) >= 0).slice(0, 8);
    el.innerHTML = ws.map((w) => '<button class="kaart" data-act="wokies" data-k="' + ki + '" data-wo="' + esc(JSON.stringify({ id: w.id, nr: w.nr, klant: w.klant })) + '"><div class="wonr">' + esc(w.nr) + '</div>' +
      '<div class="klein">' + esc([w.klant, w.adres, w.plaats].filter(Boolean).join(' · ')) + '</div></button>').join('') || '<div class="leeg">Niets gevonden.</div>';
  }

  async function klikStapel(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const k = stapel[Number(b.dataset.k)], pi = Number(b.dataset.p), act = b.dataset.act;
    if (!k) return;
    if (act === 'camera') { doelKaart = k; $('scCamera').value = ''; $('scCamera').click(); return; }
    if (act === 'bestand') { doelKaart = k; $('scBestand').value = ''; $('scBestand').click(); return; }
    if (act === 'weg') { k.paginas.splice(pi, 1); }
    else if (act === 'links') { const p = k.paginas.splice(pi, 1)[0]; k.paginas.splice(pi - 1, 0, p); }
    else if (act === 'draai') { k.paginas[pi] = await draaiPagina(k.paginas[pi]); }
    else if (act === 'wegkaart') {
      if (k.paginas.length && !window.confirm('Opname ' + (Number(b.dataset.k) + 1) + ' met ' + k.paginas.length + " pagina('s) weggooien?")) return;
      stapel.splice(Number(b.dataset.k), 1);
    } else if (act === 'wokies') { k.wo = JSON.parse(b.dataset.wo); }
    else if (act === 'wowis') { k.wo = null; }
    else return;
    teken(); bewaar();
  }

  /* ---------- foto's en bestanden binnenhalen ---------- */
  async function bestandenGekozen(lijstBestanden, metCamera) {
    const k = doelKaart || stapel[stapel.length - 1];
    for (const f of Array.from(lijstBestanden || [])) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        if (f.size > MAX_PDF) { BH().toast('Pdf is te groot (max 15 MB)'); continue; }
        const data = await alsDataUrl(f);
        // Een pdf is één opname op zich: eigen kaartje als er al pagina's zijn.
        const doel = k.paginas.length ? nieuweKaart() : k;
        doel.paginas.push({ pdf: data, naam: f.name });
        continue;
      }
      try {
        const bron = await laadBeeld(f);
        const pagina = await snijden(bron);
        if (pagina) k.paginas.push(pagina);
      } catch (err) { BH().toast('Foto openen lukte niet'); }
    }
    teken(); bewaar();
    if (metCamera) setTimeout(() => { const el = document.querySelectorAll('.sckaart')[stapel.indexOf(k)]; if (el) el.scrollIntoView({ block: 'end' }); }, 50);
  }
  function alsDataUrl(f) {
    return new Promise((ok, nee) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => nee(r.error); r.readAsDataURL(f); });
  }
  // Foto inladen als canvas (max 2600 px, zodat bijsnijden en recht trekken vlot gaan).
  async function laadBeeld(f) {
    let img;
    if (window.createImageBitmap) {
      try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (e) { img = null; }
    }
    if (!img) {
      const url = await alsDataUrl(f);
      img = await new Promise((ok, nee) => { const i = new Image(); i.onload = () => ok(i); i.onerror = nee; i.src = url; });
    }
    const w = img.width, h = img.height, s = Math.min(1, 2600 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return c;
  }
  function draai90(bron) {
    const c = document.createElement('canvas');
    c.width = bron.height; c.height = bron.width;
    const x = c.getContext('2d');
    x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(bron, 0, 0);
    return c;
  }
  async function draaiPagina(p) {
    if (p.pdf) return p;
    const img = await new Promise((ok, nee) => { const i = new Image(); i.onload = () => ok(i); i.onerror = nee; i.src = p.data; });
    const c = draai90(img);
    return { data: c.toDataURL('image/jpeg', KWALITEIT), w: c.width, h: c.height };
  }

  /* ---------- bijsnijden: 4 hoeken verslepen ---------- */
  let snij = null; // { bron, hoeken: [[x,y]x4] in bronpixels, klaar }
  function snijden(bron) {
    return new Promise((klaar) => {
      snij = { bron: bron, hoeken: standaardHoeken(bron, 0.04), klaar: klaar };
      $('scSnij').hidden = false;
      document.body.classList.add('scgeenscroll');
      tekenSnij();
    });
  }
  function standaardHoeken(c, m) {
    const w = c.width, h = c.height;
    return [[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]];
  }
  function snijSchaal() {
    const vak = $('scSnijVak');
    return Math.min(vak.clientWidth / snij.bron.width, vak.clientHeight / snij.bron.height);
  }
  function tekenSnij() {
    if (!snij) return;
    const c = $('scSnijDoek'), s = snijSchaal();
    const dpr = window.devicePixelRatio || 1;
    c.style.width = Math.round(snij.bron.width * s) + 'px'; c.style.height = Math.round(snij.bron.height * s) + 'px';
    c.width = Math.round(snij.bron.width * s * dpr); c.height = Math.round(snij.bron.height * s * dpr);
    const x = c.getContext('2d');
    x.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    x.drawImage(snij.bron, 0, 0);
    const hk = snij.hoeken;
    // buiten het papier donker
    x.save();
    x.beginPath(); x.rect(0, 0, snij.bron.width, snij.bron.height);
    x.moveTo(hk[0][0], hk[0][1]); for (let i = 3; i >= 1; i--) x.lineTo(hk[i][0], hk[i][1]); x.closePath();
    x.fillStyle = 'rgba(0,0,0,.45)'; x.fill('evenodd');
    x.restore();
    x.beginPath(); x.moveTo(hk[0][0], hk[0][1]); for (let i = 1; i < 4; i++) x.lineTo(hk[i][0], hk[i][1]); x.closePath();
    x.lineWidth = 3 / s; x.strokeStyle = '#f28a1c'; x.stroke();
    hk.forEach((p) => {
      x.beginPath(); x.arc(p[0], p[1], 16 / s, 0, Math.PI * 2);
      x.fillStyle = 'rgba(242,138,28,.35)'; x.fill(); x.lineWidth = 3 / s; x.strokeStyle = '#fff'; x.stroke();
    });
  }
  function koppelSnij() {
    const c = $('scSnijDoek');
    let sleep = -1;
    const punt = (e) => { const r = c.getBoundingClientRect(), s = snijSchaal(); return [(e.clientX - r.left) / s, (e.clientY - r.top) / s]; };
    c.addEventListener('pointerdown', (e) => {
      if (!snij) return;
      const p = punt(e), s = snijSchaal();
      let best = -1, bd = 1e9;
      snij.hoeken.forEach((h, i) => { const d = Math.hypot(h[0] - p[0], h[1] - p[1]); if (d < bd) { bd = d; best = i; } });
      if (bd * s > 60) return;
      sleep = best; c.setPointerCapture(e.pointerId); e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      if (sleep < 0 || !snij) return;
      const p = punt(e);
      snij.hoeken[sleep] = [Math.max(0, Math.min(snij.bron.width, p[0])), Math.max(0, Math.min(snij.bron.height, p[1]))];
      tekenSnij(); e.preventDefault();
    });
    const los = () => { sleep = -1; };
    c.addEventListener('pointerup', los); c.addEventListener('pointercancel', los);
    window.addEventListener('resize', tekenSnij);
    $('scSnijDraai').addEventListener('click', () => { snij.bron = draai90(snij.bron); snij.hoeken = standaardHoeken(snij.bron, 0.04); tekenSnij(); });
    $('scSnijHeel').addEventListener('click', () => { snij.hoeken = standaardHoeken(snij.bron, 0); tekenSnij(); });
    $('scSnijTerug').addEventListener('click', () => sluitSnij(null));
    $('scSnijOk').addEventListener('click', () => {
      $('scSnijOk').disabled = true; $('scSnijOk').textContent = 'Bezig…';
      setTimeout(() => {
        let p = null;
        try { p = maakScan(snij.bron, snij.hoeken, $('scSnijLook').checked); } catch (e) { BH().toast('Bewerken lukte niet'); }
        $('scSnijOk').disabled = false; $('scSnijOk').textContent = '✓ Gebruiken';
        sluitSnij(p);
      }, 30);
    });
  }
  function sluitSnij(p) {
    $('scSnij').hidden = true;
    document.body.classList.remove('scgeenscroll');
    const k = snij && snij.klaar; snij = null;
    if (k) k(p);
  }

  /* ---------- recht trekken + scan-look ---------- */
  // Homografie die het doelrechthoek (0,0)-(W,H) afbeeldt op de 4 bronhoeken.
  function homografie(W, H, q) {
    const src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const x = src[i][0], y = src[i][1], u = q[i][0], v = q[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    // Gauss-eliminatie
    for (let c = 0; c < 8; c++) {
      let m = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
      [A[c], A[m]] = [A[m], A[c]]; [b[c], b[m]] = [b[m], b[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    return b.map((v, i) => v / A[i][i]);
  }
  function maakScan(bron, q, look) {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let W = (d(q[0], q[1]) + d(q[3], q[2])) / 2, H = (d(q[0], q[3]) + d(q[1], q[2])) / 2;
    const s = Math.min(1, MAX_ZIJDE / Math.max(W, H));
    W = Math.max(50, Math.round(W * s)); H = Math.max(50, Math.round(H * s));
    const h = homografie(W, H, q);
    const sw = bron.width, sh = bron.height;
    const sd = bron.getContext('2d').getImageData(0, 0, sw, sh).data;
    const uit = document.createElement('canvas'); uit.width = W; uit.height = H;
    const ux = uit.getContext('2d'), beeld = ux.createImageData(W, H), od = beeld.data;
    const grijs = look ? new Float32Array(W * H) : null;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const z = h[6] * x + h[7] * y + 1;
        let u = (h[0] * x + h[1] * y + h[2]) / z, v = (h[3] * x + h[4] * y + h[5]) / z;
        u = Math.max(0, Math.min(sw - 1.001, u)); v = Math.max(0, Math.min(sh - 1.001, v));
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        const o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
          od[o + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
        }
        od[o + 3] = 255;
        if (grijs) grijs[y * W + x] = 0.299 * od[o] + 0.587 * od[o + 1] + 0.114 * od[o + 2];
      }
    }
    if (grijs) scanLook(grijs, W, H, od);
    ux.putImageData(beeld, 0, 0);
    return { data: uit.toDataURL('image/jpeg', KWALITEIT), w: W, h: H };
  }
  // Grijs, schaduw eruit (delen door de geschatte papierkleur) en meer contrast.
  function scanLook(g, W, H, od) {
    const B = 24, bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      // helderste waarden in het blokje = papier (het 90e percentiel, zodat inkt niet meetelt)
      const vals = [];
      for (let y = by * B; y < Math.min(H, (by + 1) * B); y += 2) for (let x = bx * B; x < Math.min(W, (bx + 1) * B); x += 2) vals.push(g[y * W + x]);
      vals.sort((a, b) => a - b);
      bg[by * bw + bx] = vals[Math.floor(vals.length * 0.9)] || 255;
    }
    // twee keer vervagen zodat het verloop zacht is
    for (let n = 0; n < 2; n++) {
      const t = bg.slice();
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += t[yy * bw + xx]; c++; }
        }
        bg[y * bw + x] = s / c;
      }
    }
    for (let y = 0; y < H; y++) {
      const fy = Math.max(0, Math.min(bh - 1.001, y / B - 0.5)), y0 = fy | 0, ty = fy - y0, y1 = Math.min(bh - 1, y0 + 1);
      for (let x = 0; x < W; x++) {
        const fx = Math.max(0, Math.min(bw - 1.001, x / B - 0.5)), x0 = fx | 0, tx = fx - x0, x1 = Math.min(bw - 1, x0 + 1);
        const p = (bg[y0 * bw + x0] * (1 - tx) + bg[y0 * bw + x1] * tx) * (1 - ty) + (bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx) * ty;
        let v = g[y * W + x] / Math.max(30, p);          // 1 = papier, lager = inkt
        v = (v - 0.25) / (0.88 - 0.25);                  // contrast: lichtgrijs wordt wit
        v = v <= 0 ? 0 : v >= 1 ? 1 : Math.pow(v, 1.5);  // inkt iets donkerder
        const o = (y * W + x) * 4, w8 = Math.round(v * 255);
        od[o] = od[o + 1] = od[o + 2] = w8;
      }
    }
  }

  /* ---------- versturen ---------- */
  async function verstuurAlles() {
    if (bezig) return;
    const klaar = stapel.filter((k) => k.paginas.length);
    if (!klaar.length) { BH().toast("Nog geen pagina's gescand"); return; }
    bezig = true; teken();
    const voort = $('scVoortgang'); voort.hidden = false;
    let goed = 0;
    for (let i = 0; i < klaar.length; i++) {
      const k = klaar[i];
      voort.textContent = 'Opname ' + (i + 1) + ' van ' + klaar.length + ' versturen…';
      const r = await verstuurKaart(k, (deel, delen) => {
        voort.textContent = 'Opname ' + (i + 1) + ' van ' + klaar.length + (delen > 1 ? ' (deel ' + deel + ' van ' + delen + ')' : '') + (deel === delen ? ' · de app leest het papier…' : ' versturen…');
      });
      if (!r.ok) {
        voort.textContent = 'Opname ' + (i + 1) + ' lukte niet: ' + serverFout(r) + ' De rest staat nog klaar; probeer het zo opnieuw.';
        break;
      }
      goed++;
      stapel.splice(stapel.indexOf(k), 1);
      if (r.scan) { open_[r.scan.id] = true; lijst = [r.scan].concat((lijst || []).filter((x) => x.id !== r.scan.id)); }
      await bewaar(); teken(); tekenLijst();
    }
    bezig = false;
    if (goed === klaar.length) { voort.textContent = goed === 1 ? 'Verstuurd. Kijk hieronder na wat de app las.' : goed + ' opnames verstuurd. Kijk hieronder na wat de app las.'; nieuweKaart(); }
    teken(); bewaar();
    if (goed) { const el = $('scLijst'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }
  async function verstuurKaart(k, voortgang) {
    const delen = [];
    for (let i = 0; i < k.paginas.length; i += PER_VERZOEK) delen.push(k.paginas.slice(i, i + PER_VERZOEK));
    let r = null;
    for (let i = 0; i < delen.length; i++) {
      voortgang(i + 1, delen.length);
      const req = BH().metSleutel({
        actie: 'scan', scanId: k.id, deel: i + 1, delen: delen.length, start: i * PER_VERZOEK,
        paginas: delen[i].map((p) => p.pdf ? { pdf: p.pdf, naam: p.naam } : { jpg: p.data }),
      });
      if (i === delen.length - 1) { req.werkorder = k.wo ? k.wo.id : ''; req.notitie = k.notitie || ''; req.aantal = k.paginas.length; }
      r = await BH().api(req, true);
      if (!r || !r.ok) {
        // één keer opnieuw proberen bij slecht bereik
        await new Promise((ok) => setTimeout(ok, 1500));
        r = await BH().api(req, true);
        if (!r || !r.ok) return r || { ok: false };
      }
    }
    return r;
  }
  function serverFout(r) {
    const f = (r && r.fout) || 'Versturen lukte niet.';
    return /onbekend|unknown|actie/i.test(f) ? 'De server kent het scannen nog niet (Scan.gs moet nog in Apps Script).' : f;
  }

  /* ---------- gescande opnames + nakijken ---------- */
  async function laadLijst() {
    const r = await BH().api(BH().metSleutel({ actie: 'scans' }), true);
    if (r && r.ok && r.scans) lijst = r.scans;
    else if (!lijst) { lijst = []; if (r && r.fout) $('scLijst').innerHTML = '<div class="leeg">' + esc(serverFout(r)) + '</div>'; }
    if (r && r.ok) tekenLijst();
  }
  const STATUS = { 'nieuw': ['verstuurd', 'nieuw'], 'in Bouwmakers': ['in Bouwmakers', 'geboekt'], 'offerte klaar': ['offerte klaar', 'geboekt'], 'verwijderd': ['verwijderd', 'geannuleerd'] };
  function tekenLijst() {
    if (!lijst) return;
    $('scLijst').innerHTML = lijst.map((s) => {
      const st = STATUS[s.status] || [s.status || 'verstuurd', 'nieuw'];
      const u = s.uitgelezen || {};
      const kop = (s.werkorderNr || u.werkorderNr || 'W-nummer?') + ' · ' + (s.klant || u.klant || 'klant onbekend');
      return '<div class="scscan' + (s.status === 'verwijderd' ? ' scverwijderd' : '') + '"><div class="boeking"><div class="info"><b>' + esc(kop) + '</b><div class="klein">' + esc(s.tijd) + ' · ' + s.paginas + ' pag.' +
        (s.offerte ? ' · offerte ' + esc(s.offerte) : '') + (s.notitie ? ' · ' + esc(s.notitie) : '') + '</div>' +
        (s.opmerking ? '<div class="klein scopm">' + esc(s.opmerking) + '</div>' : '') + '</div>' +
        '<span class="status ' + st[1] + '">' + esc(st[0]) + '</span>' +
        (s.pdf ? '<button class="status geboekt pdfknop" data-pdf="scan" data-id="' + esc(s.id) + '">PDF</button>' : '') + '</div>' +
        (s.status === 'nieuw' && !open_[s.id] && /Uitlezen lukte niet/.test(s.opmerking || '') ? '<button class="tekstknop scnakijk" data-opnieuw="' + esc(s.id) + '">' + (bezig_[s.id] ? 'Bezig met uitlezen… (kan een minuut duren)' : 'Opnieuw uitlezen') + '</button>' : '') +
        (s.status === 'nieuw' ? '<button class="tekstknop scnakijk" data-nakijk="' + esc(s.id) + '">' + (open_[s.id] ? 'Dichtklappen' : 'Nakijken / aanpassen') + '</button>' : '') +
        (s.status === 'verwijderd' ? '<button class="tekstknop" data-terug="' + esc(s.id) + '">Terugzetten</button>' : '') +
        (open_[s.id] && s.status === 'nieuw' ? nakijkForm(s) : '') + '</div>';
    }).join('') || '<div class="leeg">Nog niets gescand.</div>';
  }
  function nakijkForm(s) {
    const u = s.uitgelezen || {}, id = esc(s.id);
    const mat = (u.materiaal || []).map((m, i) => matRij(id, m, i)).join('');
    return '<div class="blok scnakijken" data-scan="' + id + '">' +
      '<label>W-nummer<input data-v="werkorderNr" value="' + esc(s.werkorderNr || u.werkorderNr || '') + '" placeholder="W-0xxxx" autocapitalize="characters"></label>' +
      '<div class="klein scwoinfo">' + (s.werkorderId ? '✔ ' + esc(s.klant || '') : '⚠ Nog geen werkorder gekoppeld') + '</div>' +
      '<label>Omschrijving<textarea data-v="omschrijving" rows="4">' + esc(u.omschrijving || '') + '</textarea></label>' +
      '<h3>Materiaal</h3><div class="scmat">' + mat + '</div><button class="tekstknop" data-matplus="' + id + '">+ regel</button>' +
      '<div class="scgetallen"><label>Uren<input data-v="uren" inputmode="decimal" value="' + esc(u.uren == null ? '' : u.uren) + '"></label>' +
      '<label>Aantal man<input data-v="personen" inputmode="numeric" value="' + esc(u.personen == null ? '' : u.personen) + '"></label>' +
      '<label>Km<input data-v="km" inputmode="decimal" value="' + esc(u.km == null ? '' : u.km) + '"></label></div>' +
      '<label>Navragen <span class="zacht">(één per regel)</span><textarea data-v="navragen" rows="3">' + esc((u.navragen || []).join('\n')) + '</textarea></label>' +
      '<button class="hoofdknop" data-scanopslaan="' + id + '">Wijzigingen opslaan</button>' +
      '<button class="tekstknop" data-opnieuw="' + id + '">' + (bezig_[s.id] ? 'Bezig met uitlezen… (kan een minuut duren)' : 'Opnieuw uitlezen (AI leest alle pagina\'s nog een keer)') + '</button>' +
      '<button class="tekstknop scverwijder" data-scanweg="' + id + '">' + (zeker_[s.id] ? 'Zeker weten? Tik nog een keer om te verwijderen' : 'Scan verwijderen (gaat dan niet naar Bouwmakers)') + '</button></div>';
  }
  function matRij(id, m, i) {
    return '<div class="scmatrij"><input data-m="aantal" inputmode="decimal" value="' + esc(m.aantal == null ? '' : m.aantal) + '" placeholder="aantal">' +
      '<input data-m="eenheid" value="' + esc(m.eenheid || '') + '" placeholder="st">' +
      '<input data-m="oms" value="' + esc(m.oms || '') + '" placeholder="omschrijving">' +
      '<button class="tekstknop" data-matweg="' + id + '" data-i="' + i + '" aria-label="Regel weg">✕</button></div>';
  }
  function leesForm(vak) {
    const v = (n) => { const el = vak.querySelector('[data-v="' + n + '"]'); return el ? el.value.trim() : ''; };
    const num = (x) => x === '' ? null : Number(String(x).replace(',', '.'));
    return {
      werkorderNr: v('werkorderNr').toUpperCase(),
      uitgelezen: {
        omschrijving: v('omschrijving'), uren: num(v('uren')), personen: num(v('personen')), km: num(v('km')),
        navragen: v('navragen').split('\n').map((x) => x.trim()).filter(Boolean),
        materiaal: Array.from(vak.querySelectorAll('.scmatrij')).map((r) => ({
          aantal: num(r.querySelector('[data-m="aantal"]').value.trim()), eenheid: r.querySelector('[data-m="eenheid"]').value.trim(), oms: r.querySelector('[data-m="oms"]').value.trim(),
        })).filter((m) => m.oms),
      },
    };
  }
  async function klikLijst(e) {
    const nk = e.target.closest('[data-nakijk]');
    if (nk) { open_[nk.dataset.nakijk] = !open_[nk.dataset.nakijk]; tekenLijst(); return; }
    const plus = e.target.closest('[data-matplus]');
    if (plus) { const vak = plus.closest('.scnakijken'); vak.querySelector('.scmat').insertAdjacentHTML('beforeend', matRij(plus.dataset.matplus, {}, 0)); return; }
    const weg = e.target.closest('[data-matweg]');
    if (weg) { weg.closest('.scmatrij').remove(); return; }
    const sw = e.target.closest('[data-scanweg]');
    if (sw) {
      const id = sw.dataset.scanweg;
      if (!zeker_[id]) { zeker_[id] = true; tekenLijst(); setTimeout(() => { if (zeker_[id]) { zeker_[id] = false; tekenLijst(); } }, 5000); return; }
      zeker_[id] = false;
      return statusWijzig('scanVerwijderen', id);
    }
    const on = e.target.closest('[data-opnieuw]');
    if (on) {
      const id = on.dataset.opnieuw;
      if (bezig_[id]) return;
      bezig_[id] = true; tekenLijst();
      const r = await BH().api(BH().metSleutel({ actie: 'scanOpnieuwUitlezen', id }));
      bezig_[id] = false;
      if (!r || !r.ok) { tekenLijst(); BH().toast(serverFout(r)); return; }
      if (r.scan) lijst = lijst.map((x) => x.id === r.scan.id ? r.scan : x);
      tekenLijst(); BH().toast(r.melding || 'Opnieuw uitgelezen');
      return;
    }
    const tz = e.target.closest('[data-terug]');
    if (tz) return statusWijzig('scanTerugzetten', tz.dataset.terug);
    const ops = e.target.closest('[data-scanopslaan]');
    if (ops) {
      const vak = ops.closest('.scnakijken');
      const r = await BH().api(BH().metSleutel(Object.assign({ actie: 'scanAanpassen', id: ops.dataset.scanopslaan }, leesForm(vak))));
      if (!r || !r.ok) { BH().toast(serverFout(r)); return; }
      if (r.scan) lijst = lijst.map((x) => x.id === r.scan.id ? r.scan : x);
      if (r.scan && r.scan.werkorderId) open_[r.scan.id] = false;
      tekenLijst(); BH().toast(r.melding || 'Opgeslagen');
    }
  }

  async function statusWijzig(actie, id) {
    const r = await BH().api(BH().metSleutel({ actie, id }));
    if (!r || !r.ok) { BH().toast(serverFout(r)); return; }
    if (r.scan) lijst = lijst.map((x) => x.id === r.scan.id ? r.scan : x);
    open_[id] = false;
    tekenLijst(); BH().toast(r.melding || 'Klaar');
  }

  function koppel() {
    $('scStapel').addEventListener('click', klikStapel);
    $('scStapel').addEventListener('input', (e) => {
      if (e.target.dataset.woz != null) zoekWo(e.target.dataset.woz, e.target.value);
      if (e.target.dataset.not != null) { stapel[Number(e.target.dataset.not)].notitie = e.target.value; clearTimeout(koppel.t); koppel.t = setTimeout(bewaar, 500); }
    });
    $('scNieuw').addEventListener('click', () => {
      const laatste = stapel[stapel.length - 1];
      if (laatste && !laatste.paginas.length) { BH().toast('Scan eerst een pagina voor deze opname'); return; }
      doelKaart = nieuweKaart(); teken(); bewaar();
      setTimeout(() => { const els = document.querySelectorAll('.sckaart'); if (els.length) els[els.length - 1].scrollIntoView({ block: 'center' }); }, 30);
    });
    $('scVerstuur').addEventListener('click', verstuurAlles);
    $('scVernieuw').addEventListener('click', () => { laadLijst(); laadSync(); });
    $('scSyncNu').addEventListener('click', syncNu);
    $('scNavragen').addEventListener('click', async () => {
      const w = window.open('', '_blank');
      const r = await BH().api(BH().metSleutel({ actie: 'navragenDoc' }));
      if (!r || !r.ok || !r.url) { if (w) w.close(); BH().toast(serverFout(r)); return; }
      if (w) w.location.href = r.url; else location.href = r.url;
    });
    $('scLijst').addEventListener('click', klikLijst);
    $('scCamera').addEventListener('change', (e) => bestandenGekozen(e.target.files, true));
    $('scBestand').addEventListener('change', (e) => bestandenGekozen(e.target.files, false));
    $('knopScanOpen').addEventListener('click', () => BH().toon('Scan'));
    koppelSnij();
  }

  window.SCAN = { open: open };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', koppel); else koppel();
})();
