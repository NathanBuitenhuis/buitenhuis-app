/* Buitenhuis app – werkbonnen op de planning, materiaal inspreken + voorraad per bus */
(function () {
  'use strict';

  const CFG = window.BUITENHUIS_CONFIG || {};
  const DEMO = !CFG.endpoint;
  const OPSLAG = 'bh_sleutel';
  const $ = (id) => document.getElementById(id);
  let data = null;
  let wo = null;          // gekozen werkorder
  let regels = [];        // te boeken regels
  let vensterDoel = null; // { lijst: () => array, i: index of -1 = nieuw, na: () => opnieuw tekenen }
  let gekozen = { vr: null, tl: null };
  let bon = null;         // werkbon in de maak: { uren, klaar, fotos[], getekend }
  let geschiedenis = [];

  function lees() { try { return localStorage.getItem(OPSLAG); } catch (e) { return null; } }
  function schrijf(v) { try { localStorage.setItem(OPSLAG, v); } catch (e) { /* niets */ } }
  function wis() { try { localStorage.removeItem(OPSLAG); } catch (e) { /* niets */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function getal(n) { return String(Math.round(Number(n) * 100) / 100).replace('.', ','); }

  /* ---------- server ---------- */
  async function api(req, stil) {
    if (!stil) $('laden').hidden = false;
    try {
      let r;
      if (DEMO) r = await window.DEMO_API(req);
      else {
        const res = await fetch(CFG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) });
        r = await res.json();
      }
      if (r && r.sleutel) schrijf(r.sleutel);
      if (r && r.opnieuw) { wis(); toonLogin(r.fout); }
      return r;
    } catch (e) {
      return { ok: false, fout: 'Geen verbinding. Probeer het zo nog eens.' };
    } finally { $('laden').hidden = true; }
  }
  function metSleutel(req) { return Object.assign({ sleutel: lees() }, req); }

  function toast(t) {
    const el = $('toast');
    el.textContent = t; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2600);
  }

  /* ---------- schermen ---------- */
  const SCHERMEN = ['Login', 'Planning', 'Lijst', 'Wo', 'Opname', 'Keuring', 'Bus', 'Geboekt', 'Voorraad'];
  function toon(naam, terug) {
    SCHERMEN.forEach((s) => { $('scherm' + s).hidden = s !== naam; });
    $('tabs').hidden = naam === 'Login';
    $('knopUit').hidden = naam === 'Login' || naam === 'Wo';
    $('knopTerug').hidden = naam !== 'Wo';
    $('kopWat').textContent = { Planning: 'Planning', Lijst: 'Werkorders', Wo: 'Werkbon', Bus: 'Mijn bus', Geboekt: 'Werkbonnen', Opname: 'Opname', Keuring: 'Keuring', Voorraad: 'Voorraad', Login: 'Werkbonnen' }[naam];
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('actief', b.dataset.tab === naam));
    if (!terug) geschiedenis.push(naam);
    window.scrollTo(0, 0);
    if (naam === 'Keuring' && window.BH_KEURING) window.BH_KEURING.open(); // keuring.js
  }

  function toonLogin(fout) {
    toon('Login');
    $('demoTip').hidden = !DEMO;
    $('loginFout').hidden = !fout; $('loginFout').textContent = fout || '';
  }

  /* ---------- inloggen ---------- */
  async function login() {
    const r = await api({ naam: $('inNaam').value.trim(), pin: $('inPin').value.trim() });
    if (!r.ok) { $('loginFout').hidden = false; $('loginFout').textContent = r.fout; return; }
    $('inPin').value = '';
    verwerkData(r);
    toon('Planning');
  }

  function verwerkData(r) {
    data = r;
    $('hallo').textContent = 'Hoi ' + r.naam.split(' ')[0];
    $('busNaam').textContent = r.bus || 'geen bus';
    $('busNaam').hidden = !r.bus;
    $('tabVoorraad').hidden = !r.kantoor;
    tekenPlanning(); tekenLijst(); tekenBus(); tekenGeboekt(); tekenOpnames(); if (r.kantoor) tekenVoorraad();
  }

  /* ---------- werkorders ---------- */
  function woKaart(w) {
    return '<button class="kaart" data-wo="' + esc(w.id) + '"><div class="wonr">' + esc(w.nr) + (w.start ? ' · ' + esc(w.start.split('-').reverse().join('-')) : '') + '</div>' +
      '<div class="t">' + esc(w.titel) + '</div><div class="klein">' + esc([w.klant, w.plaats].filter(Boolean).join(' · ')) + '</div></button>';
  }
  function tekenLijst() {
    const q = $('zoekWo').value.trim().toLowerCase();
    const past = (w) => !q || (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q.replace(/^w-?0*/, '')) >= 0;
    const mijn = data.werkorders.filter((w) => w.mijn && past(w));
    const andere = data.werkorders.filter((w) => !w.mijn && past(w));
    $('lijstMijn').innerHTML = mijn.map(woKaart).join('') || '<div class="leeg">Geen werkorders op jouw naam. Zoek hierboven op nummer of klant.</div>';
    $('kopAndere').hidden = !q && !data.kantoor;
    $('lijstAndere').hidden = $('kopAndere').hidden;
    $('lijstAndere').innerHTML = andere.slice(0, 40).map(woKaart).join('') || '<div class="leeg">Niets gevonden.</div>';
  }

  /* ---------- planning ---------- */
  const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  function dagNaam(d) {
    const v = new Date(data.vandaag + 'T12:00:00'), x = new Date(d + 'T12:00:00');
    const verschil = Math.round((x - v) / 86400000);
    if (verschil === 0) return 'Vandaag';
    if (verschil === 1) return 'Morgen';
    return DAGEN[x.getDay()].replace(/^./, (c) => c.toUpperCase()) + ' ' + d.split('-').reverse().slice(0, 2).join('-');
  }
  function tekenPlanning() {
    const lijst = data.planning || [];
    const gedaan = {};
    (data.werkbonnen || []).forEach((b) => { gedaan[b.wo] = true; });
    let html = '', dag = '';
    lijst.forEach((p, i) => {
      if (p.datum !== dag) { dag = p.datum; html += '<h2>' + esc(dagNaam(dag)) + '</h2>'; }
      html += '<button class="kaart plan' + (gedaan[p.wo] ? ' gedaan' : '') + '" data-plan="' + i + '"><div class="wonr">' + esc(p.start) + (p.eind ? ' – ' + esc(p.eind) : '') + (p.nr ? ' · ' + esc(p.nr) : '') +
        (data.kantoor && p.wie ? ' · ' + esc(p.wie) : '') + (gedaan[p.wo] ? ' <span class="vink">✔ werkbon</span>' : '') + '</div>' +
        '<div class="t">' + esc(p.klant || 'Geen klant') + '</div><div class="klein">' + esc(p.adres) + '</div>' + (p.oms ? '<div class="klein oms">' + esc(p.oms) + '</div>' : '') + '</button>';
    });
    $('planLijst').innerHTML = html || '<div class="leeg">Er staat deze week niets voor je in de planning. Staat je klus er niet bij? Zoek hem bij <b>Werkorders</b>.</div>';
  }
  function openPlan(i) {
    const p = data.planning[i];
    if (!p || !p.wo) { toast('Hier hangt geen werkorder aan. Zoek de klus bij Werkorders.'); return; }
    const w = data.werkorders.find((x) => x.id === p.wo) || { id: p.wo, nr: p.nr, titel: '', klant: p.klant, adres: p.adres, plaats: '' };
    const duur = p.start && p.eind ? (Number(p.eind.slice(0, 2)) * 60 + Number(p.eind.slice(3)) - Number(p.start.slice(0, 2)) * 60 - Number(p.start.slice(3))) / 60 : 0;
    openWo(w, { datum: p.datum, begin: p.start, uren: duur > 0 && duur <= 10 ? duur : 1, oms: p.oms });
  }

  /* ---------- werkbon ---------- */
  const CONCEPT = 'bh_concept_';
  function openWo(w, plan) {
    if (typeof w === 'string') w = data.werkorders.find((x) => x.id === w);
    if (!w) return;
    wo = w; plan = plan || {};
    $('woNr').textContent = wo.nr;
    $('woTitel').textContent = wo.titel || wo.klant;
    $('woAdres').textContent = [wo.titel ? wo.klant : '', wo.adres, wo.plaats].filter(Boolean).join(' · ');
    $('woOms').textContent = plan.oms || ''; $('woOms').hidden = !plan.oms;
    let c = null;
    try { c = JSON.parse(localStorage.getItem(CONCEPT + wo.id) || 'null'); } catch (e) { c = null; }
    bon = { datum: plan.datum || data.vandaag, uren: (c && c.uren) || Math.round((plan.uren || 1) * 4) / 4, klaar: (c && c.klaar) || 'ja', fotos: [], getekend: false };
    $('werk').value = (c && c.werk) || '';
    $('begin').value = (c && c.begin) || plan.begin || '';
    $('naamKlant').value = (c && c.naamKlant) || '';
    regels = (c && c.regels) || [];
    $('tekst').value = ''; $('matPaneel').hidden = true; $('werkTip').hidden = true; eigenTekst = ''; $('knopOrigineel').hidden = true;
    $('woMelding').hidden = true;
    tekenUren(); tekenRegels(); tekenFotos(); tekenKlaar();
    toon('Wo');
    setTimeout(tekenWis, 50);
  }
  function bewaarConcept() {
    if (!wo || !bon) return;
    try { localStorage.setItem(CONCEPT + wo.id, JSON.stringify({ werk: $('werk').value, uren: bon.uren, begin: $('begin').value, naamKlant: $('naamKlant').value, klaar: bon.klaar, regels: regels })); } catch (e) { /* vol */ }
  }
  function urenTekst(u) {
    const h = Math.floor(u), m = Math.round((u - h) * 60);
    return (h ? h + ' uur' : '') + (h && m ? ' ' : '') + (m ? m + ' min' : '') || '0 min';
  }
  function tekenUren() {
    $('urenTekst').textContent = urenTekst(bon.uren);
    document.querySelectorAll('#urenChips button').forEach((b) => b.classList.toggle('gekozen', Number(b.dataset.u) === bon.uren));
  }
  function tekenKlaar() {
    document.querySelectorAll('#klaarKeus button').forEach((b) => b.classList.toggle('gekozen', b.dataset.klaar === bon.klaar));
  }

  /* foto's: verkleinen op de telefoon zodat het versturen snel gaat */
  function verklein(bestand) {
    return new Promise((klaar) => {
      const lezer = new FileReader();
      lezer.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 1280, f = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          klaar(c.toDataURL('image/jpeg', 0.7));
        };
        img.onerror = () => klaar(null);
        img.src = lezer.result;
      };
      lezer.onerror = () => klaar(null);
      lezer.readAsDataURL(bestand);
    });
  }
  async function fotosErbij(lijst) {
    for (const f of Array.from(lijst)) {
      if (bon.fotos.length >= 6) { toast('Maximaal 6 foto\'s'); break; }
      const d = await verklein(f);
      if (d) bon.fotos.push(d);
    }
    tekenFotos();
  }
  function tekenFotos() {
    $('fotoLijst').innerHTML = bon.fotos.map((f, i) => '<div class="foto"><img src="' + f + '" alt=""><button class="weg" data-foto="' + i + '" aria-label="Foto weghalen">×</button></div>').join('');
  }

  /* handtekening */
  let tekent = false;
  function tekenWis() {
    const c = $('teken'), r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1a1d20';
    if (bon) bon.getekend = false;
  }
  function punt(e) { const r = $('teken').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function koppelTeken() {
    const c = $('teken');
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); tekent = true; c.setPointerCapture(e.pointerId); const [px, py] = punt(e); const x = c.getContext('2d'); x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke(); bon.getekend = true; });
    c.addEventListener('pointermove', (e) => { if (!tekent) return; e.preventDefault(); const [px, py] = punt(e); const x = c.getContext('2d'); x.lineTo(px, py); x.stroke(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { tekent = false; }));
  }

  async function verstuur() {
    const werk = $('werk').value.trim();
    if (!werk) { toast('Vul eerst in wat je gedaan hebt'); $('werk').focus(); return; }
    if (!(bon.uren > 0)) { toast('Vul in hoe lang je gewerkt hebt'); return; }
    if (regels.some((r) => !r.id)) { toast('Kies een artikel bij de rode regel, of haal hem weg'); return; }
    stopLuisteren();
    const r = await api(metSleutel({
      actie: 'werkbon', werkorder: wo.id, datum: bon.datum, werk: werk, uren: bon.uren, begin: $('begin').value,
      regels: regels.filter((x) => x.id && Number(x.aantal) > 0), fotos: bon.fotos, klaar: bon.klaar,
      naamKlant: $('naamKlant').value.trim(), handtekening: bon.getekend ? $('teken').toDataURL('image/png') : '',
    }));
    if (!r.ok) { toast(r.fout); return; }
    try { localStorage.removeItem(CONCEPT + wo.id); } catch (e) { /* niets */ }
    verwerkData(r);
    toon('Planning');
    toast('✔ ' + r.melding);
  }

  /* ---------- spraak ---------- */
  // Telefoons stoppen de spraakherkenning vaak na een korte stilte, en Android herhaalt soms
  // woorden bij "continuous". Daarom: korte sessies die vanzelf opnieuw starten tot de monteur
  // op Stop tikt, en alleen definitieve stukken tekst bewaren.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const DICTEER = true;   // true = microfoon van het toetsenbord gebruiken (Nathan, 08-12)
  let herkenner = null;
  let luistert = false;   // knop staat op "Stop"
  let wilLuisteren = false;
  let basis = '';
  let gezegd = '';        // definitieve tekst van deze inspreekbeurt
  let leegAchterElkaar = 0;
  let gestartOm = 0;

  let micDoel = null;     // { vak, tip, knop, scheiding, klaar }
  function startLuisteren(doel) {
    if (luistert || wilLuisteren) { stopLuisteren(); return; }
    micDoel = doel;
    // Dicteren via het toetsenbord van de telefoon verstaat Nederlands veel beter dan spraak in de browser.
    if (DICTEER || !SR) {
      const vak = $(doel.vak);
      const al = vak.value.trim();
      if (al && !/[\s]$/.test(vak.value)) vak.value = (/[.!?,;:]$/.test(al) ? al : al + doel.scheiding.trim()) + ' ';
      $(doel.tip).hidden = false;
      $(doel.tip).textContent = '🎤 Tik op het microfoontje van je toetsenbord en praat. Klaar? Tik nog een keer op het microfoontje.';
      vak.focus();
      try { vak.setSelectionRange(vak.value.length, vak.value.length); } catch (e) { /* niets */ }
      return;
    }
    const al = $(doel.vak).value.trim();
    basis = !al ? '' : /[.!?,;:]$/.test(al) ? al + ' ' : al + doel.scheiding;
    gezegd = '';
    leegAchterElkaar = 0;
    wilLuisteren = true;
    $(doel.tip).hidden = false;
    const begon = Date.now();
    const klok = () => { const s = Math.round((Date.now() - begon) / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
    $(doel.tip).textContent = '🔴 Ik luister (0:00). Praat maar, pauzeren mag. Tik op Stop als je klaar bent.';
    clearInterval(startLuisteren.klok);
    startLuisteren.klok = setInterval(() => {
      if (!wilLuisteren) { clearInterval(startLuisteren.klok); return; }
      $(doel.tip).textContent = '🔴 Ik luister (' + klok() + '). Praat maar, pauzeren mag. Tik op Stop als je klaar bent.';
    }, 1000);
    zetMic(true);
    sessie();
  }

  function sessie() {
    const doel = micDoel;
    let kreegIets = false;
    herkenner = new SR();
    herkenner.lang = 'nl-NL';
    herkenner.interimResults = true;
    herkenner.continuous = false;
    herkenner.maxAlternatives = 1;
    herkenner.onresult = (e) => {
      let tussen = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim();
        if (!t) continue;
        kreegIets = true;
        if (e.results[i].isFinal) gezegd = (gezegd + ' ' + t).trim();
        else tussen += ' ' + t;
      }
      $(doel.vak).value = basis + (gezegd + tussen).trim();
    };
    herkenner.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        wilLuisteren = false;
        $(doel.tip).hidden = false;
        $(doel.tip).textContent = 'Geef de app toestemming voor de microfoon (instellingen van je telefoon), of gebruik de microfoon op je toetsenbord.';
      } else if (e.error === 'network') {
        wilLuisteren = false;
        $(doel.tip).hidden = false;
        $(doel.tip).textContent = 'Geen internet voor spraak. Typ het, of gebruik de microfoon op je toetsenbord.';
      }
    };
    herkenner.onend = () => {
      $(doel.vak).value = basis + gezegd;
      // Snel achter elkaar stoppen zonder iets te horen: niet eindeloos herstarten.
      if (!kreegIets && Date.now() - gestartOm < 1500) leegAchterElkaar += 1; else if (kreegIets) leegAchterElkaar = 0;
      if (wilLuisteren && leegAchterElkaar < 4) {
        try { sessie(); return; } catch (err) { /* stoppen */ }
      }
      klaarMetLuisteren(doel);
    };
    gestartOm = Date.now();
    try { herkenner.start(); } catch (e) { klaarMetLuisteren(doel); }
  }

  function klaarMetLuisteren(doel) {
    wilLuisteren = false;
    zetMic(false);
    clearInterval(startLuisteren.klok);
    if ($(doel.tip).textContent.indexOf('Ik luister') >= 0) { if (doel.tipNa) $(doel.tip).textContent = doel.tipNa; else $(doel.tip).hidden = true; }
    if (doel.bewaar) doel.bewaar(); else bewaarConcept();
    if (doel.klaar) doel.klaar();
  }

  function stopLuisteren() {
    wilLuisteren = false;
    if (herkenner) try { herkenner.stop(); } catch (e) { /* niets */ }
    if (!luistert) return;
    // Sommige telefoons sturen geen "end" na stop: na 1,5 seconde zelf afronden.
    const doel = micDoel;
    setTimeout(() => { if (luistert && !wilLuisteren && micDoel === doel) klaarMetLuisteren(doel); }, 1500);
  }
  function zetMic(aan) {
    luistert = aan;
    if (!micDoel) return;
    const k = $(micDoel.knop);
    k.classList.toggle('luistert', aan);
    k.innerHTML = aan ? '<span>⏹</span>Stop' : '<span>🎤</span>Inspreken';
  }

  /* ---------- werkbontekst netjes maken ---------- */
  let eigenTekst = '';
  async function maakNetjes(automatisch) {
    const t = $('werk').value.trim();
    if (!t) { if (!automatisch) toast('Spreek of typ eerst wat je gedaan hebt'); return; }
    if (t.length < 15 && automatisch) return;
    $('knopNetjes').disabled = true;
    $('knopNetjes').textContent = '✨ Bezig…';
    const r = await api(metSleutel({ actie: 'netjes', tekst: t }), true);
    $('knopNetjes').disabled = false;
    $('knopNetjes').textContent = '✨ Netjes maken';
    if (!r || !r.ok || !r.tekst) { if (!automatisch) toast((r && r.fout) || 'Lukt nu niet. Probeer het zo nog eens.'); return; }
    if ($('werk').value.trim() !== t) return; // monteur is intussen verder gegaan
    eigenTekst = t;
    $('werk').value = r.tekst;
    $('knopOrigineel').hidden = false;
    $('werkTip').hidden = false;
    $('werkTip').textContent = 'Netjes gemaakt. Lees het even na en pas aan wat niet klopt.';
    bewaarConcept();
  }
  function origineelTerug() {
    if (!eigenTekst) return;
    $('werk').value = eigenTekst;
    eigenTekst = '';
    $('knopOrigineel').hidden = true;
    $('werkTip').hidden = true;
    bewaarConcept();
  }

  /* ---------- tekst -> regels ---------- */
  async function verwerkTekst() {
    const tekst = $('tekst').value.trim();
    if (!tekst) { toast('Spreek eerst iets in'); return; }
    const r = await api(metSleutel({ actie: 'interpreteer', tekst: tekst }));
    if (!r.ok) { toast(r.fout); return; }
    regels = regels.concat(r.regels);
    $('tekst').value = ''; $('matPaneel').hidden = true;
    tekenRegels(); bewaarConcept();
  }

  function tekenRegels() { $('regels').innerHTML = regelHtml(regels, false); }
  // vrij = opname: iets dat niet in de artikellijst staat mag gewoon blijven staan (kantoor zoekt het op).
  function regelHtml(lijst, vrij) {
    return lijst.map((r, i) => {
      const cls = !r.id ? (vrij ? 'vrij' : 'onbekend') : r.zeker === 'laag' ? 'twijfel' : '';
      const naam = r.id ? esc(r.oms) + ' <span class="code">' + esc(r.code) + '</span>' : vrij ? esc(r.gezegd) + ' <span class="code">niet in lijst</span>' : 'Niet gevonden: kies een artikel';
      return '<div class="regel ' + cls + '"><div class="boven"><div class="oms">' + naam +
        (r.gezegd && (r.id || !vrij) ? '<div class="gezegd">Gezegd: "' + esc(r.gezegd) + '"</div>' : '') + '</div>' +
        '<button class="weg" data-weg="' + i + '" aria-label="Verwijderen">×</button></div>' +
        '<div class="onder"><button class="stap" data-min="' + i + '">−</button><input class="aantal" inputmode="decimal" data-aantal="' + i + '" value="' + getal(r.aantal) + '">' +
        '<button class="stap" data-plus="' + i + '">+</button><span class="eenheid">' + esc(r.eenheid || '') + '</span>' +
        '<button class="wissel" data-wissel="' + i + '">' + (r.id ? 'Ander artikel' : 'Kiezen') + '</button></div></div>';
    }).join('');
  }

  /* ---------- artikel kiezen ---------- */
  function openVenster(i, doel) {
    vensterDoel = Object.assign({ lijst: () => regels, na: () => { tekenRegels(); bewaarConcept(); } }, doel || {}, { i: i });
    const L = vensterDoel.lijst();
    $('vensterZoek').value = i >= 0 && L[i].gezegd ? L[i].gezegd : '';
    $('venster').hidden = false;
    zoekVenster();
    $('vensterZoek').focus();
  }
  let zoekTimer = null;
  function zoekVenster() {
    clearTimeout(zoekTimer);
    zoekTimer = setTimeout(async () => {
      const q = $('vensterZoek').value.trim();
      if (q.length < 2) { $('vensterLijst').innerHTML = '<div class="leeg">Typ minstens 2 letters.</div>'; return; }
      const r = await api(metSleutel({ actie: 'zoek', q: q }), true);
      const lijst = (r.ok && r.artikelen) || [];
      $('vensterLijst').innerHTML = lijst.map((a) => '<button class="keuze" data-kies="' + esc(JSON.stringify(a)) + '">' + esc(a.oms) + ' <span class="code">' + esc(a.code) + '</span></button>').join('') || '<div class="leeg">Niets gevonden.</div>';
    }, 250);
  }
  function kies(a) {
    const L = vensterDoel.lijst();
    if (vensterDoel.i >= 0) Object.assign(L[vensterDoel.i], { id: a.id, code: a.code, oms: a.oms, eenheid: a.eenheid, zeker: 'hoog', handmatig: true });
    else L.push({ id: a.id, code: a.code, oms: a.oms, eenheid: a.eenheid, aantal: 1, zeker: 'hoog', gezegd: '', handmatig: true });
    $('venster').hidden = true;
    vensterDoel.na();
  }

  /* ---------- materiaalregels (werkbon en opname) ---------- */
  function koppelRegels(elId, doel) {
    $(elId).addEventListener('click', (e) => {
      const t = e.target, L = doel.lijst();
      if (t.dataset.weg !== undefined) { L.splice(Number(t.dataset.weg), 1); doel.na(); }
      else if (t.dataset.min !== undefined) { const r = L[t.dataset.min]; r.aantal = Math.max(0, Number(r.aantal) - 1); doel.na(); }
      else if (t.dataset.plus !== undefined) { const r = L[t.dataset.plus]; r.aantal = Number(r.aantal) + 1; doel.na(); }
      else if (t.dataset.wissel !== undefined) openVenster(Number(t.dataset.wissel), doel);
    });
    $(elId).addEventListener('change', (e) => {
      const i = e.target.dataset.aantal;
      if (i !== undefined) { const n = Number(String(e.target.value).replace(',', '.')); doel.lijst()[i].aantal = isNaN(n) ? 1 : n; doel.na(); }
    });
  }

  /* ---------- opname (voor een offerte) ---------- */
  const OPNAME = 'bh_opname';
  let op = null;
  let opEigen = '';
  function legeOpname() {
    return { wie: 'klant', wo: null, klant: '', adres: '', tel: '', tekst: '', oms: '', regels: [], uren: 0, personen: 1, vragen: [], bron: '', uitgewerkt: false, fotos: [] };
  }
  function laadOpname() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(OPNAME) || 'null'); } catch (e) { c = null; }
    op = Object.assign(legeOpname(), c || {}, { fotos: [] });
    $('opKlant').value = op.klant; $('opAdres').value = op.adres; $('opTel').value = op.tel;
    $('opTekst').value = op.tekst; $('opOms').value = op.oms;
    tekenOpname();
  }
  function bewaarOpname() {
    if (!op) return;
    op.klant = $('opKlant').value; op.adres = $('opAdres').value; op.tel = $('opTel').value;
    op.tekst = $('opTekst').value; op.oms = $('opOms').value;
    const kopie = Object.assign({}, op, { fotos: [] });
    try { localStorage.setItem(OPNAME, JSON.stringify(kopie)); } catch (e) { /* vol */ }
  }
  function tekenOpname() {
    document.querySelectorAll('#opWieKeus button').forEach((b) => b.classList.toggle('gekozen', b.dataset.wie === op.wie));
    $('opKlantVak').hidden = op.wie !== 'klant';
    $('opWoVak').hidden = op.wie !== 'wo';
    $('opWoGekozen').hidden = !op.wo;
    $('opWoZoek').hidden = !!op.wo;
    $('opWoKeuze').hidden = !!op.wo;
    if (op.wo) $('opWoGekozen').innerHTML = '<div><b>' + esc(op.wo.nr) + '</b> · ' + esc(op.wo.klant || op.wo.titel) + '<div class="klein">' + esc([op.wo.adres, op.wo.plaats].filter(Boolean).join(' · ')) + '</div></div><button class="weg" id="opWoWeg" aria-label="Andere werkorder">×</button>';
    $('opUitgewerkt').hidden = !op.uitgewerkt;
    $('opFotoNr').textContent = op.uitgewerkt ? '6' : '3';
    $('opBron').hidden = !op.bron;
    $('opBron').textContent = op.bron === 'ai' ? 'Uitgewerkt. Lees het even na en pas aan wat niet klopt.' :
      'Opgeschoond, maar zonder AI. Controleer de omschrijving, het materiaal en de tijd zelf.';
    $('opVragen').innerHTML = op.vragen.length ? '<div class="vragen"><b>Nog navragen bij de klant:</b><ul>' + op.vragen.map((v) => '<li>' + esc(v) + '</li>').join('') + '</ul></div>' : '';
    tekenOpRegels(); tekenOpUren(); tekenOpFotos();
  }
  function tekenOpRegels() {
    $('opRegels').innerHTML = regelHtml(op.regels, true) || '<div class="leeg">Geen materiaal genoemd. Voeg het toe als het nodig is.</div>';
  }
  function tekenOpUren() {
    $('opUrenTekst').textContent = op.uren ? urenTekst(op.uren) : 'Niet ingeschat';
    document.querySelectorAll('#opUrenChips button').forEach((b) => b.classList.toggle('gekozen', Number(b.dataset.u) === op.uren));
    document.querySelectorAll('#opManChips button').forEach((b) => b.classList.toggle('gekozen', Number(b.dataset.man) === op.personen));
  }
  function tekenOpFotos() {
    $('opFotoLijst').innerHTML = op.fotos.map((f, i) => '<div class="foto"><img src="' + f + '" alt=""><button class="weg" data-opfoto="' + i + '" aria-label="Foto weghalen">×</button></div>').join('');
  }
  async function opFotosErbij(lijst) {
    for (const f of Array.from(lijst)) {
      if (op.fotos.length >= 8) { toast('Maximaal 8 foto\'s'); break; }
      const d = await verklein(f);
      if (d) op.fotos.push(d);
    }
    tekenOpFotos();
  }
  function zoekOpWo() {
    const q = $('opWoZoek').value.trim().toLowerCase();
    if (q.length < 2) { $('opWoKeuze').innerHTML = ''; return; }
    const lijst = data.werkorders.filter((w) => (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q.replace(/^w-?0*/, '')) >= 0).slice(0, 8);
    $('opWoKeuze').innerHTML = lijst.map((w) => '<button class="keuze" data-opwo="' + esc(w.id) + '"><b>' + esc(w.nr) + '</b> · ' + esc(w.klant || w.titel) + (w.plaats ? ' <span class="code">' + esc(w.plaats) + '</span>' : '') + '</button>').join('') || '<div class="leeg">Niets gevonden.</div>';
  }

  async function opnameUitwerken(automatisch) {
    const t = $('opTekst').value.trim();
    if (!t) { if (!automatisch) toast('Spreek of typ eerst wat er moet gebeuren'); return false; }
    if (automatisch && t.length < 20) return false;
    $('knopOpUitwerken').disabled = true;
    $('knopOpUitwerken').textContent = '✨ Bezig met uitwerken…';
    const r = await api(metSleutel({ actie: 'opnameUitwerken', tekst: t }), true);
    $('knopOpUitwerken').disabled = false;
    $('knopOpUitwerken').textContent = '✨ Opnieuw uitwerken';
    if (!r || !r.ok) { toast((r && r.fout) || 'Lukt nu niet. Probeer het zo nog eens.'); return false; }
    op.oms = r.omschrijving || t;
    $('opOms').value = op.oms;
    op.regels = op.regels.filter((x) => x.handmatig).concat(r.regels || []);
    if (r.uren > 0) op.uren = r.uren;
    if (r.personen > 0) op.personen = r.personen;
    op.vragen = r.vragen || [];
    op.bron = r.bron;
    op.uitgewerkt = true;
    tekenOpname(); bewaarOpname();
    return true;
  }

  async function verstuurOpname() {
    bewaarOpname();
    if (op.wie === 'wo' && !op.wo) { toast('Kies eerst de werkorder'); $('opWoZoek').focus(); return; }
    if (op.wie === 'klant' && !op.klant.trim() && !op.adres.trim()) { toast('Vul de klant of het adres in'); $('opKlant').focus(); return; }
    if (!op.tekst.trim() && !op.oms.trim()) { toast('Vertel eerst wat er moet gebeuren'); return; }
    stopLuisteren();
    if (!op.uitgewerkt) {
      if (await opnameUitwerken(false)) { toast('Lees het even na en tik dan nog een keer op versturen'); $('opOms').scrollIntoView({ block: 'center' }); }
      return;
    }
    const r = await api(metSleutel({
      actie: 'opname', werkorder: op.wie === 'wo' && op.wo ? op.wo.id : '', klant: op.klant.trim(), adres: op.adres.trim(), telefoon: op.tel.trim(),
      tekst: op.tekst.trim(), omschrijving: op.oms.trim(), regels: op.regels.filter((x) => Number(x.aantal) > 0 && (x.id || x.gezegd)),
      uren: op.uren, personen: op.personen, vragen: op.vragen, fotos: op.fotos,
    }));
    if (!r.ok) { toast(r.fout); return; }
    try { localStorage.removeItem(OPNAME); } catch (e) { /* niets */ }
    verwerkData(r);
    laadOpname();
    $('knopOpUitwerken').textContent = '✨ Uitwerken';
    window.scrollTo(0, 0);
    toast('✔ ' + r.melding);
  }

  function tekenOpnames() {
    if (!$('opLijst')) return;
    $('opLijst').innerHTML = (data.opnames || []).map((o) => '<div class="boeking"><div class="info"><b>' + esc(o.klant || '-') + (o.nr ? ' · ' + esc(o.nr) : '') + '</b><div class="klein">' + esc(o.tijd) +
      (o.uren ? ' · ' + esc(urenTekst(o.uren)) : '') + (data.kantoor ? ' · ' + esc(o.wie) : '') + '</div></div>' +
      (o.status && o.status !== 'nieuw' ? '<span class="status geboekt">' + esc(o.status) + '</span> ' : '') +
      (o.pdf ? '<button class="status geboekt pdfknop" data-pdf="opname" data-id="' + esc(o.id) + '">PDF</button>' : '<span class="status nieuw">verstuurd</span>') + '</div>').join('') ||
      '<div class="leeg">Nog geen opnames verstuurd.</div>';
  }

  function koppelOpname() {
    laadOpname();
    $('opWieKeus').addEventListener('click', (e) => { const b = e.target.closest('[data-wie]'); if (b) { op.wie = b.dataset.wie; tekenOpname(); bewaarOpname(); } });
    ['opKlant', 'opAdres', 'opTel', 'opTekst', 'opOms'].forEach((id) => $(id).addEventListener('input', bewaarOpname));
    $('opWoZoek').addEventListener('input', zoekOpWo);
    $('opWoKeuze').addEventListener('click', (e) => {
      const b = e.target.closest('[data-opwo]');
      if (!b) return;
      const w = data.werkorders.find((x) => x.id === b.dataset.opwo);
      if (w) { op.wo = { id: w.id, nr: w.nr, klant: w.klant, titel: w.titel, adres: w.adres, plaats: w.plaats }; $('opWoZoek').value = ''; $('opWoKeuze').innerHTML = ''; tekenOpname(); bewaarOpname(); }
    });
    $('opWoGekozen').addEventListener('click', (e) => { if (e.target.id === 'opWoWeg') { op.wo = null; tekenOpname(); bewaarOpname(); $('opWoZoek').focus(); } });
    $('knopOpSpreek').addEventListener('click', () => startLuisteren({
      vak: 'opTekst', tip: 'opTip', knop: 'knopOpSpreek', scheiding: '. ', bewaar: bewaarOpname,
      tipNa: 'Nog iets vergeten? Tik weer op Inspreken, dan komt het erachter. Daarna op Opnieuw uitwerken.',
      klaar: () => opnameUitwerken(true),
    }));
    $('knopOpTyp').addEventListener('click', () => { stopLuisteren(); $('opTekst').focus(); });
    $('knopOpUitwerken').addEventListener('click', () => { stopLuisteren(); opnameUitwerken(false); });
    $('knopOpZoek').addEventListener('click', () => openVenster(-1, { lijst: () => op.regels, na: () => { tekenOpRegels(); bewaarOpname(); } }));
    const stap = (u, richting) => { const s = u < 8 || (u === 8 && richting < 0) ? 0.5 : u < 24 || (u === 24 && richting < 0) ? 1 : 4; return Math.max(0, Math.min(400, u + richting * s)); };
    $('opUrenMin').addEventListener('click', () => { op.uren = stap(op.uren, -1); tekenOpUren(); bewaarOpname(); });
    $('opUrenPlus').addEventListener('click', () => { op.uren = stap(op.uren, 1); tekenOpUren(); bewaarOpname(); });
    $('opUrenChips').addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) { op.uren = Number(b.dataset.u); tekenOpUren(); bewaarOpname(); } });
    $('opManChips').addEventListener('click', (e) => { const b = e.target.closest('[data-man]'); if (b) { op.personen = Number(b.dataset.man); tekenOpUren(); bewaarOpname(); } });
    $('opFotoIn').addEventListener('change', (e) => { opFotosErbij(e.target.files); e.target.value = ''; });
    $('opFotoLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-opfoto]'); if (b) { op.fotos.splice(Number(b.dataset.opfoto), 1); tekenOpFotos(); } });
    $('knopOpVerstuur').addEventListener('click', verstuurOpname);
  }

  /* ---------- bus ---------- */
  function tekenBus() {
    $('busKop').textContent = data.bus ? 'Voorraad ' + data.bus : 'Mijn bus';
    const laag = data.mijnBus.filter((v) => v.min > 0 && v.aantal < v.min);
    $('busLaag').innerHTML = laag.length ? '<div class="waarschuwing"><b>Bijna op:</b> ' + laag.map((v) => esc(v.oms) + ' (' + getal(v.aantal) + ')').join(', ') + '. Kantoor krijgt hier een seintje van.</div>' : '';
    const rijen = data.mijnBus.slice().sort((a, b) => a.oms.localeCompare(b.oms));
    $('busLijst').innerHTML = rijen.map((v) => '<div class="rij' + (v.min > 0 && v.aantal < v.min ? ' laag' : '') + '"><span>' + esc(v.oms) + ' <span class="code">' + esc(v.code) + '</span></span><span class="n">' + getal(v.aantal) + (v.min ? ' / min ' + getal(v.min) : '') + '</span></div>').join('') ||
      '<div class="leeg">Voor deze bus is nog geen voorraad geteld. Dat gebeurt bij de nulstand.</div>';
  }

  /* ---------- geboekt ---------- */
  function tekenGeboekt() {
    // Klussen van vandaag (en anders de eerstvolgende dag) zonder werkbon, om direct een werkbon te starten.
    const gedaan = {};
    (data.werkbonnen || []).forEach((b) => { gedaan[b.wo] = true; });
    const plan = (data.planning || []).map((p, i) => Object.assign({ i: i }, p)).filter((p) => p.wo && !gedaan[p.wo]);
    const dag = plan.length ? (plan.some((p) => p.datum === data.vandaag) ? data.vandaag : plan[0].datum) : '';
    const klussen = plan.filter((p) => p.datum === dag).slice(0, 10);
    $('bonKlussen').innerHTML = klussen.map((p) => '<button class="kaart plan" data-plan="' + p.i + '"><div class="wonr">' + esc(dagNaam(p.datum)) + ' · ' + esc(p.start) + (p.nr ? ' · ' + esc(p.nr) : '') + (data.kantoor && p.wie ? ' · ' + esc(p.wie) : '') + '</div>' +
      '<div class="t">' + esc(p.klant || 'Geen klant') + '</div><div class="klein">' + esc(p.adres) + '</div></button>').join('') ||
      '<div class="leeg">Geen klussen uit de planning zonder werkbon. Tik hieronder op <b>Andere klus zoeken</b>.</div>';
    $('geboektBlok').hidden = !data.boekingen.length;
    $('bonLijst').innerHTML = (data.werkbonnen || []).map((b) => '<div class="boeking"><div class="info"><b>' + esc(b.nr) + ' · ' + esc(b.klant) + '</b><div class="klein">' + esc(b.tijd) + ' · ' + esc(urenTekst(b.uren)) + (data.kantoor ? ' · ' + esc(b.wie) : '') + (b.klaar === 'nee' ? ' · <b>moet terug</b>' : '') + '</div></div>' +
      (b.status === 'in Bouwmakers' ? '<span class="status geboekt">in Bouwmakers</span> ' : '') + (b.pdf ? '<button class="status geboekt pdfknop" data-pdf="werkbon" data-id="' + esc(b.id) + '">PDF</button>' : '<span class="status nieuw">verstuurd</span>') + '</div>').join('') ||
      '<div class="leeg">Nog geen werkbonnen verstuurd.</div>';
    const naamStatus = { nieuw: 'wacht', geboekt: 'in Bouwmakers', fout: 'fout', geannuleerd: 'geannuleerd' };
    $('geboektLijst').innerHTML = data.boekingen.map((b) => '<div class="boeking"><div class="info"><b>' + getal(b.aantal) + '× ' + esc(b.oms) + '</b><div class="klein">' + esc(b.wo) + ' · ' + esc(b.tijd) + (data.kantoor ? ' · ' + esc(b.wie) : '') + '</div></div>' +
      '<span class="status ' + esc(b.status) + '">' + esc(naamStatus[b.status] || b.status) + '</span>' +
      (b.status === 'nieuw' && b.wie === data.naam ? '<button class="weg" data-herstel="' + esc(b.id) + '" aria-label="Annuleren">×</button>' : '') + '</div>').join('') ||
      '<div class="leeg">Nog niets geboekt.</div>';
  }

  /* ---------- voorraad (kantoor) ---------- */
  function tekenVoorraad() {
    $('vrLaag').innerHTML = data.laag.length ? '<div class="waarschuwing"><b>Bestellen / aanvullen:</b><br>' + data.laag.map((v) => esc(v.locatie) + ': ' + esc(v.oms) + ' (' + getal(v.aantal) + ', min ' + getal(v.min) + ')').join('<br>') + '</div>' : '<p class="uitleg">Alles is op voorraad.</p>';
    const opties = (extra) => extra.concat(data.locaties).map((l) => '<option>' + esc(l) + '</option>').join('');
    if (!$('vrVan').options.length) {
      $('vrVan').innerHTML = opties(['Inkoop']);
      $('vrNaar').innerHTML = opties([]);
      $('tlLoc').innerHTML = opties([]);
      $('vrVan').value = 'Loods';
      if (data.locaties[1]) $('vrNaar').value = data.locaties[1];
    }
  }
  function artZoeker(inId, lijstId, sleutel) {
    let t = null;
    $(inId).addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const q = $(inId).value.trim();
        if (q.length < 2) { $(lijstId).innerHTML = ''; return; }
        const r = await api(metSleutel({ actie: 'zoek', q: q }), true);
        $(lijstId).innerHTML = ((r.ok && r.artikelen) || []).slice(0, 6).map((a) => '<button class="keuze" data-art="' + esc(JSON.stringify(a)) + '">' + esc(a.oms) + ' <span class="code">' + esc(a.code) + '</span></button>').join('');
      }, 250);
    });
    $(lijstId).addEventListener('click', (e) => {
      const b = e.target.closest('[data-art]');
      if (!b) return;
      gekozen[sleutel] = JSON.parse(b.dataset.art);
      $(inId).value = gekozen[sleutel].oms;
      $(lijstId).innerHTML = '';
    });
  }

  /* ---------- knoppen ---------- */
  function koppel() {
    $('knopLogin').addEventListener('click', login);
    $('inPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
    $('knopUit').addEventListener('click', () => { wis(); data = null; toonLogin(); });
    $('knopTerug').addEventListener('click', () => { stopLuisteren(); bewaarConcept(); toon(geschiedenis.filter((x) => x !== 'Wo').pop() || 'Planning'); });
    $('planLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-plan]'); if (b) openPlan(Number(b.dataset.plan)); });
    $('bonKlussen').addEventListener('click', (e) => { const b = e.target.closest('[data-plan]'); if (b) openPlan(Number(b.dataset.plan)); });
    $('knopBonZoek').addEventListener('click', () => { toon('Lijst'); $('zoekWo').focus(); });
    $('knopWerkSpreek').addEventListener('click', () => startLuisteren({ vak: 'werk', tip: 'werkTip', knop: 'knopWerkSpreek', scheiding: '. ', klaar: () => maakNetjes(true) }));
    $('knopNetjes').addEventListener('click', () => maakNetjes(false));
    $('knopOrigineel').addEventListener('click', origineelTerug);
    $('knopWerkTyp').addEventListener('click', () => { stopLuisteren(); $('werk').focus(); });
    $('werk').addEventListener('input', bewaarConcept);
    $('begin').addEventListener('change', bewaarConcept);
    $('naamKlant').addEventListener('input', bewaarConcept);
    $('urenMin').addEventListener('click', () => { bon.uren = Math.max(0.25, bon.uren - 0.25); tekenUren(); bewaarConcept(); });
    $('urenPlus').addEventListener('click', () => { bon.uren = Math.min(24, bon.uren + 0.25); tekenUren(); bewaarConcept(); });
    $('urenChips').addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) { bon.uren = Number(b.dataset.u); tekenUren(); bewaarConcept(); } });
    $('knopMatSpreek').addEventListener('click', () => {
      $('matPaneel').hidden = false;
      startLuisteren({ vak: 'tekst', tip: 'micTip', knop: 'knopMatSpreek', scheiding: ', ', klaar: () => { if ($('tekst').value.trim()) verwerkTekst(); } });
    });
    $('fotoIn').addEventListener('change', (e) => { fotosErbij(e.target.files); e.target.value = ''; });
    $('fotoLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-foto]'); if (b) { bon.fotos.splice(Number(b.dataset.foto), 1); tekenFotos(); } });
    $('klaarKeus').addEventListener('click', (e) => { const b = e.target.closest('[data-klaar]'); if (b) { bon.klaar = b.dataset.klaar; tekenKlaar(); bewaarConcept(); } });
    $('tekenWis').addEventListener('click', tekenWis);
    koppelTeken();
    $('knopVerstuur').addEventListener('click', verstuur);
    $('zoekWo').addEventListener('input', tekenLijst);
    document.querySelector('.tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) { stopLuisteren(); toon(b.dataset.tab); }
    });
    ['lijstMijn', 'lijstAndere'].forEach((id) => $(id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-wo]');
      if (b) openWo(b.dataset.wo);
    }));
    $('knopVerwerk').addEventListener('click', () => { stopLuisteren(); verwerkTekst(); });
    $('knopExtra').addEventListener('click', () => openVenster(-1));
    koppelRegels('regels', { lijst: () => regels, na: () => { tekenRegels(); bewaarConcept(); } });
    koppelRegels('opRegels', { lijst: () => op.regels, na: () => { tekenOpRegels(); bewaarOpname(); } });
    koppelOpname();
    $('vensterDicht').addEventListener('click', () => { $('venster').hidden = true; });
    $('vensterZoek').addEventListener('input', zoekVenster);
    $('vensterLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-kies]'); if (b) kies(JSON.parse(b.dataset.kies)); });
    // PDF openen via de app (geen Google-toegang nodig): server stuurt het bestand, telefoon opent het.
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-pdf]');
      if (!b) return;
      const venster = window.open('', '_blank');
      if (venster) venster.document.write('<p style="font-family:sans-serif;padding:20px">PDF laden…</p>');
      const r = await api(metSleutel({ actie: 'pdf', soort: b.dataset.pdf, id: b.dataset.id }));
      if (!r || !r.ok || !r.pdf) { if (venster) venster.close(); toast((r && r.fout) || 'PDF openen lukte niet'); return; }
      const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (venster) venster.location.href = url;
      else { const a = document.createElement('a'); a.href = url; a.download = r.naam || 'werkbon.pdf'; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    });
    $('geboektLijst').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-herstel]');
      if (!b) return;
      const r = await api(metSleutel({ actie: 'herstel', id: b.dataset.herstel }));
      if (!r.ok) { toast(r.fout); return; }
      verwerkData(r); toast(r.melding);
    });
    artZoeker('vrArtZoek', 'vrArtKeuze', 'vr');
    artZoeker('tlArtZoek', 'tlArtKeuze', 'tl');
    $('knopOverboek').addEventListener('click', async () => {
      if (!gekozen.vr) { toast('Kies eerst een artikel'); return; }
      const r = await api(metSleutel({ actie: 'overboeken', id: gekozen.vr.id, van: $('vrVan').value, naar: $('vrNaar').value, aantal: Number($('vrAantal').value.replace(',', '.')) }));
      if (!r.ok) { toast(r.fout); return; }
      verwerkData(r); toast(r.melding); $('vrAantal').value = ''; $('vrArtZoek').value = ''; gekozen.vr = null;
    });
    $('knopTel').addEventListener('click', async () => {
      if (!gekozen.tl) { toast('Kies eerst een artikel'); return; }
      const r = await api(metSleutel({ actie: 'tellen', id: gekozen.tl.id, locatie: $('tlLoc').value, aantal: Number($('tlAantal').value.replace(',', '.')), minimum: $('tlMin').value ? Number($('tlMin').value.replace(',', '.')) : '' }));
      if (!r.ok) { toast(r.fout); return; }
      verwerkData(r); toast(r.melding); $('tlAantal').value = ''; $('tlMin').value = ''; $('tlArtZoek').value = ''; gekozen.tl = null;
    });
  }

  // Voor keuring.js (losse tab): server, ingelogde gegevens en meldingen.
  window.BH = { api: api, metSleutel: metSleutel, toast: toast, data: () => data, verwerk: verwerkData };

  async function start() {
    koppel();
    if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!lees()) { toonLogin(); return; }
    const r = await api(metSleutel({ actie: 'data' }));
    if (!r.ok) { if (!r.opnieuw) toonLogin(r.fout); return; }
    verwerkData(r);
    toon('Planning');
  }
  start();
})();
