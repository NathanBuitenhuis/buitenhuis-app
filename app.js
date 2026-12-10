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
    if (naam === 'Keuring' && kr && !kr.getekend) setTimeout(krTekenWis, 30);
    window.scrollTo(0, 0);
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
    aiCheck();
  }

  function verwerkData(r) {
    data = r;
    $('hallo').textContent = 'Hoi ' + r.naam.split(' ')[0];
    $('busNaam').textContent = r.bus || 'geen bus';
    $('busNaam').hidden = !r.bus;
    $('tabVoorraad').hidden = !r.kantoor;
    tekenPlanning(); tekenLijst(); tekenBus(); tekenGeboekt(); tekenOpnames(); tekenKeuringen(); tekenKrMail(); if (r.kantoor) tekenVoorraad();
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
    if (aiBezig) { toast('Even wachten, ik schrijf het nog uit'); return; }
    if (luistert || wilLuisteren) { stopLuisteren(); return; }
    micDoel = doel;
    if (aiSpraak && navigator.mediaDevices && window.MediaRecorder) { aiStart(doel); return; }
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
    if (rec) { if (rec.state !== 'inactive') try { rec.stop(); } catch (e) { /* niets */ } return; }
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

  /* ---------- spraak via AI (opnemen, Apps Script laat het uitschrijven) ---------- */
  // Aan als de server 'spraakAan' met aan:true beantwoordt (AI-sleutel staat in Script Properties).
  // Anders blijft het dicteren via het toetsenbord.
  let aiSpraak = false;
  let aiBezig = false;
  let rec = null;
  const AI_MAX_SEC = 300;
  async function aiCheck() {
    if (DEMO) return;
    const r = await api(metSleutel({ actie: 'spraakAan' }), true);
    aiSpraak = !!(r && r.ok && r.aan);
    if (aiSpraak) $('opTip').textContent = 'Loop rustig rond en vertel alles: wat er kapot is, wat er moet gebeuren, welk materiaal met maten, en hoe lang je denkt dat het duurt. Tik op Inspreken en praat. Klaar? Tik op Stop.';
  }
  async function aiStart(doel) {
    let stroom;
    try {
      stroom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      $(doel.tip).hidden = false;
      $(doel.tip).textContent = 'Geef de app toestemming voor de microfoon (instellingen van je telefoon), of gebruik de microfoon op je toetsenbord.';
      return;
    }
    const soorten = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
    const soort = soorten.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const stukken = [];
    try { rec = new MediaRecorder(stroom, soort ? { mimeType: soort, audioBitsPerSecond: 32000 } : {}); } catch (e) { rec = new MediaRecorder(stroom); }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) stukken.push(e.data); };
    rec.onstop = () => {
      stroom.getTracks().forEach((t) => t.stop());
      const mime = (rec.mimeType || soort || 'audio/webm').split(';')[0];
      rec = null;
      clearInterval(startLuisteren.klok);
      aiVerstuur(doel, new Blob(stukken, { type: mime }), mime);
    };
    const begon = Date.now();
    const klok = () => { const s = Math.round((Date.now() - begon) / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
    $(doel.tip).hidden = false;
    $(doel.tip).textContent = '🔴 Ik neem op (0:00). Praat maar, pauzeren mag. Tik op Stop als je klaar bent.';
    clearInterval(startLuisteren.klok);
    startLuisteren.klok = setInterval(() => {
      if (!rec) { clearInterval(startLuisteren.klok); return; }
      if (Date.now() - begon > AI_MAX_SEC * 1000) { stopLuisteren(); return; }
      $(doel.tip).textContent = '🔴 Ik neem op (' + klok() + '). Praat maar, pauzeren mag. Tik op Stop als je klaar bent.';
    }, 1000);
    rec.start(1000);
    zetMic(true);
  }
  function naarBase64(blob) {
    return new Promise((ok, mis) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result).split(',')[1] || '');
      fr.onerror = mis;
      fr.readAsDataURL(blob);
    });
  }
  async function aiVerstuur(doel, blob, mime) {
    zetMic(false);
    if (blob.size < 2000) { $(doel.tip).textContent = 'Ik hoorde niets. Probeer het nog eens.'; return; }
    aiBezig = true;
    const k = $(doel.knop);
    k.disabled = true;
    $(doel.tip).textContent = '⏳ Even uitschrijven…';
    let r;
    try { r = await api(metSleutel({ actie: 'transcribeer', audio: await naarBase64(blob), mime: mime }), true); } catch (e) { r = null; }
    aiBezig = false;
    k.disabled = false;
    const tekst = r && r.ok && r.tekst ? String(r.tekst).trim() : '';
    if (!tekst) {
      $(doel.tip).textContent = 'Uitschrijven lukte niet' + (r && r.fout ? ' (' + r.fout + ')' : '') + '. Typ het, of gebruik de microfoon op je toetsenbord.';
      return;
    }
    const vak = $(doel.vak);
    const al = vak.value.trim();
    vak.value = (!al ? '' : /[.!?,;:]$/.test(al) ? al + ' ' : al + doel.scheiding) + tekst;
    if (doel.tipNa) $(doel.tip).textContent = doel.tipNa; else $(doel.tip).hidden = true;
    if (doel.bewaar) doel.bewaar(); else bewaarConcept();
    if (doel.klaar) doel.klaar();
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

  /* ---------- keuring (onderhouds- en keuringschecklist stacaravans / chalets) ---------- */
  // Soorten regels: v = aanvinken, t = invullen (merk/type/jaartal), k = één keuze, vt = jaartal + aanvinken, vw = aanvinken + waar.
  const KOL_A = ['Goed', 'Vervangen', 'Repareren', 'Zichtbaar goed'];
  const KOL_B = ['Goed', 'Vervangen', 'Repareren', 'Onderhoud'];
  const KOL_LANG_A = ['Gecontroleerd en goed', 'Te vervangen', 'Te repareren', 'Voor zover zichtbaar goed'];
  const KOL_LANG_B = ['Gecontroleerd en goed', 'Te vervangen', 'Te repareren', 'Moet onderhoud'];
  const WAAR = ['keuken', 'badkamer', 'overig'];
  const KEURING = [
    { nr: '1', titel: 'Onderstel', b: false, rijen: [['1.1', 'Chassisraam'], ['1.2', 'Stabilisatiepunten'], ['1.3', 'Onderzijde vloer'], ['1.4', 'Leidingen onder de vloer'], ['1.5', 'Waterpasstelling']] },
    { nr: '2', titel: 'Opbouw exterieur', b: false, rijen: [['2.1', 'Hemelwaterafvoeren'], ['2.2', 'Dak'], ['2.3', 'Gootbanen'], ['2.4', 'Boeidelen'], ['2.5', 'Buitenbekleding wanden'], ['2.6', 'Hoeklijsten / kitnaden'], ['2.7', 'Ramen'], ['2.8', 'Kitwerk glaslatten'], ['2.9', 'Deuren'], ['2.10', 'Kozijnen'], ['2.11', 'Hang- en sluitwerk'], ['2.12', 'Rookgasafvoeren'], ['2.13', 'Ventilatieopeningen'], ['2.14', 'Vochtmeting']] },
    { nr: '3', titel: 'Elektrische installatie', b: false, rijen: [['3.1', 'Aarding'], ['3.2', 'Zekeringenkast'], ['3.3', 'Aardlekschakelaar'], ['3.4', 'Conditie leidingen'], ['3.5', 'Wandcontactdozen / schakelaars']] },
    { nr: '4', titel: 'Waterinstallatie', b: false, rijen: [['4.1', 'Hoofdafsluiter'], ['4.2', 'Aftappunten'], ['4.3', 'Kranen'], ['4.4', 'Leidingen'], ['4.5', 'Afvoeren']] },
    { nr: '5', titel: 'Gasinstallatie', b: false, rijen: [['5.1', 'Gassoort', 'k', ['Aardgas', 'Propaan']], ['5.2', 'Vaste gasaansluiting?', 'k', ['Ja', 'Nee']], ['5.3', 'Gasfles(sen)', 'vt'], ['5.4', 'Drukregelaar', 'vt'], ['5.5', 'Gasslang(en)', 'vt'], ['5.5a', 'Gasslang: conditie'], ['5.5b', 'Gasslang: aansluitingen'], ['5.5c', 'Gasslang: ligging']] },
    { nr: '6', titel: 'Gastoestellen', b: true, rijen: [
      ['6.1a', 'Kooktoestel: therm. beveiliging'], ['6.1b', 'Kooktoestel: afzuigkap'], ['6.1c', 'Kooktoestel: gasaansluiting'],
      ['6.2a', 'CV-ketel: merk', 't'], ['6.2b', 'CV-ketel: type', 't'], ['6.2c', 'CV-ketel: bouwjaar', 't'], ['6.2d', 'CV-ketel: rookgasafvoer'], ['6.2e', 'CV-ketel: gasaansluiting'],
      ['6.3a', 'Geiser: merk', 't'], ['6.3b', 'Geiser: type', 't'], ['6.3c', 'Geiser: bouwjaar', 't'], ['6.3d', 'Geiser: rookgasafvoer'], ['6.3e', 'Geiser: gasaansluiting'],
      ['6.3f', 'Kachel: merk', 't'], ['6.3g', 'Kachel: type', 't'], ['6.3h', 'Kachel: bouwjaar', 't'], ['6.3i', 'Kachel: rookgasafvoer'], ['6.3j', 'Kachel: gasaansluiting']] },
    { nr: '7', titel: 'Interieur', b: true, rijen: [['7.1', 'Hang- en sluitwerk'], ['7.2', 'Plafond'], ['7.3', 'Vloer'], ['7.4', 'Kitnaden', 'vw'], ['7.5', 'Tegelwerk', 'vw'], ['7.6', 'Voegwerk', 'vw']] },
  ];
  const KEURING_KOP = [['merk', 'Merk'], ['type', 'Type'], ['chassis', 'Chassisnr.'], ['park', 'Park'], ['plaats', 'Plaatsnr.'], ['opdrachtgever', 'Opdrachtgever'], ['adres', 'Adres'], ['postcode', 'Postcode & woonplaats'], ['telefoon', 'Telefoon'], ['email', 'E-mail klant']];
  const KEURING_OPSLAG = 'bh_keuring';
  let kr = null;          // keuring in de maak
  let krTekent = false;

  function legeKeuring() {
    return { kop: {}, datum: new Date().toISOString().slice(0, 10), wo: null, w: {}, t: {}, waar: {}, bijz: '', eind: '', getekend: false };
  }
  function laadKeuring() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(KEURING_OPSLAG) || 'null'); } catch (e) { c = null; }
    kr = Object.assign(legeKeuring(), c || {}, { getekend: false });
    KEURING_KOP.forEach(([k]) => { $('kr_' + k).value = kr.kop[k] || ''; });
    $('krDatum').value = kr.datum;
    $('krBijz').value = kr.bijz;
    tekenKeuring();
  }
  function bewaarKeuring() {
    if (!kr) return;
    KEURING_KOP.forEach(([k]) => { kr.kop[k] = $('kr_' + k).value; });
    kr.datum = $('krDatum').value;
    kr.bijz = $('krBijz').value;
    try { localStorage.setItem(KEURING_OPSLAG, JSON.stringify(Object.assign({}, kr, { getekend: false }))); } catch (e) { /* vol */ }
  }
  function vinkRijen() {
    const uit = [];
    KEURING.forEach((s) => s.rijen.forEach((r) => { if ((r[2] || 'v') === 'v' || r[2] === 'vt' || r[2] === 'vw') uit.push(r[0]); }));
    return uit;
  }
  function rijHtml(s, r) {
    const [nr, oms, soort = 'v', keuzes] = r;
    const kol = s.b ? KOL_B : KOL_A;
    let html = '<div class="krrij' + (kr.w[nr] !== undefined || (soort === 't' && kr.t[nr]) || (soort === 'k' && kr.w[nr]) ? ' klaar' : '') + '" data-rij="' + esc(nr) + '">' +
      '<div class="krlabel"><span class="krnr">' + esc(nr.replace(/[a-j]$/, '')) + '</span>' + esc(oms) + '</div>';
    if (soort === 't') {
      html += '<input class="krtekst" data-t="' + esc(nr) + '" value="' + esc(kr.t[nr] || '') + '" placeholder="' + (/bouwjaar/i.test(oms) ? 'Jaar' : 'Invullen') + '"' + (/bouwjaar/i.test(oms) ? ' inputmode="numeric"' : '') + '>';
    } else if (soort === 'k') {
      html += '<div class="krknoppen">' + keuzes.map((k) => '<button class="krk' + (kr.w[nr] === k ? ' aan' : '') + '" data-k="' + esc(nr) + '" data-waarde="' + esc(k) + '">' + esc(k) + '</button>').join('') + '</div>';
    } else {
      if (soort === 'vt') html += '<input class="krtekst kort" data-t="' + esc(nr) + '" value="' + esc(kr.t[nr] || '') + '" placeholder="Jaartal" inputmode="numeric">';
      html += '<div class="krknoppen">' + kol.map((k, i) => '<button class="krv k' + i + (kr.w[nr] === i ? ' aan' : '') + '" data-v="' + esc(nr) + '" data-i="' + i + '">' + (kr.w[nr] === i ? '✔ ' : '') + esc(k) + '</button>').join('') + '</div>';
      if (soort === 'vw') html += '<div class="krwaar">' + WAAR.map((w) => '<button class="krk klein' + ((kr.waar[nr] || []).indexOf(w) >= 0 ? ' aan' : '') + '" data-waar="' + esc(nr) + '" data-w="' + w + '">' + w + '</button>').join('') + '</div>';
    }
    return html + '</div>';
  }
  function tekenKeuring() {
    $('krSecties').innerHTML = KEURING.map((s) => '<section class="blok krsectie"><div class="krkop"><h2>' + esc(s.nr + '. ' + s.titel) + '</h2>' +
      '<button class="tekstknop" data-allesgoed="' + esc(s.nr) + '">Alles goed</button></div>' +
      s.rijen.map((r) => rijHtml(s, r)).join('') + '</section>').join('');
    document.querySelectorAll('#krEind button').forEach((b) => b.classList.toggle('aan', b.dataset.eind === kr.eind));
    tekenKrWo(); tekenKrTeller();
  }
  function tekenKrTeller() {
    const alle = vinkRijen();
    const gedaan = alle.filter((n) => kr.w[n] !== undefined).length;
    $('krTeller').textContent = gedaan + ' van ' + alle.length + ' afgevinkt';
    $('krTeller').classList.toggle('klaar', gedaan === alle.length);
  }
  function tekenKrWo() {
    $('krWoGekozen').hidden = !kr.wo;
    $('krWoZoek').hidden = !!kr.wo;
    $('krWoKeuze').hidden = !!kr.wo;
    if (kr.wo) $('krWoGekozen').innerHTML = '<div><b>' + esc(kr.wo.nr) + '</b> · ' + esc(kr.wo.klant || kr.wo.titel) + '</div><button class="weg" id="krWoWeg" aria-label="Andere werkorder">×</button>';
  }
  function zoekKrWo() {
    const q = $('krWoZoek').value.trim().toLowerCase();
    if (q.length < 2) { $('krWoKeuze').innerHTML = ''; return; }
    const lijst = data.werkorders.filter((w) => (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q.replace(/^w-?0*/, '')) >= 0).slice(0, 8);
    $('krWoKeuze').innerHTML = lijst.map((w) => '<button class="keuze" data-krwo="' + esc(w.id) + '"><b>' + esc(w.nr) + '</b> · ' + esc(w.klant || w.titel) + (w.plaats ? ' <span class="code">' + esc(w.plaats) + '</span>' : '') + '</button>').join('') || '<div class="leeg">Niets gevonden.</div>';
  }
  function krTekenWis() {
    const c = $('krTeken'), r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1a1d20';
    if (kr) kr.getekend = false;
  }
  function krPunt(e) { const r = $('krTeken').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  function keuringGegevens() {
    return KEURING.map((s) => ({
      nr: s.nr, titel: s.titel, kolommen: s.b ? KOL_LANG_B : KOL_LANG_A,
      rijen: s.rijen.map(([nr, oms, soort = 'v']) => ({
        nr: nr, oms: oms, soort: soort,
        keus: soort === 'v' || soort === 'vt' || soort === 'vw' ? (kr.w[nr] === undefined ? -1 : kr.w[nr]) : -1,
        waarde: soort === 'k' ? (kr.w[nr] || '') : (kr.t[nr] || ''),
        waar: (kr.waar[nr] || []).join(', '),
      })),
    }));
  }
  let krBevestig = 0;
  let krNieuwBev = 0;
  // Klanten zoeken in de klantenlijst uit Bouwmakers (via Google), voor opdrachtgever + e-mail.
  let klantTreffers = [], klantTimer = 0, klantVraag = 0;
  function zoekKlant() {
    clearTimeout(klantTimer);
    const q = $('kr_opdrachtgever').value.trim();
    if (q.length < 2) { $('krKlantKeuze').hidden = true; return; }
    klantTimer = setTimeout(async () => {
      const nr = ++klantVraag;
      const r = await api(metSleutel({ actie: 'klanten', q: q }), true);
      if (nr !== klantVraag || !r || !r.ok) return;
      klantTreffers = r.klanten || [];
      $('krKlantKeuze').innerHTML = klantTreffers.map((k, i) => '<button type="button" data-klant="' + i + '"><b>' + esc(k[0]) + '</b><span>' + esc([k[1], k[4]].filter(String).join(' · ')) + '</span></button>').join('');
      $('krKlantKeuze').hidden = !klantTreffers.length || document.activeElement !== $('kr_opdrachtgever');
    }, 350);
  }
  function vulKlant(k, overschrijf) {
    $('kr_opdrachtgever').value = k[0];
    [['kr_email', k[1]], ['kr_telefoon', k[2]], ['kr_adres', k[3]], ['kr_postcode', k[4]]].forEach(([id, v]) => { if (v && (overschrijf || !$(id).value)) $(id).value = v; });
    $('krKlantKeuze').hidden = true;
    bewaarKeuring();
  }
  function tekenKrMail() {
    $('knopKrMail').disabled = !data || !data.mail;
    $('krMailTip').hidden = !!(data && data.mail);
  }
  async function verstuurKeuring(mailen) {
    bewaarKeuring();
    mailen = mailen === true;
    if (mailen) {
      kr.kop.email = (kr.kop.email || '').replace(/\s+/g, '');
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(kr.kop.email)) { toast('Vul een goed e-mailadres van de klant in'); $('kr_email').focus(); return; }
    }
    if (!kr.kop.opdrachtgever && !kr.kop.park && !kr.wo) { toast('Vul in voor wie de keuring is (opdrachtgever of park)'); $('kr_opdrachtgever').focus(); return; }
    if (!kr.eind) { toast('Kies het eindresultaat: goedgekeurd of afgekeurd'); $('krEind').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const open = vinkRijen().filter((n) => kr.w[n] === undefined).length;
    if (open && Date.now() - krBevestig > 8000) {
      krBevestig = Date.now();
      toast('Nog ' + open + ' onderdelen niet afgevinkt. Tik nog een keer op versturen om toch te versturen.');
      return;
    }
    const r = await api(metSleutel({
      actie: 'keuring', mailen: mailen, werkorder: kr.wo ? kr.wo.id : '', kop: kr.kop, datum: kr.datum, secties: keuringGegevens(),
      bijzonderheden: kr.bijz, eindresultaat: kr.eind, handtekening: kr.getekend ? $('krTeken').toDataURL('image/png') : '',
    }));
    if (!r.ok) { toast(r.fout); return; }
    try { localStorage.removeItem(KEURING_OPSLAG); } catch (e) { /* niets */ }
    verwerkData(r);
    laadKeuring();
    krTekenWis();
    window.scrollTo(0, 0);
    toast((r.waarschuwing ? '⚠ ' : '✔ ') + r.melding);
  }
  function tekenKeuringen() {
    if (!$('krLijst')) return;
    $('krLijst').innerHTML = (data.keuringen || []).map((k) => '<div class="boeking"><div class="info"><b>' + esc(k.klant || '-') + (k.plaats ? ' · ' + esc(k.plaats) : '') + '</b><div class="klein">' + esc(k.tijd) +
      (data.kantoor ? ' · ' + esc(k.wie) : '') + '</div></div>' +
      '<span class="status ' + (k.eind === 'Goedgekeurd' ? 'geboekt' : 'fout') + '">' + esc(k.eind) + '</span> ' +
      (k.pdf ? '<button class="status geboekt pdfknop" data-pdf="keuring" data-id="' + esc(k.id) + '">PDF</button>' : '') +
      (k.pdf && k.email && data.mail ? ' <button class="status ' + (k.gemaild ? 'geboekt' : 'nieuw') + ' pdfknop" data-krmail="' + esc(k.id) + '" data-email="' + esc(k.email) + '">' + (k.gemaild ? '✔ gemaild' : '✉ mail') + '</button>' : '') + '</div>').join('') ||
      '<div class="leeg">Nog geen keuringen verstuurd.</div>';
  }
  let krMailBev = { id: '', t: 0 };
  function koppelKeuring() {
    laadKeuring();
    $('kr_opdrachtgever').addEventListener('input', zoekKlant);
    $('kr_opdrachtgever').addEventListener('blur', () => setTimeout(() => { $('krKlantKeuze').hidden = true; }, 250));
    $('krKlantKeuze').addEventListener('pointerdown', (e) => e.preventDefault());
    $('krKlantKeuze').addEventListener('click', (e) => { const b = e.target.closest('[data-klant]'); if (b) vulKlant(klantTreffers[Number(b.dataset.klant)], true); });
    $('knopKrMail').addEventListener('click', () => verstuurKeuring(true));
    $('krLijst').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-krmail]');
      if (!b) return;
      if (krMailBev.id !== b.dataset.krmail || Date.now() - krMailBev.t > 8000) { krMailBev = { id: b.dataset.krmail, t: Date.now() }; toast('Tik nog een keer om de PDF te mailen naar ' + b.dataset.email); return; }
      krMailBev = { id: '', t: 0 };
      const r = await api(metSleutel({ actie: 'keuringMail', id: b.dataset.krmail, email: b.dataset.email }));
      if (!r || !r.ok) { toast((r && r.fout) || 'Mailen lukte niet'); return; }
      verwerkData(r);
      toast('✔ ' + r.melding);
    });
    KEURING_KOP.forEach(([k]) => $('kr_' + k).addEventListener('input', bewaarKeuring));
    ['krDatum', 'krBijz'].forEach((id) => $(id).addEventListener('input', bewaarKeuring));
    $('krSecties').addEventListener('click', (e) => {
      const v = e.target.closest('[data-v]'), k = e.target.closest('[data-k]'), w = e.target.closest('[data-waar]'), a = e.target.closest('[data-allesgoed]');
      if (v) { const nr = v.dataset.v, i = Number(v.dataset.i); if (kr.w[nr] === i) delete kr.w[nr]; else kr.w[nr] = i; }
      else if (k) { const nr = k.dataset.k; kr.w[nr] = kr.w[nr] === k.dataset.waarde ? '' : k.dataset.waarde; }
      else if (w) { const nr = w.dataset.waar, lijst = kr.waar[nr] || []; const p = lijst.indexOf(w.dataset.w); if (p >= 0) lijst.splice(p, 1); else lijst.push(w.dataset.w); kr.waar[nr] = lijst; }
      else if (a) {
        const s = KEURING.find((x) => x.nr === a.dataset.allesgoed);
        s.rijen.forEach(([nr, , soort = 'v']) => { if ((soort === 'v' || soort === 'vt' || soort === 'vw') && kr.w[nr] === undefined) kr.w[nr] = 0; });
      } else return;
      const y = window.scrollY;
      tekenKeuring(); bewaarKeuring();
      window.scrollTo(0, y);
    });
    $('krSecties').addEventListener('input', (e) => {
      const t = e.target.closest('[data-t]');
      if (!t) return;
      kr.t[t.dataset.t] = t.value;
      t.closest('.krrij').classList.toggle('klaar', !!t.value || kr.w[t.dataset.t] !== undefined);
      bewaarKeuring();
    });
    $('krEind').addEventListener('click', (e) => { const b = e.target.closest('[data-eind]'); if (b) { kr.eind = b.dataset.eind; tekenKeuring(); bewaarKeuring(); } });
    $('krWoZoek').addEventListener('input', zoekKrWo);
    $('krWoKeuze').addEventListener('click', (e) => {
      const b = e.target.closest('[data-krwo]');
      if (!b) return;
      const w = data.werkorders.find((x) => x.id === b.dataset.krwo);
      if (!w) return;
      kr.wo = { id: w.id, nr: w.nr, klant: w.klant, titel: w.titel };
      if (!$('kr_opdrachtgever').value) $('kr_opdrachtgever').value = w.klant || '';
      if (!$('kr_email').value && w.email) $('kr_email').value = w.email;
      if (!$('kr_adres').value) $('kr_adres').value = w.adres || '';
      if (!$('kr_postcode').value) $('kr_postcode').value = w.plaats || '';
      const kavel = (w.titel || '').match(/kavel\s*:?\s*([\w-]+)/i);
      if (kavel && !$('kr_plaats').value) $('kr_plaats').value = kavel[1];
      if (!$('kr_park').value) { const p = (w.titel || '').split(/\s+-\s+/)[0].trim(); if (p && p !== w.titel) $('kr_park').value = p; }
      $('krWoZoek').value = ''; $('krWoKeuze').innerHTML = '';
      tekenKrWo(); bewaarKeuring();
    });
    $('krWoGekozen').addEventListener('click', (e) => { if (e.target.id === 'krWoWeg') { kr.wo = null; tekenKrWo(); bewaarKeuring(); } });
    $('knopKrSpreek').addEventListener('click', () => startLuisteren({ vak: 'krBijz', tip: 'krTip', knop: 'knopKrSpreek', scheiding: '. ', bewaar: bewaarKeuring }));
    const c = $('krTeken');
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); krTekent = true; c.setPointerCapture(e.pointerId); const [px, py] = krPunt(e); const x = c.getContext('2d'); x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke(); kr.getekend = true; });
    c.addEventListener('pointermove', (e) => { if (!krTekent) return; e.preventDefault(); const [px, py] = krPunt(e); const x = c.getContext('2d'); x.lineTo(px, py); x.stroke(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { krTekent = false; }));
    $('krTekenWis').addEventListener('click', krTekenWis);
    $('knopKrNieuw').addEventListener('click', () => {
      if (Date.now() - krNieuwBev < 8000) { krNieuwBev = 0; try { localStorage.removeItem(KEURING_OPSLAG); } catch (e) { /* niets */ } laadKeuring(); krTekenWis(); window.scrollTo(0, 0); toast('Leeg formulier'); return; }
      krNieuwBev = Date.now(); toast('Tik nog een keer om alles te wissen en opnieuw te beginnen');
    });
    $('knopKrVerstuur').addEventListener('click', () => verstuurKeuring(false));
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
    koppelKeuring();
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

  async function start() {
    koppel();
    if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!lees()) { toonLogin(); return; }
    const r = await api(metSleutel({ actie: 'data' }));
    if (!r.ok) { if (!r.opnieuw) toonLogin(r.fout); return; }
    verwerkData(r);
    toon('Planning');
    aiCheck();
  }
  start();
})();
