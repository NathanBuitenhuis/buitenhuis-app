/* Buitenhuis app – Onderhouds- en keuringschecklist stacaravans / chalets.
   Zelfde onderdelen als het papieren formulier. Per regel één tik op Goed / Vervangen / Repareren / …
   Alles wordt meteen op de tablet bewaard, dus er gaat niets verloren als de app dichtgaat. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH || {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CONCEPT = 'bh_keuring_concept';
  const LIJST = 'bh_keuringen';

  /* ---------- het formulier ---------- */
  // Kolommen: A = onderdelen 1 t/m 5 (papier: "voor zover zichtbaar goed"), B = 6 en 7 (papier: "moet onderhoud").
  const KOLOM = {
    A: [['goed', 'Goed'], ['vervangen', 'Vervangen'], ['repareren', 'Repareren'], ['zichtbaar', 'Zichtbaar goed']],
    B: [['goed', 'Goed'], ['vervangen', 'Vervangen'], ['repareren', 'Repareren'], ['onderhoud', 'Onderhoud']],
  };
  const VOLUIT = { goed: 'Gecontroleerd en goed', vervangen: 'Te vervangen', repareren: 'Te repareren', zichtbaar: 'Voor zover zichtbaar goed', onderhoud: 'Moet onderhoud' };
  const r = (id, naam, extra) => Object.assign({ id: id, nr: id, naam: naam }, extra || {});
  const DELEN = [
    { nr: '1', titel: 'Onderstel', kol: 'A', rijen: [r('1.1', 'Chassisraam'), r('1.2', 'Stabilisatiepunten'), r('1.3', 'Onderzijde vloer'), r('1.4', 'Leidingen onder de vloer'), r('1.5', 'Waterpasstelling')] },
    { nr: '2', titel: 'Opbouw exterieur', kol: 'A', rijen: [r('2.1', 'Hemelwaterafvoeren'), r('2.2', 'Dak'), r('2.3', 'Gootbanen'), r('2.4', 'Boeidelen'), r('2.5', 'Buitenbekleding wanden'), r('2.6', 'Hoeklijsten / kitnaden'), r('2.7', 'Ramen'), r('2.8', 'Kitwerk glaslatten'), r('2.9', 'Deuren'), r('2.10', 'Kozijnen'), r('2.11', 'Hang- en sluitwerk'), r('2.12', 'Rookgasafvoeren'), r('2.13', 'Ventilatieopeningen'), r('2.14', 'Vochtmeting')] },
    { nr: '3', titel: 'Elektrische installatie', kol: 'A', rijen: [r('3.1', 'Aarding'), r('3.2', 'Zekeringenkast'), r('3.3', 'Aardlekschakelaar'), r('3.4', 'Conditie leidingen'), r('3.5', 'Wandcontactdozen / schakelaars')] },
    { nr: '4', titel: 'Waterinstallatie', kol: 'A', rijen: [r('4.1', 'Hoofdafsluiter'), r('4.2', 'Aftappunten'), r('4.3', 'Kranen'), r('4.4', 'Leidingen'), r('4.5', 'Afvoeren')] },
    { nr: '5', titel: 'Gasinstallatie', kol: 'A', rijen: [
      r('5.1', 'Gassoort', { keus: ['Aardgas', 'Propaan'] }),
      r('5.2', 'Vaste gasaansluiting?', { keus: ['Ja', 'Nee'] }),
      r('5.3', 'Gasfles(sen)', { jaartal: true }),
      r('5.4', 'Drukregelaar', { jaartal: true }),
      r('5.5', 'Gasslang(en)', { jaartal: true }),
      r('5.5c', 'Gasslang: conditie', { nr: '' }),
      r('5.5a', 'Gasslang: aansluitingen', { nr: '' }),
      r('5.5l', 'Gasslang: ligging', { nr: '' }),
    ] },
    { nr: '6', titel: 'Gastoestellen', kol: 'B', rijen: [
      { kop: '6.1 Kooktoestel' },
      r('6.1a', 'Thermische beveiliging', { nr: '6.1' }), r('6.1b', 'Afzuigkap', { nr: '' }), r('6.1c', 'Gasaansluiting', { nr: '' }),
      { kop: '6.2 CV-ketel' },
      r('6.2i', 'CV-ketel', { nr: '6.2', info: ['Merk', 'Type', 'Bouwjaar'] }),
      r('6.2a', 'Rookgasafvoer', { nr: '' }), r('6.2b', 'Gasaansluiting', { nr: '' }),
      { kop: '6.3 Kachel + geiser' },
      r('6.3gi', 'Geiser', { nr: '6.3', info: ['Merk', 'Type', 'Bouwjaar'] }),
      r('6.3ga', 'Rookgasafvoer geiser', { nr: '' }), r('6.3gb', 'Gasaansluiting geiser', { nr: '' }),
      r('6.3ki', 'Kachel', { nr: '', info: ['Merk', 'Type', 'Bouwjaar'] }),
      r('6.3ka', 'Rookgasafvoer kachel', { nr: '' }), r('6.3kb', 'Gasaansluiting kachel', { nr: '' }),
    ] },
    { nr: '7', titel: 'Interieur', kol: 'B', rijen: [r('7.1', 'Hang- en sluitwerk'), r('7.2', 'Plafond'), r('7.3', 'Vloer'), r('7.4', 'Kitnaden', { plek: true }), r('7.5', 'Tegelwerk', { plek: true }), r('7.6', 'Voegwerk', { plek: true })] },
  ];
  const PLEKKEN = ['keuken', 'badkamer', 'overig'];
  const KOPVELDEN = [
    ['merk', 'Merk'], ['type', 'Type'], ['chassis', 'Chassisnr.'], ['park', 'Park'], ['plaats', 'Plaatsnr.'],
    ['datum', 'Datum'], ['opdrachtgever', 'Opdrachtgever'], ['adres', 'Adres'], ['postcode', 'Postcode & woonplaats'], ['tel', 'Telefoon'],
  ];
  // Alleen regels met vinkjes tellen mee voor "zoveel van zoveel ingevuld".
  const VINKRIJEN = [];
  DELEN.forEach((d) => d.rijen.forEach((x) => { if (x.id && !x.keus && !x.info) VINKRIJEN.push(Object.assign({ deel: d }, x)); }));
  const perId = {};
  DELEN.forEach((d) => d.rijen.forEach((x) => { if (x.id) perId[x.id] = Object.assign({ deel: d }, x); }));

  /* ---------- toestand ---------- */
  let k = null;          // keuring in de maak
  let getekend = false;  // paraaf monteur
  let tekent = false;

  // Eigen vraagvenster (window.confirm werkt niet overal en ziet er op een tablet slecht uit).
  function vraag(tekst, ja, nee) {
    return new Promise((klaar) => {
      const el = document.createElement('div');
      el.className = 'venster kvraag';
      el.innerHTML = '<div class="vensterbinnen"><p>' + esc(tekst) + '</p><div class="keus2"><button type="button" class="tweede" data-v="0">' + esc(nee || 'Terug') + '</button><button type="button" class="hoofdknop" data-v="1">' + esc(ja) + '</button></div></div>';
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (e.target === el || b) { el.remove(); klaar(!!(b && b.dataset.v === '1')); } });
      document.body.appendChild(el);
    });
  }

  function vandaag() { const d = BH().data && BH().data(); return (d && d.vandaag) || new Date().toISOString().slice(0, 10); }
  function naamMonteur() { const d = BH().data && BH().data(); return (d && d.naam) || ''; }
  function leeg() {
    return { id: 'K' + Date.now(), wo: null, kop: { datum: vandaag() }, v: {}, bijz: '', eind: '', monteur: naamMonteur(), paraaf: '' };
  }
  function laad() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(CONCEPT) || 'null'); } catch (e) { c = null; }
    k = c && c.v ? c : leeg();
    if (!k.monteur) k.monteur = naamMonteur();
  }
  function bewaar() {
    if (!k) return;
    try { localStorage.setItem(CONCEPT, JSON.stringify(k)); } catch (e) { /* vol */ }
  }
  function lijst() { try { return JSON.parse(localStorage.getItem(LIJST) || '[]'); } catch (e) { return []; } }
  function bewaarLijst(l) {
    // Nieuwste eerst, maximaal 30 op de tablet. Lukt het niet (vol), dan de oudste weg.
    for (let n = Math.min(l.length, 30); n > 0; n -= 5) {
      try { localStorage.setItem(LIJST, JSON.stringify(l.slice(0, n))); return; } catch (e) { /* te groot */ }
    }
  }
  function v(id) { return k.v[id] || (k.v[id] = {}); }

  /* ---------- tekenen ---------- */
  function rijHtml(x, kol) {
    if (x.kop) return '<div class="ksub">' + esc(x.kop) + '</div>';
    const w = k.v[x.id] || {};
    const nr = x.nr ? '<span class="knr">' + esc(x.nr) + '</span>' : '';
    if (x.keus) {
      return '<div class="krij keus" data-id="' + x.id + '"><div class="klabel">' + nr + esc(x.naam) + '</div><div class="kknoppen k2">' +
        x.keus.map((o) => '<button type="button" class="kk' + (w.k === o ? ' aan neutraal' : '') + '" data-keus="' + esc(o) + '">' + esc(o) + '</button>').join('') + '</div></div>';
    }
    if (x.info) {
      return '<div class="krij info" data-id="' + x.id + '"><div class="klabel">' + nr + esc(x.naam) + '</div><div class="kinfo">' +
        x.info.map((f) => '<label>' + esc(f) + '<input data-info="' + esc(f) + '" value="' + esc((w.i || {})[f] || '') + '"' + (f === 'Bouwjaar' ? ' inputmode="numeric" maxlength="4"' : '') + '></label>').join('') + '</div></div>';
    }
    const fout = w.s === 'vervangen' || w.s === 'repareren' || w.s === 'onderhoud';
    return '<div class="krij' + (w.s ? ' ingevuld' : '') + '" data-id="' + x.id + '">' +
      '<div class="klabel">' + nr + '<span class="knaam">' + esc(x.naam) + '</span>' +
      (x.jaartal ? '<label class="kjaar">Jaartal<input data-jaar inputmode="numeric" maxlength="4" value="' + esc(w.j || '') + '"></label>' : '') + '</div>' +
      '<div class="kknoppen k4">' + KOLOM[kol].map((s) => '<button type="button" class="kk s-' + s[0] + (w.s === s[0] ? ' aan' : '') + '" data-s="' + s[0] + '">' + (s[0] === 'goed' ? '✔ ' : '') + esc(s[1]) + '</button>').join('') + '</div>' +
      (x.plek ? '<div class="kplek">' + PLEKKEN.map((p) => '<button type="button" class="' + ((w.p || []).indexOf(p) >= 0 ? 'aan' : '') + '" data-plek="' + p + '">' + p + '</button>').join('') + '</div>' : '') +
      '<input class="kopm" data-opm placeholder="Wat moet er gebeuren? (mag leeg)" value="' + esc(w.o || '') + '"' + (fout || w.o ? '' : ' hidden') + '>' +
      '</div>';
  }

  function teken() {
    // Kopgegevens
    $('kKop').innerHTML = KOPVELDEN.map((f) => '<label>' + esc(f[1]) + '<input data-kop="' + f[0] + '"' + (f[0] === 'datum' ? ' type="date"' : f[0] === 'tel' ? ' type="tel" inputmode="tel"' : '') +
      ' value="' + esc(k.kop[f[0]] || '') + '"></label>').join('');
    tekenWo();
    // Onderdelen
    $('kDelen').innerHTML = DELEN.map((d) => '<section class="blok kdeel" id="kdeel' + d.nr + '"><div class="kdeelkop"><h2>' + d.nr + '. ' + esc(d.titel) + '</h2>' +
      '<button type="button" class="kalles" data-alles="' + d.nr + '">✔ Rest goed</button></div>' +
      d.rijen.map((x) => rijHtml(x, d.kol)).join('') + '</section>').join('');
    $('kBijz').value = k.bijz || '';
    $('kMonteur').value = k.monteur || '';
    tekenEind();
    tekenVoortgang();
    setTimeout(wisParaaf, 30);
  }
  function tekenRij(id) {
    const x = perId[id], el = document.querySelector('#kDelen [data-id="' + id + '"]');
    if (!x || !el) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = rijHtml(x, x.deel.kol);
    el.replaceWith(tmp.firstChild);
  }
  function tekenWo() {
    $('kWoGekozen').hidden = !k.wo;
    $('kWoZoek').hidden = !!k.wo;
    $('kWoKeuze').hidden = !!k.wo;
    if (k.wo) $('kWoGekozen').innerHTML = '<div><b>' + esc(k.wo.nr) + '</b> · ' + esc(k.wo.klant || k.wo.titel || '') + '<div class="klein">' + esc([k.wo.adres, k.wo.plaats].filter(Boolean).join(' · ')) + '</div></div><button type="button" class="weg" id="kWoWeg" aria-label="Werkorder loskoppelen">×</button>';
  }
  function tekenEind() {
    document.querySelectorAll('#kEind [data-eind]').forEach((b) => b.classList.toggle('aan', b.dataset.eind === k.eind));
  }
  function telling() {
    const gedaan = VINKRIJEN.filter((x) => k.v[x.id] && k.v[x.id].s).length;
    const punten = VINKRIJEN.filter((x) => k.v[x.id] && /vervangen|repareren|onderhoud/.test(k.v[x.id].s || '')).length;
    return { gedaan: gedaan, totaal: VINKRIJEN.length, punten: punten };
  }
  function tekenVoortgang() {
    const t = telling();
    $('kTeller').textContent = t.gedaan + ' van ' + t.totaal + ' afgevinkt' + (t.punten ? ' · ' + t.punten + ' actiepunt' + (t.punten === 1 ? '' : 'en') : '');
    $('kBalkVol').style.width = Math.round((t.gedaan / t.totaal) * 100) + '%';
    DELEN.forEach((d) => {
      const rijen = d.rijen.filter((x) => x.id && !x.keus && !x.info);
      const klaar = rijen.every((x) => k.v[x.id] && k.v[x.id].s);
      const b = document.querySelector('#kNaar [data-naar="' + d.nr + '"]');
      if (b) b.classList.toggle('klaar', klaar);
    });
  }

  /* ---------- werkorder koppelen (vult de kop alvast in) ---------- */
  function zoekWo() {
    const d = BH().data && BH().data();
    const q = $('kWoZoek').value.trim().toLowerCase();
    if (!d || q.length < 2) { $('kWoKeuze').innerHTML = ''; return; }
    const l = d.werkorders.filter((w) => (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q.replace(/^w-?0*/, '')) >= 0).slice(0, 8);
    $('kWoKeuze').innerHTML = l.map((w) => '<button type="button" class="keuze" data-kwo="' + esc(w.id) + '"><b>' + esc(w.nr) + '</b> · ' + esc(w.klant || w.titel) + (w.plaats ? ' <span class="code">' + esc(w.plaats) + '</span>' : '') + '</button>').join('') || '<div class="leeg">Niets gevonden.</div>';
  }
  function kiesWo(id) {
    const d = BH().data && BH().data();
    const w = d && d.werkorders.find((x) => x.id === id);
    if (!w) return;
    k.wo = { id: w.id, nr: w.nr, klant: w.klant, titel: w.titel, adres: w.adres, plaats: w.plaats };
    // Alleen lege vakjes invullen, niets overschrijven wat de monteur al typte.
    const vul = (veld, waarde) => { if (waarde && !k.kop[veld]) k.kop[veld] = waarde; };
    vul('opdrachtgever', w.klant); vul('park', w.klant); vul('plaats', w.adres); vul('postcode', w.plaats);
    $('kWoZoek').value = ''; $('kWoKeuze').innerHTML = '';
    teken(); bewaar();
  }

  /* ---------- paraaf ---------- */
  function wisParaaf() {
    const c = $('kParaaf'), b = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!b.width) return;
    c.width = Math.round(b.width * dpr); c.height = Math.round(b.height * dpr);
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1a1d20';
    getekend = false;
    if (k && k.paraaf) {
      const img = new Image();
      img.onload = () => { x.drawImage(img, 0, 0, b.width, b.height); getekend = true; };
      img.src = k.paraaf;
    }
  }
  function koppelParaaf() {
    const c = $('kParaaf');
    const punt = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); tekent = true; c.setPointerCapture(e.pointerId); const [px, py] = punt(e); const x = c.getContext('2d'); x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke(); getekend = true; });
    c.addEventListener('pointermove', (e) => { if (!tekent) return; e.preventDefault(); const [px, py] = punt(e); const x = c.getContext('2d'); x.lineTo(px, py); x.stroke(); });
    ['pointerup', 'pointercancel'].forEach((t) => c.addEventListener(t, () => { if (tekent) { tekent = false; k.paraaf = c.toDataURL('image/png'); bewaar(); } }));
  }

  /* ---------- versturen ---------- */
  function regelsVoorKantoor(kk) {
    const uit = [];
    DELEN.forEach((d) => d.rijen.forEach((x) => {
      if (!x.id) return;
      const w = kk.v[x.id] || {};
      const rij = { deel: d.nr + '. ' + d.titel, nr: x.nr, onderdeel: x.naam };
      if (x.keus) rij.uitslag = w.k || '';
      else if (x.info) rij.uitslag = x.info.map((f) => f + ': ' + ((w.i || {})[f] || '-')).join(', ');
      else rij.uitslag = w.s ? VOLUIT[w.s] : '';
      if (w.j) rij.jaartal = w.j;
      if (w.p && w.p.length) rij.plek = w.p.join(', ');
      if (w.o) rij.opmerking = w.o;
      uit.push(rij);
    }));
    return uit;
  }

  async function verstuur() {
    const api = BH().api, metSleutel = BH().metSleutel, toast = BH().toast || alert;
    k.bijz = $('kBijz').value; k.monteur = $('kMonteur').value.trim();
    if (!k.kop.park && !k.kop.opdrachtgever && !k.kop.adres) { toast('Vul bovenaan het park, de opdrachtgever of het adres in'); $('kKop').scrollIntoView({ block: 'center' }); return; }
    if (!k.eind) { toast('Kies onderaan: goedgekeurd of afgekeurd'); $('kEind').scrollIntoView({ block: 'center' }); return; }
    const t = telling();
    if (t.gedaan < t.totaal && !(await vraag('Er zijn nog ' + (t.totaal - t.gedaan) + ' onderdelen niet afgevinkt. Toch versturen?', 'Toch versturen', 'Verder invullen'))) return;
    if (!api) { toast('De app is nog niet klaar met laden'); return; }
    bewaar();
    const kopie = JSON.parse(JSON.stringify(k));
    const res = await api(metSleutel({
      actie: 'keuring', werkorder: k.wo ? k.wo.id : '', kop: k.kop, regels: regelsVoorKantoor(k), bijzonderheden: k.bijz,
      eindresultaat: k.eind, monteur: k.monteur, paraaf: k.paraaf || '', actiepunten: t.punten, afgevinkt: t.gedaan, totaal: t.totaal,
    }));
    if (!res || !res.ok) { toast((res && res.fout) || 'Versturen lukte niet. De keuring blijft bewaard, probeer het zo nog eens.'); return; }
    // Kent de koppeling met kantoor keuringen al? Dan stuurt die een melding terug.
    kopie.verstuurd = res.melding ? 'kantoor' : 'tablet';
    kopie.tijd = new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    bewaarLijst([kopie].concat(lijst()));
    try { localStorage.removeItem(CONCEPT); } catch (e) { /* niets */ }
    if (res.werkorders && BH().verwerk) BH().verwerk(res);
    k = leeg(); teken(); tekenLijst();
    window.scrollTo(0, 0);
    toast(res.melding ? '✔ ' + res.melding : '✔ Keuring opgeslagen op deze tablet. Maak er een PDF van via de lijst onderaan.');
  }

  async function nieuw() {
    const t = telling();
    if ((t.gedaan || k.kop.park || k.kop.opdrachtgever) && !(await vraag('Deze keuring wissen en opnieuw beginnen?', 'Ja, wissen'))) return;
    try { localStorage.removeItem(CONCEPT); } catch (e) { /* niets */ }
    k = leeg(); teken(); window.scrollTo(0, 0);
  }

  function tekenLijst() {
    const l = lijst();
    $('kLijst').innerHTML = l.map((x, i) => '<div class="boeking"><div class="info"><b>' + esc(x.kop.park || x.kop.opdrachtgever || x.kop.adres || '-') + (x.kop.plaats ? ' · ' + esc(x.kop.plaats) : '') + '</b>' +
      '<div class="klein">' + esc(x.tijd || '') + ' · ' + esc(x.monteur || '') + (x.verstuurd === 'tablet' ? ' · alleen op tablet' : '') + '</div></div>' +
      '<span class="status ' + (x.eind === 'goed' ? 'geboekt' : 'fout') + '">' + (x.eind === 'goed' ? 'goedgekeurd' : 'afgekeurd') + '</span> ' +
      '<button type="button" class="status nieuw pdfknop" data-kpdf="' + i + '">PDF</button></div>').join('') ||
      '<div class="leeg">Nog geen keuringen op deze tablet.</div>';
  }

  /* ---------- PDF / afdrukken (zelfde indeling als het papieren formulier) ---------- */
  function vinkKolommen(kol) { return KOLOM[kol].map((s) => s[0]); }
  function printDeel(d, kk) {
    const kols = vinkKolommen(d.kol);
    let h = '<tr class="pd"><td>' + d.nr + '</td><td>' + esc(d.titel) + '</td>' + kols.map(() => '<td></td>').join('') + '</tr>';
    d.rijen.forEach((x) => {
      if (x.kop) return;
      const w = kk.v[x.id] || {};
      let naam = esc(x.naam);
      if (x.keus) naam += (/\?$/.test(x.naam) ? ' ' : ': ') + '<b>' + esc(w.k || x.keus.join(' / ')) + '</b>';
      if (x.info) naam += ': ' + x.info.map((f) => f.toLowerCase() + ' <b>' + esc((w.i || {})[f] || '…') + '</b>').join(', ');
      if (x.jaartal) naam += ' <span class="pj">jaartal <b>' + esc(w.j || '…') + '</b></span>';
      if (x.plek) naam += ' <span class="pj">' + PLEKKEN.map((p) => (w.p || []).indexOf(p) >= 0 ? '<b><u>' + p + '</u></b>' : p).join('/') + '</span>';
      if (w.o) naam += '<div class="po">→ ' + esc(w.o) + '</div>';
      const vak = (s) => '<td class="pv">' + (!x.keus && !x.info && w.s === s ? '✕' : '') + '</td>';
      h += '<tr><td>' + esc(x.nr) + '</td><td>' + naam + '</td>' + kols.map(vak).join('') + '</tr>';
    });
    return h;
  }
  function printTabel(delen, kol, kk) {
    const kop = KOLOM[kol].map((s) => '<th class="pk"><span>' + esc(VOLUIT[s[0]]) + '</span></th>').join('');
    return '<table class="pt"><thead><tr><th>nr.</th><th>Onderdeel</th>' + kop + '</tr></thead><tbody>' + delen.map((d) => printDeel(d, kk)).join('') + '</tbody></table>';
  }
  function maakPdf(kk) {
    const kop = kk.kop || {};
    const veld = (l, w) => '<div class="pf"><span>' + esc(l) + ':</span> ' + esc(w || '') + '</div>';
    const datum = kop.datum ? kop.datum.split('-').reverse().join('-') : '';
    const h = '<div class="pkop"><div class="padres">Wilmersdorf 14<br>7327 AC Apeldoorn<br>Telefoon (055) 506 14 92<br>info@buitenhuisrecreatietechniek.nl</div><img src="icons/logo-pdf.png" alt="Buitenhuis Recreatie Techniek"></div>' +
      '<h1>Onderhouds- en Keuringschecklist Stacaravans / Chalets</h1>' +
      '<div class="pvelden"><div>' + veld('Merk', kop.merk) + veld('Type', kop.type) + veld('Chassisnr.', kop.chassis) + veld('Park', kop.park) + veld('Plaatsnr.', kop.plaats) + '</div>' +
      '<div>' + veld('Datum', datum) + veld('Opdrachtgever', kop.opdrachtgever) + veld('Adres', kop.adres) + veld('Postcode & Woonplaats', kop.postcode) + veld('Telefoon', kop.tel) + '</div></div>' +
      (kk.wo ? '<div class="pwo">Werkorder ' + esc(kk.wo.nr) + '</div>' : '') +
      '<div class="pkolom2"><div>' + printTabel(DELEN.slice(0, 5), 'A', kk) + '</div><div>' + printTabel(DELEN.slice(5), 'B', kk) +
      '<div class="pbijz"><b>Bijzonderheden:</b><div>' + esc(kk.bijz || '').replace(/\n/g, '<br>') + '</div></div>' +
      '<div class="peind"><b>Eindresultaat:</b> <span class="' + (kk.eind === 'af' ? 'paan' : '') + '">' + (kk.eind === 'af' ? '☒' : '☐') + ' Afgekeurd</span> <span class="' + (kk.eind === 'goed' ? 'paan' : '') + '">' + (kk.eind === 'goed' ? '☒' : '☐') + ' Goedgekeurd</span>' +
      '<div class="pf"><span>Monteur:</span> ' + esc(kk.monteur || '') + '</div><div class="pf"><span>Datum:</span> ' + esc(datum) + '</div>' +
      '<div class="pf"><span>Paraaf:</span> ' + (kk.paraaf ? '<img class="pparaaf" src="' + kk.paraaf + '" alt="">' : '') + '</div></div>' +
      '<div class="pnoot">Deze keuring is een momentopname. Er kunnen geen rechten worden ontleend aan de keuring.</div></div></div>' +
      '<div class="pvoet">K.v.K. Apeldoorn nr. 08107344</div>';
    const p = $('keuringPrint');
    p.innerHTML = h;
    p.hidden = false;
    document.body.classList.add('printen');
    const klaar = () => { document.body.classList.remove('printen'); p.hidden = true; window.removeEventListener('afterprint', klaar); };
    window.addEventListener('afterprint', klaar);
    const img = p.querySelector('img');
    const druk = () => setTimeout(() => window.print(), 50);
    if (img && !img.complete) { img.onload = druk; img.onerror = druk; } else druk();
  }

  /* ---------- knoppen ---------- */
  function koppel() {
    $('kKop').addEventListener('input', (e) => { const f = e.target.dataset.kop; if (f) { k.kop[f] = e.target.value; bewaar(); } });
    $('kWoZoek').addEventListener('input', zoekWo);
    $('kWoKeuze').addEventListener('click', (e) => { const b = e.target.closest('[data-kwo]'); if (b) kiesWo(b.dataset.kwo); });
    $('kWoGekozen').addEventListener('click', (e) => { if (e.target.id === 'kWoWeg') { k.wo = null; tekenWo(); bewaar(); } });
    $('kNaar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-naar]');
      if (!b) return;
      const el = $(b.dataset.naar === 'eind' ? 'kEindBlok' : 'kdeel' + b.dataset.naar);
      const boven = $('kBalk').getBoundingClientRect().bottom + 6;
      window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - boven, behavior: 'smooth' });
    });
    const delen = $('kDelen');
    delen.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.alles) {
        const d = DELEN.find((x) => x.nr === b.dataset.alles);
        let n = 0;
        d.rijen.forEach((x) => { if (x.id && !x.keus && !x.info && !(k.v[x.id] && k.v[x.id].s)) { v(x.id).s = 'goed'; n += 1; tekenRij(x.id); } });
        if (BH().toast) BH().toast(n ? n + ' onderdelen op goed gezet. Pas aan wat niet klopt.' : 'Alles in dit deel is al afgevinkt');
        bewaar(); tekenVoortgang(); return;
      }
      const rij = b.closest('[data-id]');
      if (!rij) return;
      const id = rij.dataset.id, w = v(id);
      if (b.dataset.s) {
        w.s = w.s === b.dataset.s ? '' : b.dataset.s; // nog een keer tikken = weer leeg
        tekenRij(id);
        if (/vervangen|repareren|onderhoud/.test(w.s)) { const o = document.querySelector('#kDelen [data-id="' + id + '"] [data-opm]'); if (o && window.innerWidth >= 700) o.focus({ preventScroll: true }); }
      } else if (b.dataset.keus) {
        w.k = w.k === b.dataset.keus ? '' : b.dataset.keus; tekenRij(id);
      } else if (b.dataset.plek) {
        const p = w.p || (w.p = []), i = p.indexOf(b.dataset.plek);
        if (i >= 0) p.splice(i, 1); else p.push(b.dataset.plek);
        tekenRij(id);
      }
      bewaar(); tekenVoortgang();
    });
    delen.addEventListener('input', (e) => {
      const rij = e.target.closest('[data-id]');
      if (!rij) return;
      const w = v(rij.dataset.id);
      if (e.target.dataset.opm !== undefined) w.o = e.target.value;
      else if (e.target.dataset.jaar !== undefined) w.j = e.target.value;
      else if (e.target.dataset.info) { w.i = w.i || {}; w.i[e.target.dataset.info] = e.target.value; }
      bewaar();
    });
    $('kBijz').addEventListener('input', () => { k.bijz = $('kBijz').value; bewaar(); });
    $('kBijzSpreek').addEventListener('click', () => {
      const t = $('kBijz');
      if (t.value.trim() && !/\s$/.test(t.value)) t.value += /[.!?]$/.test(t.value.trim()) ? ' ' : '. ';
      $('kBijzTip').hidden = false;
      t.focus();
      try { t.setSelectionRange(t.value.length, t.value.length); } catch (e) { /* niets */ }
    });
    $('kMonteur').addEventListener('input', () => { k.monteur = $('kMonteur').value; bewaar(); });
    $('kEind').addEventListener('click', (e) => { const b = e.target.closest('[data-eind]'); if (b) { k.eind = k.eind === b.dataset.eind ? '' : b.dataset.eind; tekenEind(); bewaar(); } });
    $('kParaafWis').addEventListener('click', () => { k.paraaf = ''; wisParaaf(); bewaar(); });
    koppelParaaf();
    $('kVerstuur').addEventListener('click', verstuur);
    $('kNieuw').addEventListener('click', nieuw);
    $('kPdfNu').addEventListener('click', () => { k.bijz = $('kBijz').value; bewaar(); maakPdf(k); });
    $('kLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-kpdf]'); if (b) { const x = lijst()[Number(b.dataset.kpdf)]; if (x) maakPdf(x); } });
    window.addEventListener('resize', () => { if (!$('schermKeuring').hidden) wisParaaf(); });
  }

  let gekoppeld = false;
  window.BH_KEURING = {
    open: function () {
      if (!gekoppeld) { koppel(); gekoppeld = true; }
      if (!k) laad();
      teken(); tekenLijst();
    },
  };
})();
