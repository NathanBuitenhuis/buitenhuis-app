/* Bouwtekening-generator (kantoor): gegevens van een berging invullen -> A3-bouwtekening (PDF).
 * Plattegrond, doorsnede, aanzichten, maatvoering en materiaalomschrijving, schaal 1:25.
 * Wat niet is ingevuld wordt een aanname met "graag controleren" op de tekening.
 * Tekent alles één keer via een "pen": op het scherm als SVG, in de download als vector-PDF (lib/jspdf).
 * Mailen gaat via de server (actie 'bouwtekening', apps-script/Bouwtekening.gs).
 * Later: andere bouwwerken -> nieuw soort in SOORTEN + eigen teken-functies. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH;
  const OPSLAG = 'bh_tekening';
  const PT = 0.3528;                // 1 pt in mm
  const A3 = { w: 420, h: 297 };
  const KL = {
    lijn: '#222428', zacht: '#80868d', oranje: '#f28a1c', oranjeD: '#e97200', trim: '#2b2d31',
    regel: '#c9a26b', iso: '#f1e08a', binnen: '#ead9b5', vloer: '#bfc3c8', rooster: '#f28a1c', grond: '#9aa0a6'
  };
  const BEDRIJF = 'Buitenhuis Recreatietechniek BV  -  Wilmersdorf 14, 7327 AC Apeldoorn  -  055 5061492  -  info@buitenhuisrecreatietechniek.nl  -  KvK 08107344.   Maten vóór uitvoering ter plaatse controleren.';
  const ZIJDE = { voor: 'voorzijde', achter: 'achterzijde', links: 'linkerzijde', rechts: 'rechterzijde' };
  const AANZICHT = { voor: 'VOORAANZICHT', links: 'ZIJAANZICHT LINKS', rechts: 'ZIJAANZICHT RECHTS', achter: 'ACHTERAANZICHT' };
  const DAKEN = {
    'plat-epdm': { naam: 'Plat dak, EPDM', vorm: 'plat', bedekking: 'EPDM 1,2 mm volledig verlijmd', d: 25 },
    'plat-bitumen': { naam: 'Plat dak, bitumen', vorm: 'plat', bedekking: 'bitumen 2-laags', d: 30 },
    'lessenaar-epdm': { naam: 'Lessenaarsdak, EPDM', vorm: 'lessenaar', bedekking: 'EPDM 1,2 mm volledig verlijmd', d: 25 },
    'lessenaar-platen': { naam: 'Lessenaarsdak, dakplaten', vorm: 'lessenaar', bedekking: 'geïsoleerde dakplaten (sandwich)', d: 40 },
    'zadel-pannen': { naam: 'Zadeldak, dakpanplaten', vorm: 'zadel', bedekking: 'dakpanplaten op panlatten', d: 40 }
  };

  /* ---------- tekst meten (zelfde maat op scherm en in PDF) ---------- */
  let meetDoc = null;
  function breedte(t, pt, vet) {
    if (!meetDoc) meetDoc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a3' });
    meetDoc.setFont('helvetica', vet ? 'bold' : 'normal'); meetDoc.setFontSize(pt);
    return meetDoc.getTextWidth(String(t));
  }
  function breek(t, pt, max, vet) {
    const uit = [];
    String(t).split('\n').forEach((alinea) => {
      let r = '';
      alinea.split(' ').forEach((w) => {
        const p = r ? r + ' ' + w : w;
        if (r && breedte(p, pt, vet) > max) { uit.push(r); r = w; } else r = p;
      });
      uit.push(r);
    });
    return uit;
  }

  /* ---------- pennen: SVG (scherm) en PDF ---------- */
  const f2 = (n) => (Math.round(n * 100) / 100).toString();
  const xe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function svgPen() {
    let pag = null; const paginas = [];
    const st = (o) => 'fill="' + (o.fill || 'none') + '" stroke="' + (o.c === null ? 'none' : (o.c || KL.lijn)) + '" stroke-width="' + f2(o.w || 0.25) + '"' + (o.dash ? ' stroke-dasharray="' + o.dash.join(' ') + '"' : '') + ' stroke-linejoin="round"';
    return {
      pagina() { pag = []; paginas.push(pag); },
      lijn(x1, y1, x2, y2, o) { o = o || {}; pag.push('<line x1="' + f2(x1) + '" y1="' + f2(y1) + '" x2="' + f2(x2) + '" y2="' + f2(y2) + '" ' + st(o) + '/>'); },
      poly(p, o) { o = o || {}; pag.push('<' + (o.open ? 'polyline' : 'polygon') + ' points="' + p.map((q) => f2(q[0]) + ',' + f2(q[1])).join(' ') + '" ' + st(o) + '/>'); },
      cirkel(x, y, r, o) { o = o || {}; pag.push('<circle cx="' + f2(x) + '" cy="' + f2(y) + '" r="' + f2(r) + '" ' + st(o) + '/>'); },
      tekst(x, y, t, o) {
        o = o || {};
        const rot = o.rot ? ' transform="rotate(' + (-o.rot) + ' ' + f2(x) + ' ' + f2(y) + ')"' : '';
        pag.push('<text x="' + f2(x) + '" y="' + f2(y) + '" font-family="Helvetica, Arial, sans-serif" font-size="' + f2((o.pt || 6) * PT) + '"' + (o.vet ? ' font-weight="bold"' : '') + ' fill="' + (o.kl || KL.lijn) + '"' + rot + '>' + xe(t) + '</text>');
      },
      beeld(src, x, y, w, h) { pag.push('<image href="' + src + '" x="' + f2(x) + '" y="' + f2(y) + '" width="' + f2(w) + '" height="' + f2(h) + '"/>'); },
      svg() { return paginas.map((p) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + A3.w + ' ' + A3.h + '" class="btblad"><rect width="' + A3.w + '" height="' + A3.h + '" fill="#fff"/>' + p.join('') + '</svg>'); }
    };
  }
  function pdfPen(titel) {
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3', compress: true });
    doc.setProperties({ title: titel, author: 'Buitenhuis Recreatietechniek BV', creator: 'Buitenhuis app' });
    let eerste = true;
    const zet = (o) => {
      doc.setLineWidth(o.w || 0.25);
      if (o.c !== null) doc.setDrawColor(o.c || KL.lijn);
      if (o.fill) doc.setFillColor(o.fill);
      doc.setLineDashPattern(o.dash || [], 0);
      return o.fill ? (o.c === null ? 'F' : 'FD') : 'S';
    };
    return {
      doc: doc,
      pagina() { if (!eerste) doc.addPage('a3', 'landscape'); eerste = false; },
      lijn(x1, y1, x2, y2, o) { zet(o || {}); doc.line(x1, y1, x2, y2); },
      poly(p, o) {
        o = o || {}; const s = zet(o);
        const d = []; for (let i = 1; i < p.length; i++) d.push([p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]]);
        doc.lines(d, p[0][0], p[0][1], [1, 1], o.open ? 'S' : s, !o.open);
      },
      cirkel(x, y, r, o) { const s = zet(o || {}); doc.circle(x, y, r, s); },
      tekst(x, y, t, o) {
        o = o || {};
        doc.setFont('helvetica', o.vet ? 'bold' : 'normal'); doc.setFontSize(o.pt || 6); doc.setTextColor(o.kl || KL.lijn);
        doc.text(String(t), x, y, o.rot ? { angle: o.rot } : undefined);
      },
      beeld(src, x, y, w, h) { try { doc.addImage(src, 'PNG', x, y, w, h); } catch (e) { /* zonder logo */ } }
    };
  }

  /* ---------- teken-hulpjes (bovenop een pen) ---------- */
  function hulp(P) {
    const H = Object.create(P);
    H.rect = (x, y, w, h, o) => P.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o);
    // tekst met uitlijning ('l', 'm', 'r'), ook gedraaid
    H.t = (x, y, t, o) => {
      o = o || {}; t = String(t);
      if (o.al && o.al !== 'l') {
        const w = breedte(t, o.pt || 6, o.vet) * (o.al === 'm' ? 0.5 : 1), a = (o.rot || 0) * Math.PI / 180;
        x -= w * Math.cos(a); y += w * Math.sin(a);
      }
      P.tekst(x, y, t, o);
    };
    H.regels = (x, y, rr, o) => { const lh = (o.pt || 6) * PT * 1.35; rr.forEach((r, i) => H.t(x, y + i * lh, r, o)); return rr.length * lh; };
    // gearceerd vlak (schuine lijnen, netjes binnen de rechthoek)
    H.arceer = (x, y, w, h, o) => {
      o = o || {}; const g = o.gap || 1.6;
      if (o.fill) H.rect(x, y, w, h, { fill: o.fill, c: null });
      for (let k = -h; k < w; k += g) {
        let x1 = x + k, y1 = y + h, x2 = x + k + h, y2 = y;
        if (x1 < x) { y1 -= (x - x1); x1 = x; }
        if (x2 > x + w) { y2 += (x2 - x - w); x2 = x + w; }
        if (x2 > x1) P.lijn(x1, y1, x2, y2, { w: 0.12, c: o.kl || '#8d939a' });
      }
      if (o.rand !== false) H.rect(x, y, w, h, { w: 0.3, c: o.randKl || '#6d737a' });
    };
    // maatlijnen met schuine streepjes
    H.maatH = (x1, x2, y, van, t) => {
      const o = { w: 0.15, c: '#555b61' };
      [x1, x2].forEach((x) => { if (van != null) P.lijn(x, van + (y > van ? 1 : -1), x, y + (y > van ? 1.5 : -1.5), o); P.lijn(x - 1, y + 1, x + 1, y - 1, { w: 0.35, c: '#333' }); });
      P.lijn(x1 - 1.5, y, x2 + 1.5, y, o);
      H.t((x1 + x2) / 2, y - 1, t, { pt: 6, al: 'm', kl: '#333' });
    };
    H.maatV = (y1, y2, x, van, t) => {
      const o = { w: 0.15, c: '#555b61' };
      [y1, y2].forEach((y) => { if (van != null) P.lijn(van + (x > van ? 1 : -1), y, x + (x > van ? 1.5 : -1.5), y, o); P.lijn(x - 1, y + 1, x + 1, y - 1, { w: 0.35, c: '#333' }); });
      P.lijn(x, Math.min(y1, y2) - 1.5, x, Math.max(y1, y2) + 1.5, o);
      H.t(x - 1, (y1 + y2) / 2, t, { pt: 6, al: 'm', rot: 90, kl: '#333' });
    };
    H.wijzer = (x1, y1, x2, y2) => { P.lijn(x1, y1, x2, y2, { w: 0.15, c: KL.oranje }); P.cirkel(x2, y2, 0.45, { fill: KL.oranje, c: null }); };
    H.kop = (x, y, titel, sub) => {
      H.t(x, y, titel, { pt: 10, vet: true });
      P.lijn(x, y + 2, x + Math.max(40, breedte(titel, 10, true)), y + 2, { w: 0.3, c: KL.lijn });
      H.t(x, y + 6.5, sub, { pt: 6.5, kl: KL.zacht });
    };
    return H;
  }

  /* ---------- formulier -> specificatie (met aannames) ---------- */
  function veld(id) { const el = $('bt' + id); return el ? String(el.value || '').trim() : ''; }
  function getal(id) { const n = parseInt(veld(id).replace(/[^\d]/g, ''), 10); return isFinite(n) && n > 0 ? n : null; }
  const mm = (n) => String(Math.round(n));

  function specificatie() {
    const A = [];
    const s = { aannames: A };
    let wo = veld('Wo').toUpperCase().replace(/\s+/g, '');
    if (/^\d+$/.test(wo)) wo = 'W-' + wo.padStart(5, '0');
    if (/^W\d/.test(wo)) wo = 'W-' + wo.slice(1);
    s.wo = wo; s.offerte = veld('Offerte'); s.locatie = veld('Locatie'); s.opdrachtgever = veld('Opdrachtgever');
    s.project = veld('Project') || 'Realiseren berging';
    s.opmerking = veld('Opmerking');
    s.datum = new Date().toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' });

    const maat = (id, std, min, max, wat) => {
      let n = getal(id);
      if (!n) { A.push(wat + ' niet ingevuld: ' + std + ' mm aangehouden.'); return std; }
      if (n < min || n > max) { A.push(wat + ' ' + n + ' mm lijkt niet te kloppen; ' + Math.min(max, Math.max(min, n)) + ' mm getekend.'); n = Math.min(max, Math.max(min, n)); }
      return n;
    };
    s.L = maat('Lengte', 3000, 800, 12000, 'Lengte (voorzijde)');
    s.B = maat('Breedte', 2000, 800, 8000, 'Breedte (zijkant)');
    s.H = maat('Hoogte', 2500, 1800, 4500, 'Hoogte');
    A.push('Maten zijn buitenwerks; hoogte = bovenkant dakrand vanaf peil (bk bestaande bestrating).');

    // chalet
    const ch = veld('Chalet');
    if (!ch) { s.chalet = 'achter'; A.push('Achterzijde staat tegen het chalet (niet ingevuld).'); }
    else s.chalet = ch === 'geen' ? null : ch;
    if (s.chalet) A.push('Tegen het chalet komt geen eigen wand: de berging sluit aan op de bestaande gevel (' + ZIJDE[s.chalet] + ').');
    s.eigen = { voor: s.chalet !== 'voor', achter: s.chalet !== 'achter', links: s.chalet !== 'links', rechts: s.chalet !== 'rechts' };
    s.wanden = ['voor', 'links', 'rechts', 'achter'].filter((w) => s.eigen[w]);
    s.lengte = (w) => (w === 'voor' || w === 'achter' ? s.L : s.B);

    // bekleding en wandopbouw
    s.buiten = veld('Buiten');
    if (!s.buiten) { s.buiten = 'Wanders plank zwart 140 x 18 mm, liggend'; A.push('Buitenbekleding niet ingevuld: ' + s.buiten + '.'); }
    s.binnen = veld('Binnen');
    if (!s.binnen) { s.binnen = 'underlayment 18 mm'; A.push('Binnenbekleding niet ingevuld: ' + s.binnen + '.'); }
    const ja = (id, wat) => { const v = veld(id); if (!v) A.push('Geen ' + wat + ' (niet ingevuld).'); return v === 'ja'; };
    s.isolatie = ja('Isolatie', 'isolatie');
    s.elektra = ja('Elektra', 'elektra');
    s.vloer = veld('Vloer');
    if (!s.vloer) { s.vloer = 'bestaande bestrating'; A.push('Vloer niet ingevuld: ' + s.vloer + ', geen aparte vloer.'); }
    A.push('Fundering: geïmpregneerde onderregel op DPC/stelstrook op de vloer.');

    const pm = s.buiten.match(/(\d+)\s*[x×]\s*(\d+)/i);
    s.plankB = pm ? Math.max(+pm[1], +pm[2]) : 140;
    s.tB = pm ? Math.min(+pm[1], +pm[2]) : 18;
    s.tR = s.isolatie ? 70 : 44;
    const bm = s.binnen.match(/(\d+)\s*mm/i);
    s.tI = /^geen/i.test(s.binnen) ? 0 : (bm ? +bm[1] : 12);
    s.t = s.tB + s.tR + s.tI;
    s.staand = /staand|verticaal/i.test(s.buiten);
    s.planken = !/plaat|trespa|rockpanel|eternit/i.test(s.buiten) || /plank/i.test(s.buiten);
    s.kleur = /zwart|antraciet/i.test(s.buiten) ? ['#3b3e44', '#6b7078'] : /wit/i.test(s.buiten) ? ['#f3f3f0', '#c9c9c4'] :
      /grijs/i.test(s.buiten) ? ['#8b9096', '#6e7379'] : /groen/i.test(s.buiten) ? ['#4f604b', '#3d4b3a'] : ['#c99a5e', '#9c7440'];

    // dak
    const dk = veld('Dak');
    if (!dk) A.push('Daktype niet ingevuld: plat dak met EPDM.');
    s.dak = DAKEN[dk] || DAKEN['plat-epdm'];
    s.dakKey = DAKEN[dk] ? dk : 'plat-epdm';
    s.Hlo = s.H;
    if (s.dak.vorm !== 'plat') {
      const std = s.H - (s.dak.vorm === 'zadel' ? 800 : 300);
      let lo = getal('HoogteLaag');
      if (!lo || lo >= s.H) { lo = std; A.push((s.dak.vorm === 'zadel' ? 'Goothoogte' : 'Hoogte laagste kant') + ' niet ingevuld: ' + lo + ' mm aangehouden (hoogte ' + s.H + ' = hoogste punt).'); }
      s.Hlo = Math.max(1800, lo);
    }
    s.hoog = s.chalet || 'achter';     // lessenaar: hoge kant tegen het chalet
    s.zTop = (x, y) => {
      const v = s.dak.vorm, d = s.H - s.Hlo;
      if (v === 'plat') return s.H;
      if (v === 'zadel') return s.Hlo + d * (1 - Math.abs(y - s.B / 2) / (s.B / 2));
      if (s.hoog === 'achter') return s.H - d * y / s.B;
      if (s.hoog === 'voor') return s.Hlo + d * y / s.B;
      if (s.hoog === 'links') return s.H - d * x / s.L;
      return s.Hlo + d * x / s.L;
    };
    s.Hmax = s.H;
    s.xA = s.L * 0.65;

    // afvoer
    let af = veld('Afvoer');
    if (!af) {
      if (s.dak.vorm === 'lessenaar') af = { achter: 'linksvoor', voor: 'linksachter', links: 'rechtsvoor', rechts: 'linksvoor' }[s.hoog];
      else if (s.dak.vorm === 'zadel') af = 'linksvoor';
      else af = s.chalet === 'voor' ? 'linksvoor' : s.chalet === 'rechts' ? 'rechtsachter' : 'linksachter';
      A.push('Plek dakafvoer niet ingevuld: ' + af.replace('links', 'links').replace(/(links|rechts)/, '$1 ') + '.');
    }
    s.afvoer = af === 'geen' ? null : af;
    s.afvoerNaar = veld('AfvoerNaar');
    if (s.afvoer && !s.afvoerNaar) {
      s.afvoerNaar = s.chalet && s.afvoer.indexOf(s.chalet) >= 0 ? 'HWA chalet' : 'grind / infiltratie, ter plaatse bepalen';
      A.push('Aansluiting dakafvoer niet ingevuld: ' + s.afvoerNaar + '.');
    }
    s.afschot = s.afvoer ? (s.afvoer.indexOf('achter') >= 0 ? 'achter' : 'voor') : 'achter';

    // deur
    let dw = veld('DeurWand');
    if (!dw || !s.eigen[dw]) {
      const was = dw;
      dw = s.eigen.voor ? 'voor' : s.eigen.links ? 'links' : 'rechts';
      A.push(was ? 'Deur zat op de chaletzijde; verplaatst naar de ' + ZIJDE[dw] + '.' : 'Wand met deur niet ingevuld: deur in de ' + ZIJDE[dw] + '.');
    }
    s.deurWand = dw;
    const Lw = s.lengte(dw);
    s.db = getal('DeurB') || 0; s.dh = getal('DeurH') || 0;
    const deurLeeg = !s.db || !s.dh, dhMax = Math.min(s.zTop(0, 0), s.Hlo) - s.dak.d - 145 - 60;
    s.db = Math.min(s.db || 900, Lw - 2 * s.t - 100);
    if (s.dh > dhMax) A.push('Deurhoogte ' + s.dh + ' mm past niet onder het dak; ' + mm(dhMax) + ' mm getekend.');
    s.dh = Math.round(Math.min(s.dh || 2100, dhMax));
    if (deurLeeg) A.push('Deurmaat niet (helemaal) ingevuld: ' + s.db + ' x ' + s.dh + ' mm.');
    const plek = veld('DeurPlek'), afst = getal('DeurAfstand');
    const binnenL = s.chalet && hoekChalet(s, dw, 0) ? 0 : s.t, binnenR = s.chalet && hoekChalet(s, dw, 1) ? 0 : s.t;
    if (plek === 'maat' && afst != null) s.da = afst;
    else if (plek === 'links') s.da = binnenL + 100;
    else if (plek === 'rechts') s.da = Lw - binnenR - 100 - s.db;
    else { s.da = (Lw - s.db) / 2; if (!plek || plek === 'maat') A.push('Plek deur niet ingevuld: in het midden van de ' + ZIJDE[dw] + '.'); }
    s.da = Math.max(binnenL + 40, Math.min(Lw - binnenR - 40 - s.db, s.da));
    const dr = veld('Draai') || '';
    if (!dr) A.push('Draairichting niet ingevuld: naar buiten, scharnieren links (gezien van buiten).');
    s.naarBuiten = dr ? dr.indexOf('buiten') === 0 : true;
    s.scharnierLinks = dr ? /links$/.test(dr) : true;

    // roosters
    const rv = veld('Roosters');
    s.nRooster = rv === '' ? 2 : Math.max(0, Math.min(4, +rv || 0));
    s.roosters = roosters(s);
    if (s.roosters.length) A.push('Plaatsing roosters (200 x 100 mm, ' + s.roosters.map((r) => ZIJDE[r.wand] + ' ' + (r.hoog ? 'hoog' : 'laag')).join(', ') + ') voorgesteld' + (rv === '' ? '; aantal niet ingevuld' : '') + '.');
    return s;
  }
  // ligt het begin (0) of eind (1) van wand w (gezien van buiten) tegen het chalet?
  function hoekChalet(s, w, eind) {
    const c = s.chalet; if (!c) return false;
    const m = { voor: ['links', 'rechts'], achter: ['rechts', 'links'], links: ['achter', 'voor'], rechts: ['voor', 'achter'] };
    return m[w][eind] === c;
  }
  function roosters(s) {
    const uit = [], n = s.nRooster; if (!n) return uit;
    const dw = s.deurWand, Lw = s.lengte(dw);
    // op de deurwand: in de grootste ruimte naast de deur, laag
    const links = s.da, rechts = Lw - s.da - s.db;
    const tegen = { voor: 'achter', achter: 'voor', links: 'rechts', rechts: 'links' }[dw];
    const vrij = (w, hoog) => uit.push({ wand: w, s: s.lengte(w) / 2 - 100, hoog: hoog });
    uit.push({ wand: dw, s: rechts >= links ? Lw - (hoekChalet(s, dw, 1) ? 0 : s.t) - 350 : (hoekChalet(s, dw, 0) ? 0 : s.t) + 150, hoog: false });
    const rest = [tegen].concat(['voor', 'links', 'rechts', 'achter']).filter((w, i, a) => s.eigen[w] && w !== dw && a.indexOf(w) === i);
    for (let i = 1; i < n && rest.length; i++) vrij(rest.shift(), i % 2 === 1);
    while (uit.length < n) uit.push({ wand: dw, s: uit[0].s > Lw / 2 ? (hoekChalet(s, dw, 0) ? 0 : s.t) + 150 : Lw - s.t - 350, hoog: true });
    return uit;
  }

  /* ---------- geometrie van de wanden ---------- */
  // s = maat langs de wand, gezien van buiten van links naar rechts. P(s) = punt op de buitenkant, n = naar binnen.
  function wandGeo(s, w) {
    const L = s.L, B = s.B;
    return {
      voor: { P: (a) => [a, B], n: [0, -1], d: [1, 0], diep: B },
      achter: { P: (a) => [L - a, 0], n: [0, 1], d: [-1, 0], diep: B },
      links: { P: (a) => [0, a], n: [1, 0], d: [0, 1], diep: L },
      rechts: { P: (a) => [L, B - a], n: [-1, 0], d: [0, -1], diep: L }
    }[w];
  }
  function inzet(s, d) {
    return { x0: s.eigen.links ? d : 0, x1: s.L - (s.eigen.rechts ? d : 0), y0: s.eigen.achter ? d : 0, y1: s.B - (s.eigen.voor ? d : 0) };
  }

  /* ---------- plattegrond ---------- */
  function plattegrondMaat(s, sc) {
    const m = { links: 20, rechts: 20, boven: 20, onder: 20 };
    const kant = { voor: 'onder', achter: 'boven', links: 'links', rechts: 'rechts' };
    if (s.chalet) m[kant[s.chalet]] = 16;
    if (s.naarBuiten) m[kant[s.deurWand]] += s.db / sc;
    return { w: s.L / sc + m.links + m.rechts, h: s.B / sc + m.boven + m.onder, m: m };
  }
  function plattegrond(H, s, x0, y0, sc) {
    const mt = plattegrondMaat(s, sc), ox = x0 + mt.m.links, oy = y0 + mt.m.boven;
    const X = (x) => ox + x / sc, Y = (y) => oy + y / sc, PP = (p) => [X(p[0]), Y(p[1])];
    const L = s.L, B = s.B;
    // chalet
    if (s.chalet) {
      const c = s.chalet, k = 300;
      const r = { achter: [-400, -k, L + 800, k], voor: [-400, B, L + 800, k], links: [-k, -400, k, B + 800], rechts: [L, -400, k, B + 800] }[c];
      H.arceer(X(r[0]), Y(r[1]), r[2] / sc, r[3] / sc, { fill: '#eef0f2' });
      const v = c === 'links' || c === 'rechts';
      H.t(X(r[0] + r[2] / 2) + (v ? 1 : 0), Y(r[1] + r[3] / 2) + (v ? 0 : 1), 'BESTAANDE GEVEL CHALET', { pt: 5.5, vet: true, al: 'm', kl: '#6d737a', rot: v ? 90 : 0 });
    }
    // wandlagen
    const laag = (d, kl) => { const r = inzet(s, d); H.rect(X(r.x0), Y(r.y0), (r.x1 - r.x0) / sc, (r.y1 - r.y0) / sc, { fill: kl, c: null }); };
    laag(0, s.kleur[0]); laag(s.tB, s.isolatie ? KL.iso : KL.regel);
    if (s.tI) laag(s.tB + s.tR, KL.binnen);
    laag(s.t, '#ffffff');
    const rb = inzet(s, 0), ri = inzet(s, s.t);
    H.rect(X(rb.x0), Y(rb.y0), (rb.x1 - rb.x0) / sc, (rb.y1 - rb.y0) / sc, { w: 0.45 });
    H.rect(X(ri.x0), Y(ri.y0), (ri.x1 - ri.x0) / sc, (ri.y1 - ri.y0) / sc, { w: 0.3 });
    if (s.chalet) { // open kant tegen het chalet niet als lijn
      const r = { achter: [[rb.x0, 0], [rb.x1, 0]], voor: [[rb.x0, B], [rb.x1, B]], links: [[0, rb.y0], [0, rb.y1]], rechts: [[L, rb.y0], [L, rb.y1]] }[s.chalet];
      H.lijn(X(r[0][0]), Y(r[0][1]), X(r[1][0]), Y(r[1][1]), { w: 0.5, c: '#6d737a' });
    }
    // deur
    const g = wandGeo(s, s.deurWand), a = s.da, b = s.da + s.db;
    const p1 = g.P(a), p2 = g.P(b), q1 = [p1[0] + g.n[0] * s.t, p1[1] + g.n[1] * s.t], q2 = [p2[0] + g.n[0] * s.t, p2[1] + g.n[1] * s.t];
    H.poly([PP(p1), PP(p2), PP(q2), PP(q1)], { fill: '#ffffff', c: null });
    H.lijn(...PP(p1), ...PP(q1), { w: 0.45 }); H.lijn(...PP(p2), ...PP(q2), { w: 0.45 });
    const hs = s.scharnierLinks ? a : b, ander = s.scharnierLinks ? b : a;
    const hp = s.naarBuiten ? g.P(hs) : [g.P(hs)[0] + g.n[0] * s.t, g.P(hs)[1] + g.n[1] * s.t];
    const uit = s.naarBuiten ? [-g.n[0], -g.n[1]] : g.n, lang = [g.d[0] * Math.sign(ander - hs), g.d[1] * Math.sign(ander - hs)];
    const eind = [hp[0] + uit[0] * s.db, hp[1] + uit[1] * s.db];
    H.lijn(...PP(hp), ...PP(eind), { w: 0.6 });
    const boog = []; for (let i = 0; i <= 18; i++) { const th = (i / 18) * Math.PI / 2; boog.push(PP([hp[0] + s.db * (Math.cos(th) * lang[0] + Math.sin(th) * uit[0]), hp[1] + s.db * (Math.cos(th) * lang[1] + Math.sin(th) * uit[1])])); }
    H.poly(boog, { open: true, w: 0.18, dash: [0.8, 0.8], c: '#555' });
    const mid = PP([hp[0] + (uit[0] * 0.45 + lang[0] * 0.55) * s.db, hp[1] + (uit[1] * 0.45 + lang[1] * 0.55) * s.db]);
    H.regels(mid[0], mid[1] - 1, ['deur ' + s.db + ' x ' + s.dh, s.naarBuiten ? 'naar buiten' : 'naar binnen'], { pt: 5.2, al: 'm' });
    // roosters
    s.roosters.forEach((r, i) => {
      const gg = wandGeo(s, r.wand), u = [-gg.n[0] * 60, -gg.n[1] * 60];
      const c1 = gg.P(r.s), c2 = gg.P(r.s + 200);
      H.poly([PP(c1), PP(c2), PP([c2[0] + u[0], c2[1] + u[1]]), PP([c1[0] + u[0], c1[1] + u[1]])], { fill: KL.rooster, c: KL.oranjeD, w: 0.15 });
      const m = gg.P(r.s + 100), tp = PP([m[0] + gg.n[0] * (s.t + 120), m[1] + gg.n[1] * (s.t + 120)]);
      H.t(tp[0], tp[1] + 1, 'rooster ' + (i + 1) + ' (' + (r.hoog ? 'hoog' : 'laag') + ')', { pt: 5, al: 'm', kl: '#444', rot: r.wand === 'links' || r.wand === 'rechts' ? 90 : 0 });
    });
    // teksten binnen
    const midX = X(L / 2), midY = Y(B / 2);
    H.t(midX, midY - 2, 'BERGING', { pt: 9, vet: true, al: 'm', kl: '#8d939a' });
    H.t(midX, midY + 2.5, 'binnenwerks ca. ' + mm(ri.x1 - ri.x0) + ' x ' + mm(ri.y1 - ri.y0), { pt: 5.5, al: 'm', kl: KL.zacht });
    H.t(midX, midY + 5.5, 'vloer: ' + s.vloer, { pt: 5.5, al: 'm', kl: KL.zacht });
    s.wanden.forEach((w) => {
      const gg = wandGeo(s, w), Lw = s.lengte(w), v = w === 'links' || w === 'rechts';
      const hinder = s.roosters.filter((r) => r.wand === w).map((r) => r.s + 100);
      if (w === 'voor') hinder.push(s.xA); if (w === 'achter') hinder.push(L - s.xA);
      if (w === s.deurWand) hinder.push(s.da + s.db / 2);
      if (s.afvoer) { const ax = s.afvoer.indexOf('links') === 0 ? 0 : L, ay = s.afvoer.indexOf('achter') > 0 ? 0 : B; const h0 = { voor: ax, achter: L - ax, links: ay, rechts: B - ay }[w], lw2 = s.lengte(w); hinder.push(h0, h0 < lw2 / 2 ? h0 + 900 : h0 - 900); }
      const keus = [0.5, 0.3, 0.7, 0.2, 0.8].map((f) => f * Lw).sort((p, q) => Math.min(1e9, ...hinder.map((h) => Math.abs(h - q))) - Math.min(1e9, ...hinder.map((h) => Math.abs(h - p))))[0];
      const m = gg.P(keus);
      const p = PP([m[0] + gg.n[0] * (s.t + 180), m[1] + gg.n[1] * (s.t + 180)]);
      H.t(p[0] + (v ? 1 : 0), p[1] + (v ? 0 : 1), ZIJDE[w].toUpperCase() + (w === s.deurWand ? ' (deur)' : ''), { pt: 5.5, vet: true, al: 'm', rot: v ? 90 : 0 });
    });
    // afvoer
    if (s.afvoer) {
      const x = s.afvoer.indexOf('links') === 0 ? ri.x0 + 160 : ri.x1 - 160, y = s.afvoer.indexOf('achter') > 0 ? ri.y0 + 160 : ri.y1 - 160;
      H.cirkel(X(x), Y(y), 1.5, { fill: '#fff', c: KL.oranje, w: 0.35 }); H.cirkel(X(x), Y(y), 0.8, { fill: KL.oranje, c: null });
      const rr = x < L / 2;
      H.regels(X(x) + (rr ? 3 : -3), Y(y) + (y < B / 2 ? 1 : -2.5), ['dakafvoer', 'naar ' + s.afvoerNaar], { pt: 5, kl: KL.oranjeD, al: rr ? 'l' : 'r' });
    }
    if (s.dak.vorm === 'zadel') { H.lijn(X(ri.x0), Y(B / 2), X(ri.x1), Y(B / 2), { w: 0.2, dash: [3, 1, 0.6, 1], c: '#777' }); H.t(X(ri.x1) - 2, Y(B / 2) - 1, 'nok', { pt: 5, al: 'r', kl: '#777' }); }
    // doorsnede A-A
    const kz = { voor: 'onder', achter: 'boven' }, hor0 = s.chalet === 'voor' ? 'achter' : 'voor';
    const ax = X(s.xA), top = Y(s.chalet === 'achter' ? -300 : 0) - (hor0 === 'achter' ? 30 : 6), bot = Y(s.chalet === 'voor' ? B + 300 : B) + (hor0 === 'voor' ? 30 : 6) + (s.naarBuiten && s.deurWand === hor0 ? s.db / sc : 0);
    void kz;
    H.lijn(ax, top, ax, bot, { w: 0.25, dash: [4, 1, 0.8, 1], c: KL.oranje });
    [top, bot].forEach((y) => { H.poly([[ax, y], [ax - 3, y - 1.2], [ax - 3, y + 1.2]], { fill: KL.oranje, c: null }); H.t(ax + 1.5, y + (y < oy ? -1 : 3), 'A', { pt: 7, vet: true, kl: KL.oranje }); });
    // maatvoering
    const kant = { voor: 'onder', achter: 'boven', links: 'links', rechts: 'rechts' };
    const hor = s.chalet === 'voor' ? 'achter' : 'voor', ver = s.chalet === 'rechts' ? 'links' : 'rechts';
    const extra = (w) => (s.naarBuiten && s.deurWand === w ? s.db / sc : 0) + 7;
    const keten = (w, delen, off) => {
      let acc = 0;
      delen.forEach((d) => {
        const gg = wandGeo(s, w), pa = gg.P(acc), pb = gg.P(acc + d), uu = [-gg.n[0], -gg.n[1]];
        const A1 = PP(pa), A2 = PP(pb);
        if (w === 'voor' || w === 'achter') H.maatH(A1[0], A2[0], A1[1] + uu[1] * off, A1[1], mm(d));
        else H.maatV(A1[1], A2[1], A1[0] + uu[0] * off, A1[0], mm(d));
        acc += d;
      });
    };
    let offH = extra(hor), offV = extra(ver);
    if (s.deurWand === hor || s.deurWand === ver) {
      const Lw = s.lengte(s.deurWand);
      keten(s.deurWand, [s.da, s.db, Lw - s.da - s.db], s.deurWand === hor ? offH : offV);
      if (s.deurWand === hor) offH += 7; else offV += 7;
    } else {
      const Lw = s.lengte(s.deurWand);
      keten(s.deurWand, [s.da, s.db, Lw - s.da - s.db], extra(s.deurWand));
    }
    keten(hor, [s.L], offH); keten(ver, [s.B], offV);
    void kant;
  }

  /* ---------- doorsnede A-A (dwars, gezien naar de linkerzijde) ---------- */
  function doorsnedeMaat(s, sc) { return { w: (s.B + 300 + 500) / sc + 40 + 26, h: (s.Hmax + 300) / sc + 14 + 20, ml: 40, mb: 20 }; }
  function doorsnede(H, s, x0, y0, sc) {
    const mt = doorsnedeMaat(s, sc), B = s.B, xs = s.xA;
    const ox = x0 + mt.ml + 500 / sc, gy = y0 + mt.h - mt.mb;
    const X = (u) => ox + u / sc, Z = (z) => gy - z / sc;
    const yOf = (u) => B - u;
    const top = (u) => s.zTop(xs, yOf(Math.max(0, Math.min(B, u))));
    const D = s.dak.d, BALK = 145;
    const voorEigen = s.eigen.voor, achterEigen = s.eigen.achter;
    const u0 = voorEigen ? -30 : 0, u1 = achterEigen ? B + 30 : B;
    // grond
    H.arceer(X(-600), Z(0), (B + 1200) / sc, 150 / sc, { gap: 1.2, rand: false, kl: '#b5bac0' });
    H.lijn(X(-600), Z(0), X(B + 600), Z(0), { w: 0.5 });
    // achtergrond: binnenkant linkerzijde
    const ib0 = voorEigen ? s.t : 0, ib1 = achterEigen ? B - s.t : B;
    const ond = (u) => top(u) - D - BALK;
    H.poly([[X(ib0), Z(0)], [X(ib1), Z(0)], [X(ib1), Z(ond(ib1))], [X(B / 2), Z(ond(B / 2))], [X(ib0), Z(ond(ib0))]], { fill: s.eigen.links ? '#f6efe0' : '#eef0f2', c: '#c9cdd2', w: 0.15 });
    H.t(X((ib0 + ib1) / 2), Z(Math.min(ond(ib0), ond(ib1), ond(B / 2))) + 4, s.eigen.links ? 'linkerzijde in aanzicht (binnenzijde ' + s.binnen + ')' : 'bestaande gevel chalet in aanzicht', { pt: 5, al: 'm', kl: KL.zacht });
    if (s.deurWand === 'links') {
      const da = B - s.da - s.db;
      H.rect(X(da) - 1, Z(s.dh) - 1, s.db / sc + 2, s.dh / sc + 1, { fill: s.kleur[1], c: null });
      H.rect(X(da), Z(s.dh), s.db / sc, s.dh / sc, { fill: '#55595f', c: '#2b2d31', w: 0.3 });
      H.t(X(da + s.db / 2), Z(s.dh / 2) - 1, 'deur in linkerzijde', { pt: 5.5, vet: true, al: 'm', kl: '#fff' });
      H.t(X(da + s.db / 2), Z(s.dh / 2) + 2, s.db + ' x ' + s.dh, { pt: 5.5, al: 'm', kl: '#fff' });
      H.maatV(Z(0), Z(s.dh), X(da + s.db) + 4, null, mm(s.dh));
    }
    s.roosters.filter((r) => r.wand === 'links').forEach((r) => {
      const u = B - r.s - 200, z = r.hoog ? ond(u) - 250 - 100 : 150;
      H.rect(X(u), Z(z + 100), 200 / sc, 100 / sc, { fill: KL.rooster, c: KL.oranjeD, w: 0.15 });
    });
    // wanden (doorgesneden)
    const wand = (uBuiten, richting) => {
      const lagen = [[0, s.tB, s.kleur[0]], [s.tB, s.tB + s.tR, s.isolatie ? KL.iso : KL.regel]];
      if (s.tI) lagen.push([s.tB + s.tR, s.t, KL.binnen]);
      lagen.forEach((l) => {
        const a = uBuiten + richting * l[0], b = uBuiten + richting * l[1];
        const ua = Math.min(a, b), ub = Math.max(a, b), zt = ond(uBuiten + richting * s.t / 2);
        H.rect(X(ua), Z(zt), (ub - ua) / sc, zt / sc, { fill: l[2], c: '#5b6066', w: 0.15 });
      });
      const zt = ond(uBuiten);
      H.rect(X(Math.min(uBuiten, uBuiten + richting * s.t)), Z(44), s.t / sc, 44 / sc, { fill: '#9b7b4c', c: '#5b6066', w: 0.15 }); // onderregel
      // boeiboord
      H.rect(X(uBuiten - richting * 22) - (richting > 0 ? 0 : 0), Z(top(uBuiten)), 22 / sc * richting, (top(uBuiten) - zt + 20) / sc, { fill: KL.trim, c: null });
    };
    if (voorEigen) wand(0, 1);
    if (achterEigen) wand(B, -1);
    // chalet
    const chU = s.chalet === 'achter' ? B : s.chalet === 'voor' ? -250 : null;
    if (chU != null) {
      H.arceer(X(chU), Z(s.Hmax + 300), 250 / sc, (s.Hmax + 300) / sc, { fill: '#eef0f2' });
      H.t(X(chU + 125) + 1, Z((s.Hmax + 300) / 2), 'BESTAANDE GEVEL CHALET', { pt: 5, vet: true, al: 'm', rot: 90, kl: '#6d737a' });
    }
    // dak: balken + beschot + bedekking (gemonsterd langs u)
    const us = [u0, 0, B / 4, B / 2, 3 * B / 4, B, u1].filter((u, i, a) => u >= u0 && u <= u1 && a.indexOf(u) === i).sort((a, b) => a - b);
    const band = (van, tot, kl, lw) => H.poly(us.map((u) => [X(u), Z(top(u) - van)]).concat(us.slice().reverse().map((u) => [X(u), Z(top(u) - tot)])), { fill: kl, c: '#5b6066', w: lw || 0.15 });
    const ub0 = voorEigen ? 0 : 0, ub1 = achterEigen ? B : B;
    void ub0; void ub1;
    band(D, D + BALK, '#e4cfa4');
    band(0, D, KL.regel);
    H.poly(us.map((u) => [X(u), Z(top(u))]), { open: true, w: 0.7, c: KL.trim });
    if (voorEigen) H.rect(X(-40), Z(top(0) + 15), 40 / sc, 60 / sc, { fill: KL.trim, c: null });
    if (achterEigen) H.rect(X(B), Z(top(B) + 15), 40 / sc, 60 / sc, { fill: KL.trim, c: null });
    if (chU != null && s.dak.vorm !== 'zadel') { // opstand tegen chalet
      const uc = s.chalet === 'achter' ? B : 0, zz = top(uc);
      H.lijn(X(uc) + (s.chalet === 'achter' ? -0.3 : 0.3), Z(zz), X(uc) + (s.chalet === 'achter' ? -0.3 : 0.3), Z(zz + 150), { w: 0.7, c: KL.trim });
    }
    // labels links (wandopbouw) en rechts (dakopbouw)
    const lx = x0 + 2, uw = voorEigen ? s.tB / 2 : (achterEigen ? B - s.tB / 2 : B / 2);
    let ly = Z(s.H * 0.55);
    H.regels(lx, ly, breek(s.buiten, 5.5, 38), { pt: 5.5 }); H.wijzer(lx + 38, ly - 1, X(uw), Z(s.H * 0.5));
    ly = Z(ond(B * 0.25)) + 2;
    H.regels(lx, ly, ['dakbalken 44 x ' + BALK, 'h.o.h. ca. 600'], { pt: 5.5 }); H.wijzer(lx + 22, ly - 1, X(B * 0.25), Z(top(B * 0.25) - D - BALK / 2));
    ly = Z(s.H * 0.3);
    H.regels(lx, ly, ['regelwerk 44 x ' + s.tR + (s.isolatie ? ' + isolatie 70 mm' : ''), s.tI ? 'binnen: ' + s.binnen : 'binnen: geen'], { pt: 5.5 }); H.wijzer(lx + 38, ly - 1, X(voorEigen ? s.tB + s.tR / 2 : B - s.tB - s.tR / 2), Z(s.H * 0.28));
    const dakR = [s.dak.bedekking, s.dak.vorm === 'zadel' ? 'dakbeschot / panlatten' : 'dakbeschot underlayment 18 mm', s.dak.vorm === 'plat' ? 'afschotregels ca. 15 mm/m naar ' + s.afschot : s.dak.naam.toLowerCase()];
    const rx = X(B * 0.55), ry = y0 + 4;
    H.regels(rx, ry, dakR, { pt: 5.5 }); H.wijzer(rx - 1, ry + 2, X(B * 0.62), Z(top(B * 0.62)));
    if (chU != null && s.dak.vorm !== 'zadel') { const cx = X((s.chalet === 'achter' ? B + 250 : 0)) + 2; H.regels(cx, Z(s.Hmax + 200), ['EPDM opstand', 'min. 150 mm', 'onder gevelbekleding'], { pt: 5 }); }
    H.regels(X(B * 0.62), Z(0) + 11, ['peil = bk ' + s.vloer, 'onderregel geïmpregneerd op DPC/stelstrook'], { pt: 5.5 }); H.wijzer(X(B * 0.62) - 1, Z(0) + 10, X(B * 0.62 - 150), Z(0));
    // maten
    H.maatH(X(0), X(B), Z(0) + 6, null, mm(B));
    H.maatV(Z(0), Z(top(0)), X(-430), null, mm(top(0)));
    if (s.dak.vorm !== 'plat') H.maatV(Z(0), Z(s.Hmax), X(-300), null, mm(s.Hmax));
  }

  /* ---------- aanzicht van één wand ---------- */
  function aanzichtMaat(s, w, sc) {
    const ml = 6 + (hoekChalet(s, w, 0) ? 250 : 60) / sc, mr = 12 + (w === s.deurWand ? 6 : 0) + (s.dak.vorm !== 'plat' ? 6 : 0) + (hoekChalet(s, w, 1) ? 250 : 0) / sc;
    return { w: s.lengte(w) / sc + ml + mr, h: (s.Hmax + 150) / sc + 14 + 28, ml: ml, mt: 14 };
  }
  function aanzicht(H, s, w, x0, y0, sc) {
    const mt = aanzichtMaat(s, w, sc), g = wandGeo(s, w), Lw = s.lengte(w);
    const ox = x0 + mt.ml, gy = y0 + mt.mt + (s.Hmax + 150) / sc;
    const X = (a) => ox + a / sc, Z = (z) => gy - z / sc;
    const voorkant = (a) => s.zTop(...g.P(a));
    const achter = (a) => { const p = g.P(a); let m = 0; [0, 0.5, 1].forEach((f) => { m = Math.max(m, s.zTop(p[0] + g.n[0] * g.diep * f, p[1] + g.n[1] * g.diep * f)); }); return m; };
    const SS = [0, Lw / 2, Lw], TRIM = s.dak.d + 145 + 20;
    const ch0 = hoekChalet(s, w, 0), ch1 = hoekChalet(s, w, 1);
    // grond
    H.arceer(X(-500), Z(0), (Lw + 1000) / sc, 120 / sc, { gap: 1.2, rand: false, kl: '#b5bac0' });
    // dakvlak dat je erachter ziet
    if (SS.some((a) => achter(a) > voorkant(a) + 5)) H.poly(SS.map((a) => [X(a), Z(achter(a))]).concat(SS.slice().reverse().map((a) => [X(a), Z(voorkant(a))])), { fill: s.dak.vorm === 'zadel' ? '#5d6168' : '#7d8288', c: KL.trim, w: 0.3 });
    // gevel
    H.poly([[X(0), Z(0)], [X(Lw), Z(0)]].concat(SS.slice().reverse().map((a) => [X(a), Z(voorkant(a) - TRIM + 5)])), { fill: s.kleur[0], c: null });
    if (s.planken) {
      if (s.staand) for (let a = s.plankB; a < Lw - 10; a += s.plankB) H.lijn(X(a), Z(0), X(a), Z(voorkant(a) - TRIM), { w: 0.15, c: s.kleur[1] });
      else for (let z = s.plankB; z < s.Hmax; z += s.plankB) {
        let a0 = null, a1 = null;
        for (let i = 0; i <= 200; i++) { const a = Lw * i / 200; if (voorkant(a) - TRIM > z) { if (a0 === null) a0 = a; a1 = a; } }
        if (a0 !== null) H.lijn(X(a0), Z(z), X(a1), Z(z), { w: 0.15, c: s.kleur[1] });
      }
    }
    // hoeklatten
    if (!ch0) H.rect(X(0), Z(voorkant(0) - TRIM), 44 / sc, (voorkant(0) - TRIM) / sc, { fill: s.kleur[0], c: s.kleur[1], w: 0.15 });
    if (!ch1) H.rect(X(Lw - 44), Z(voorkant(Lw) - TRIM), 44 / sc, (voorkant(Lw) - TRIM) / sc, { fill: s.kleur[0], c: s.kleur[1], w: 0.15 });
    // daktrim / boeiboord / windveer
    const e0 = ch0 ? 0 : -30, e1 = ch1 ? Lw : Lw + 30;
    const top = (a) => voorkant(Math.max(0, Math.min(Lw, a)));
    const ts = [e0, 0, Lw / 2, Lw, e1].filter((a, i, arr) => arr.indexOf(a) === i);
    H.poly(ts.map((a) => [X(a), Z(top(a) + 10)]).concat(ts.slice().reverse().map((a) => [X(a), Z(top(a) - TRIM + 5)])), { fill: KL.trim, c: null });
    // omtrek
    H.poly([[X(0), Z(0)], [X(Lw), Z(0)]].concat(SS.slice().reverse().map((a) => [X(a), Z(voorkant(a) - TRIM + 5)])), { c: '#1b1c1f', w: 0.35 });
    // chalet
    const chH = s.Hmax + 150;
    if (ch0) { H.arceer(X(-250), Z(chH), 250 / sc, chH / sc, { fill: '#eef0f2' }); H.t(X(-125) + 1, Z(chH / 2), 'gevel chalet', { pt: 5, al: 'm', rot: 90, kl: '#6d737a' }); }
    if (ch1) { H.arceer(X(Lw), Z(chH), 250 / sc, chH / sc, { fill: '#eef0f2' }); H.t(X(Lw + 125) + 1, Z(chH / 2), 'gevel chalet', { pt: 5, al: 'm', rot: 90, kl: '#6d737a' }); }
    H.lijn(X(-500), Z(0), X(Lw + 500), Z(0), { w: 0.5 });
    const onder = []; // labels onder de tekening
    // deur
    if (w === s.deurWand) {
      const a = s.da, b = a + s.db;
      H.rect(X(a - 40), Z(s.dh + 40), (s.db + 80) / sc, (s.dh + 40) / sc, { fill: '#26282c', c: null });
      H.rect(X(a), Z(s.dh), s.db / sc, s.dh / sc, { fill: s.kleur[0], c: '#1b1c1f', w: 0.3 });
      if (s.planken) {
        if (s.staand) for (let x = a + s.plankB; x < b - 10; x += s.plankB) H.lijn(X(x), Z(0), X(x), Z(s.dh), { w: 0.15, c: s.kleur[1] });
        else for (let z = s.plankB; z < s.dh - 10; z += s.plankB) H.lijn(X(a), Z(z), X(b), Z(z), { w: 0.15, c: s.kleur[1] });
      }
      const sch = s.scharnierLinks ? a : b, gr = s.scharnierLinks ? b : a;
      const st = { w: 0.2, c: '#e8a050', dash: s.naarBuiten ? null : [1.2, 0.8] };
      H.lijn(X(gr), Z(s.dh), X(sch), Z(s.dh / 2), st); H.lijn(X(gr), Z(0), X(sch), Z(s.dh / 2), st);
      const kh = s.scharnierLinks ? b - 90 : a + 60;
      H.rect(X(kh), Z(1080), 30 / sc, 160 / sc, { fill: '#9aa0a6', c: null });
      [300, s.dh - 400].forEach((z) => H.rect(X(sch + (s.scharnierLinks ? 10 : -60)), Z(z + 100), 50 / sc, 100 / sc, { fill: '#9aa0a6', c: null }));
      H.maatH(X(0), X(a), Z(0) + 6, null, mm(a)); H.maatH(X(a), X(b), Z(0) + 6, null, mm(s.db)); H.maatH(X(b), X(Lw), Z(0) + 6, null, mm(Lw - b));
      onder.push({ a: (a + b) / 2, z: s.dh * 0.35, r: ['deur ' + s.db + ' x ' + s.dh + ', bekleed met', 'zelfde bekleding, ' + (s.naarBuiten ? 'naar buiten' : 'naar binnen') + ',', 'scharnieren ' + (s.scharnierLinks ? 'links' : 'rechts')] });
    }
    // roosters
    s.roosters.forEach((r) => {
      if (r.wand !== w) return;
      const z = r.hoog ? voorkant(r.s + 100) - TRIM - 150 - 100 : 150;
      H.rect(X(r.s), Z(z + 100), 200 / sc, 100 / sc, { fill: KL.rooster, c: KL.oranjeD, w: 0.2 });
      [25, 50, 75].forEach((d) => H.lijn(X(r.s + 15), Z(z + d), X(r.s + 185), Z(z + d), { w: 0.12, c: '#fff' }));
      onder.push({ a: r.s + 100, z: z + 50, r: ['ventilatierooster 200 x 100', 'onderkant ' + mm(z) + ' mm boven peil'] });
    });
    // maten
    const tmax = Math.max(...SS.map(achter), ...SS.map(voorkant));
    H.maatH(X(0), X(Lw), Z(tmax) - 6, null, mm(Lw));
    const xr = X(Lw) + (ch1 ? 250 / sc : 0) + 5;
    let xv = xr;
    if (w === s.deurWand) { H.maatV(Z(0), Z(s.dh), xv, null, mm(s.dh)); xv += 6; }
    H.maatV(Z(0), Z(voorkant(Lw)), xv, null, mm(voorkant(Lw)));
    if (tmax > voorkant(Lw) + 5) H.maatV(Z(0), Z(tmax), xv + 6, null, mm(tmax));
    // labels
    const kx = x0 + 2, ky = y0 + 6;
    H.regels(kx, ky, breek(s.buiten, 5.5, Math.max(40, mt.w - 14)), { pt: 5.5 });
    H.wijzer(kx + 10, ky + 1, X(Lw * 0.22), Z(Math.min(voorkant(Lw * 0.22) - TRIM - 300, s.H * 0.6)));
    onder.sort((p, q) => p.a - q.a);
    let vorige = -1e9;
    onder.forEach((o) => {
      let x = Math.max(X(o.a) - 10, x0 + 2); if (x < vorige + 42) x = vorige + 42; vorige = x;
      const y = Z(0) + 16;
      H.regels(x, y, o.r, { pt: 5.2 }); H.wijzer(x - 0.5, y - 1.5, X(o.a), Z(o.z));
    });
  }

  /* ---------- blad: kader, titelblok, vakken ---------- */
  function kader(H, s, blad, aantal, sub) {
    H.rect(10, 10, 400, 277, { w: 0.5 });
    H.t(15, 284.5, BEDRIJF, { pt: 5.5, kl: KL.zacht });
    const tx = 263, ty = 214, tw = 142, th = 68;
    H.rect(tx, ty, tw, th, { fill: '#ffffff', c: '#9aa0a6', w: 0.3 });
    if (logo) H.beeld(logo, tx + 3, ty + 3.5, 41.8, 10);
    H.t(tx + tw - 3, ty + 8, 'BOUWTEKENING BERGING', { pt: 10, vet: true, al: 'r' });
    H.t(tx + tw - 3, ty + 12.5, sub, { pt: 6.5, al: 'r', kl: KL.oranjeD });
    H.lijn(tx, ty + 16, tx + tw, ty + 16, { w: 0.6, c: KL.oranje });
    const rij = [['Project', s.project], ['Locatie', s.locatie || '-'], ['Opdrachtgever', s.opdrachtgever || '-'],
      ['Offerte / werkorder', [s.offerte, s.wo].filter(Boolean).join('  /  ') || '-'], ['Datum', s.datum],
      ['Schaal', (s.schalen.length > 1 ? s.schalen.map((x) => '1:' + x).join(' en ') : '1:' + s.schalen[0]) + ' (op A3)      Maten in mm'],
      ['Status', s.aannames.some((a) => /niet (helemaal )?ingevuld/.test(a)) ? 'CONCEPT  -  aannames ter controle' : 'TER CONTROLE']];
    rij.forEach((r, i) => {
      const y = ty + 22 + i * 5.2;
      H.t(tx + 3, y, r[0], { pt: 6.5, kl: KL.zacht });
      let v = r[1], pt = 6.5; while (pt > 4.6 && breedte(v, pt, i === 6) > tw - 40) pt -= 0.3;
      H.t(tx + 37, y, v, { pt: pt, vet: i === 6 });
    });
    H.t(tx + tw - 3, ty + th - 3, 'Blad ' + blad + '/' + aantal, { pt: 11, vet: true, al: 'r' });
  }
  function vak(H, x, y, w, h, titel, regels, oranje) {
    H.rect(x, y, w, h, { fill: oranje ? '#fef4ea' : '#f2f3f5', c: oranje ? KL.oranje : null, w: 0.3 });
    H.rect(x, y, 1.2, h, { fill: oranje ? KL.oranje : '#3b3e44', c: null });
    H.t(x + 4, y + 5.5, titel, { pt: 7, vet: true });
    let pt = 6.2, lijst;
    for (;;) {
      lijst = []; regels.forEach((r) => breek(r.t, pt, w - 8 - (r.n ? 3.5 : 0)).forEach((b, i) => lijst.push({ t: b, n: i === 0 ? r.n : '' })));
      if (lijst.length * pt * PT * 1.35 <= h - 10 || pt <= 4.4) break;
      pt -= 0.2;
    }
    const lh = pt * PT * 1.35;
    lijst.forEach((r, i) => {
      if (r.n) H.t(x + 4, y + 10 + i * lh, r.n, { pt: pt });
      H.t(x + 4 + (regels.some((q) => q.n) ? 3.5 : 0), y + 10 + i * lh, r.t, { pt: pt });
    });
  }
  function materialen(s) {
    const r = [];
    r.push('Gevelbekleding: ' + s.buiten + ', rondom' + (s.chalet ? ' (niet aan de chaletzijde)' : ''));
    if (s.planken) r.push('Hoeken: hoeklatten in kleur bekleding');
    r.push('Wanden: regelwerk 44 x ' + s.tR + ' mm, h.o.h. ca. 600, onder- en bovenregel');
    r.push('Isolatie: ' + (s.isolatie ? 'wanden en dak, 70 mm (dampremmende folie binnenzijde)' : 'geen'));
    r.push('Binnenzijde wanden: ' + s.binnen);
    r.push('Dak: ' + s.dak.naam.toLowerCase() + ', ' + s.dak.bedekking + ', op balken 44 x 145 mm h.o.h. ca. 600');
    r.push('Dakrand: ' + (s.dak.vorm === 'zadel' ? 'windveren + goten' : 'boeiboord + aluminium daktrim'));
    r.push('Dakafvoer: ' + (s.afvoer ? '1 uitloop ' + s.afvoer.replace(/(links|rechts)/, '$1 ') + ', naar ' + s.afvoerNaar : 'geen'));
    r.push('Deur: ' + s.db + ' x ' + s.dh + ' mm in de ' + ZIJDE[s.deurWand] + ', ' + (s.naarBuiten ? 'naar buiten' : 'naar binnen') + ' draaiend, scharnieren ' + (s.scharnierLinks ? 'links' : 'rechts'));
    r.push('Ventilatie: ' + (s.roosters.length ? s.roosters.length + ' rooster' + (s.roosters.length > 1 ? 's' : '') + ' 200 x 100 mm (zie aanzichten)' : 'geen roosters'));
    r.push('Elektra: ' + (s.elektra ? 'ja, aanleg en plek verlichting/wcd in overleg' : 'geen'));
    r.push('Vloer: ' + s.vloer);
    return r.map((t) => ({ t: t }));
  }
  function legenda(H, s, x, y) {
    H.t(x, y, 'Legenda wandopbouw (van buiten naar binnen):', { pt: 6.5, vet: true });
    const it = [[s.kleur[0], s.buiten.split(',')[0]], [s.isolatie ? KL.iso : KL.regel, 'regelwerk 44 x ' + s.tR + (s.isolatie ? ' + isolatie' : '')]];
    if (s.tI) it.push([KL.binnen, s.binnen]);
    it.push([KL.rooster, 'ventilatierooster']);
    let cx = x;
    it.forEach((i) => {
      H.rect(cx, y + 2.5, 7, 3, { fill: i[0], c: '#5b6066', w: 0.15 });
      const t = i[1].length > 42 ? i[1].slice(0, 40) + '…' : i[1];
      H.t(cx + 9, y + 5, t, { pt: 5.8 }); cx += 13 + breedte(t, 5.8);
    });
    H.t(x, y + 10, 'Totale wanddikte ca. ' + s.t + ' mm.' + (s.isolatie ? '' : ' Geen isolatie.') + (s.elektra ? ' Met elektra.' : ' Geen elektra.'), { pt: 5.8, kl: KL.zacht });
  }

  /* ---------- alle bladen ---------- */
  function tekenAlles(P, s) {
    const H = hulp(P);
    const MAXW = 390, MAXH1 = 170, MAXH = 182, X0 = 15, Y0 = 18, GAP = 6;
    // views met schaal (1:25, anders 1:50 als hij niet past)
    const views = [];
    const maak = (soort, w, titel, sub) => {
      let sc = 25, m = soort === 'plat' ? plattegrondMaat(s, sc) : soort === 'door' ? doorsnedeMaat(s, sc) : aanzichtMaat(s, w, sc);
      if (m.w > MAXW || m.h > (soort === 'plat' ? MAXH1 : MAXH)) { sc = 50; m = soort === 'plat' ? plattegrondMaat(s, sc) : soort === 'door' ? doorsnedeMaat(s, sc) : aanzichtMaat(s, w, sc); }
      views.push({ soort: soort, w: w, sc: sc, bw: m.w, bh: m.h, titel: titel, sub: 'schaal 1:' + sc + '  -  ' + sub });
    };
    maak('plat', null, 'PLATTEGROND', 'maten buitenwerks');
    maak('door', null, 'DOORSNEDE A-A', 'gezien naar de linkerzijde');
    s.wanden.forEach((w) => {
      const rr = s.roosters.filter((r) => r.wand === w);
      maak('aanz', w, AANZICHT[w] + ' - ' + ZIJDE[w].toUpperCase(), (w === s.deurWand ? 'met deur' : 'zonder deur') + (rr.length ? ', ' + rr.map((r) => 'rooster ' + (r.hoog ? 'hoog' : 'laag')).join(', ') : ''));
    });
    s.schalen = views.map((v) => v.sc).filter((v, i, a) => a.indexOf(v) === i);
    // inpakken: per blad één rij
    const bladen = []; let rij = null, bx = 0;
    views.forEach((v, i) => {
      const nieuw = !rij || bx + v.bw > MAXW + 0.5 || (bladen.length === 1 && (i === 2 || v.bh > MAXH1));
      if (nieuw) { rij = []; bladen.push(rij); bx = 0; }
      rij.push(Object.assign(v, { x: bx })); bx += v.bw + GAP;
    });
    bladen.forEach((rij2, bi) => {
      P.pagina();
      const vrij = MAXW - rij2.reduce((t, v) => t + v.bw, 0) - GAP * (rij2.length - 1);
      const tussen = rij2.length > 1 ? Math.min(30, vrij / (rij2.length - 1)) : 0;
      let x = X0;
      rij2.forEach((v) => {
        H.kop(x + 2, Y0 + 4, v.titel, v.sub);
        const y = Y0 + 12 + Math.max(0, ((bi === 0 ? MAXH1 : MAXH) - v.bh) / 2);
        if (v.soort === 'plat') plattegrond(H, s, x, y, v.sc);
        else if (v.soort === 'door') doorsnede(H, s, x, y, v.sc);
        else aanzicht(H, s, v.w, x, y, v.sc);
        x += v.bw + GAP + tussen;
      });
      if (bi === 0) {
        legenda(H, s, 16, 203);
        vak(H, 15, 214, 120, 68, 'Materiaalomschrijving', materialen(s));
        vak(H, 139, 214, 120, 68, 'Aannames (niet ingevuld of afgeleid, graag controleren)', s.aannames.map((a, i) => ({ t: a, n: (i + 1) + '.' })), true);
        kader(H, s, 1, bladen.length, rij2.length > 1 ? 'Plattegrond, doorsnede A-A, materialen' : 'Plattegrond, materialen');
      } else {
        const tl = [];
        if (s.opmerking) tl.push({ t: s.opmerking });
        tl.push({ t: 'Aanzichten van buitenaf. ' + (s.chalet ? 'De ' + ZIJDE[s.chalet] + ' sluit aan op de bestaande gevel van het chalet en heeft geen eigen bekleding. ' : '') + 'Bekleding: ' + s.buiten + '. Dak: ' + s.dak.naam.toLowerCase() + '.' });
        tl.push({ t: 'Alle maten in mm, buitenwerks. Vóór uitvoering ter plaatse controleren. Aannames: zie blad 1.' });
        vak(H, 15, 214, 244, 68, 'Toelichting', tl);
        kader(H, s, bi + 1, bladen.length, bladen.length > 2 ? 'Aanzichten (' + bi + ')' : rij2.some((v) => v.soort === 'door') ? 'Doorsnede en aanzichten' : 'Aanzichten');
      }
    });
    return bladen.length;
  }

  /* ---------- logo laden ---------- */
  let logo = null;
  async function laadLogo() {
    if (logo) return;
    try {
      const b = await (await fetch('icons/logo-pdf.png')).blob();
      logo = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(b); });
    } catch (e) { logo = null; }
  }
  let jspdfBelofte = null;
  function laadJsPdf() {
    if (window.jspdf) return Promise.resolve();
    if (!jspdfBelofte) jspdfBelofte = new Promise((ok, nee) => {
      const sc = document.createElement('script'); sc.src = 'lib/jspdf.umd.min.js'; sc.onload = ok; sc.onerror = () => { jspdfBelofte = null; nee(new Error('jsPDF')); };
      document.head.appendChild(sc);
    });
    return jspdfBelofte;
  }

  /* ---------- scherm ---------- */
  const VELDEN = ['Wo', 'Offerte', 'Locatie', 'Opdrachtgever', 'Project', 'Lengte', 'Breedte', 'Hoogte', 'Chalet', 'DeurWand', 'DeurPlek', 'DeurAfstand', 'DeurB', 'DeurH', 'Draai',
    'Buiten', 'Binnen', 'Dak', 'HoogteLaag', 'Afvoer', 'AfvoerNaar', 'Roosters', 'Elektra', 'Isolatie', 'Vloer', 'Opmerking'];
  function bewaar() { const o = {}; VELDEN.forEach((v) => { o[v] = veld(v); }); try { localStorage.setItem(OPSLAG, JSON.stringify(o)); } catch (e) { /* vol */ } }
  function herstel() { let o = {}; try { o = JSON.parse(localStorage.getItem(OPSLAG) || '{}'); } catch (e) { o = {}; } VELDEN.forEach((v) => { if ($('bt' + v) && o[v] != null) $('bt' + v).value = o[v]; }); }
  function zichtbaar() {
    $('btHoogteLaagRij').hidden = !/^(lessenaar|zadel)/.test(veld('Dak'));
    $('btHoogteLaagLabel').firstChild.textContent = /^zadel/.test(veld('Dak')) ? 'Goothoogte (mm) ' : 'Hoogte laagste kant (mm) ';
    $('btDeurAfstandRij').hidden = veld('DeurPlek') !== 'maat';
  }
  let wacht = null, klaar = false;
  function voorbeeld() {
    clearTimeout(wacht);
    wacht = setTimeout(() => {
      if (!klaar) return;
      try {
        const s = specificatie(), P = svgPen();
        tekenAlles(P, s);
        $('btVoorbeeld').innerHTML = P.svg().join('');
        $('btAannames').textContent = s.aannames.length > 5 ? (s.aannames.length - 4) + ' punten zijn aangenomen (zie het oranje vak op de tekening).' : '';
      } catch (e) { $('btVoorbeeld').innerHTML = '<div class="leeg">Tekenen lukte niet: ' + BH().esc(e.message) + '</div>'; console.error(e); }
    }, 250);
  }
  function bestandsnaam(s) {
    const loc = (s.locatie.split(',')[0] || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    return ['Bouwtekening_berging', s.wo, loc].filter(Boolean).join('_') + '.pdf';
  }
  function maakPdf() {
    const s = specificatie(), P = pdfPen('Bouwtekening berging' + (s.wo ? ' - ' + s.wo : ''));
    tekenAlles(P, s);
    return { s: s, doc: P.doc, naam: bestandsnaam(s) };
  }
  async function download() {
    try {
      await laadJsPdf(); await laadLogo();
      const r = maakPdf();
      r.doc.save(r.naam);
    } catch (e) { BH().toast('PDF maken lukte niet'); console.error(e); }
  }
  async function mail() {
    const email = veld('Email').replace(/\s+/g, '').toLowerCase();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email)) { BH().toast('Vul een goed e-mailadres in'); $('btEmail').focus(); return; }
    try { await laadJsPdf(); await laadLogo(); } catch (e) { BH().toast('PDF maken lukte niet'); return; }
    const r = maakPdf();
    const pdf = r.doc.output('datauristring').split(',')[1];
    const res = await BH().api(BH().metSleutel({ actie: 'bouwtekening', email: email, bericht: veld('Bericht'), wo: r.s.wo, locatie: r.s.locatie, bestandsnaam: r.naam, pdf: pdf }));
    if (!res || !res.ok) { BH().toast((res && res.fout) || 'Mailen lukte niet'); return; }
    BH().toast(res.melding || 'Gemaild');
  }
  function leeg() {
    VELDEN.forEach((v) => { if ($('bt' + v)) $('bt' + v).value = ''; });
    $('btProject').value = 'Realiseren berging';
    bewaar(); zichtbaar(); voorbeeld();
  }

  /* ---------- foto van schets of opname -> AI vult de velden ---------- */
  function verklein(bestand) {
    return new Promise((ok, nee) => {
      const rd = new FileReader(), img = new Image();   // data-URL: de CSP staat geen blob: toe
      img.onload = () => {
        const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => nee(new Error('foto'));
      rd.onload = () => { img.src = rd.result; }; rd.onerror = () => nee(new Error('foto'));
      rd.readAsDataURL(bestand);
    });
  }
  async function fotoGekozen() {
    const lijst = Array.from($('btFotoIn').files || []).slice(0, 4); $('btFotoIn').value = '';
    if (!lijst.length) return;
    let fotos;
    try { fotos = await Promise.all(lijst.map(verklein)); } catch (e) { BH().toast('Foto openen lukte niet'); return; }
    $('btFotoTip').hidden = false; $('btFotoTip').textContent = 'Foto wordt gelezen… (duurt ongeveer 20 seconden)';
    const r = await BH().api(BH().metSleutel({ actie: 'bouwtekeningFoto', fotos: fotos }));
    if (!r || !r.ok) { $('btFotoTip').textContent = (r && r.fout) || 'Foto uitlezen lukte niet.'; return; }
    const v = r.velden || {}; let n = 0;
    Object.keys(v).forEach((k) => {
      const el = $('bt' + k); if (!el || VELDEN.indexOf(k) < 0) return;
      if (el.tagName === 'SELECT' && !Array.from(el.options).some((o) => o.value === v[k])) return;
      el.value = v[k]; n++;
    });
    bewaar(); zichtbaar(); voorbeeld();
    $('btFotoTip').textContent = n + ' velden ingevuld uit de foto. Controleer ze even.' + (r.navragen && r.navragen.length ? ' Niet goed leesbaar: ' + r.navragen.join('; ') + '.' : '');
  }

  let gestart = false;
  async function open() {
    if (!gestart) {
      gestart = true;
      herstel(); zichtbaar();
      $('schermTekening').addEventListener('input', (e) => { if (e.target.id === 'btEmail' || e.target.id === 'btBericht' || e.target.id === 'btFotoIn') return; bewaar(); zichtbaar(); voorbeeld(); });
      $('schermTekening').addEventListener('change', (e) => { if (e.target.id === 'btFotoIn') return; bewaar(); zichtbaar(); voorbeeld(); });
      $('btFoto').addEventListener('click', () => $('btFotoIn').click());
      $('btFotoIn').addEventListener('change', fotoGekozen);
      $('btDownload').addEventListener('click', download);
      $('btMail').addEventListener('click', mail);
      $('btLeeg').addEventListener('click', () => { if (confirmLeeg()) leeg(); });
    }
    try { await laadJsPdf(); await laadLogo(); klaar = true; voorbeeld(); }
    catch (e) { $('btVoorbeeld').innerHTML = '<div class="leeg">Tekenmodule laden lukte niet. Verbinding?</div>'; }
  }
  let leegZeker = 0;
  function confirmLeeg() {
    if (Date.now() - leegZeker < 4000) return true;
    leegZeker = Date.now(); BH().toast('Tik nog een keer om alles leeg te maken'); return false;
  }

  window.TEKENING = { open: open, _specificatie: specificatie, _maakPdf: maakPdf, _laad: () => laadJsPdf().then(laadLogo) };
})();
