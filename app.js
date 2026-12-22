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
      if (r && r.opnieuw) { wis(); try { localStorage.removeItem('bh_data'); } catch (e) { /* niets */ } toonLogin(r.fout); }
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

  /* ---------- versturen op de achtergrond ---------- */
  // De monteur hoeft niet te wachten op Google: het scherm gaat meteen verder en onderin staat
  // een balkje "wordt verstuurd". Lukt het niet, dan blijft het staan met een knop Opnieuw.
  const onderweg = [];
  function tekenOnderweg() {
    const el = $('onderweg');
    el.hidden = !onderweg.length;
    el.innerHTML = onderweg.map((x, i) => '<div class="ow ' + x.status + '">' +
      (x.status === 'bezig' ? '<span class="owdraai"></span><span>' + esc(x.label) + ' wordt verstuurd…</span>'
        : '<span>⚠ ' + esc(x.label) + ' niet verstuurd' + (x.fout ? ': ' + esc(x.fout) : '') + '</span><button data-owopnieuw="' + i + '">Opnieuw</button><button data-owweg="' + i + '" aria-label="Sluiten">×</button>') + '</div>').join('');
  }
  async function stuurItem(x) {
    x.status = 'bezig'; tekenOnderweg();
    const r = await api(x.req, true);
    if (r && r.ok) {
      onderweg.splice(onderweg.indexOf(x), 1); tekenOnderweg();
      x.klaar(r);
      toast('✔ ' + (r.melding || x.label + ' verstuurd'));
    } else {
      x.status = 'fout'; x.fout = (r && r.fout) || 'geen verbinding'; tekenOnderweg();
      toast('⚠ ' + x.label + ' niet verstuurd. Tik onderin op Opnieuw.');
    }
  }
  function achtergrond(label, req, klaar) {
    const x = { label: label, req: req, klaar: klaar, status: 'bezig' };
    onderweg.push(x);
    stuurItem(x);
  }
  window.addEventListener('beforeunload', (e) => { if (onderweg.some((x) => x.status === 'bezig')) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- schermen ---------- */
  const SCHERMEN = ['Login', 'Planning', 'Lijst', 'Wo', 'Opname', 'Keuring', 'Bus', 'Geboekt', 'Voorraad', 'Beheer', 'Scan', 'Tekening', 'Uren', 'Verlof'];
  /* Onderste balk = groepen. Werk en Kantoor hebben bovenaan een keuze tussen schermen. */
  const GROEPEN = { Planning: ['Planning'], Werk: ['Geboekt', 'Opname', 'Keuring', 'Tekening', 'Lijst'], Uren: ['Uren', 'Verlof'], Kantoor: ['Scan', 'Voorraad'] };
  const GROEP_VAN = {};
  Object.keys(GROEPEN).forEach((g) => GROEPEN[g].forEach((t) => { GROEP_VAN[t] = g; }));
  const laatsteInGroep = {};
  function openGroep(g) {
    const zichtbaar = (t) => { const b = document.querySelector('.subtabs button[data-tab="' + t + '"]'); return !b || !b.hidden; };
    const keus = laatsteInGroep[g] && zichtbaar(laatsteInGroep[g]) ? laatsteInGroep[g] : GROEPEN[g].find(zichtbaar);
    if (keus) toon(keus);
  }
  let huidig = '';
  function toon(naam, terug) {
    SCHERMEN.forEach((s) => { $('scherm' + s).hidden = s !== naam; });
    $('tabs').hidden = naam === 'Login';
    $('knopUit').hidden = naam === 'Login' || naam === 'Wo';
    $('knopTerug').hidden = naam !== 'Wo' && naam !== 'Lijst';
    huidig = naam;
    $('kopWat').textContent = { Planning: 'Planning', Wo: 'Werkbon', Lijst: 'Klus zoeken', Bus: 'Mijn bus', Uren: 'Uren', Beheer: 'Beheer', Login: 'Werkbonnen' }[naam] || GROEP_VAN[naam] || '';
    const groep = GROEP_VAN[naam];
    if (groep) {
      if (naam !== 'Lijst') laatsteInGroep[groep] = naam;
      document.querySelectorAll('.tabs button[data-groep]').forEach((b) => b.classList.toggle('actief', b.dataset.groep === groep));
    }
    document.querySelectorAll('.subtabs button[data-tab]').forEach((b) => b.classList.toggle('actief', b.dataset.tab === (naam === 'Lijst' ? 'Geboekt' : naam)));
    $('tabBeheer').classList.toggle('actief', naam === 'Beheer');
    if (naam === 'Beheer') document.querySelectorAll('.tabs button[data-groep]').forEach((b) => b.classList.remove('actief'));
    // Keuzeknoppen bovenaan alleen tonen als de groep meer dan één zichtbaar scherm heeft.
    const rij = groep && document.querySelector('.subtabs [data-groep="' + groep + '"]');
    const zichtbaar = rij ? rij.querySelectorAll('button[data-tab]:not([hidden])').length : 0;
    document.querySelectorAll('.subtabs [data-groep]').forEach((d) => { d.hidden = d !== rij; });
    $('subTabs').hidden = zichtbaar < 2;
    if (!terug) geschiedenis.push(naam);
    if (naam === 'Keuring') { kiesKrSoort(krSoort, true); laadFmLijst(); }
    if (naam === 'Beheer' && window.BEHEER) window.BEHEER.open();
    if (naam === 'Scan' && window.SCAN) window.SCAN.open();
    if (naam === 'Tekening' && window.TEKENING) window.TEKENING.open();
    if (naam === 'Uren' && window.UREN) window.UREN.open();
    if (naam === 'Verlof' && window.VERLOF) window.VERLOF.open();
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

  const DATA_OPSLAG = 'bh_data';
  function verwerkData(r) {
    data = r;
    // Laatste stand bewaren: dan opent de app de volgende keer meteen (verversen gaat op de achtergrond).
    try { const k = Object.assign({}, r); delete k.sleutel; delete k.melding; delete k.fout; localStorage.setItem(DATA_OPSLAG, JSON.stringify(k)); } catch (e) { /* vol */ }
    $('hallo').textContent = 'Hoi ' + r.naam.split(' ')[0];
    $('busNaam').textContent = r.bus || 'geen bus';
    $('busNaam').hidden = !r.bus;
    $('tabVoorraad').hidden = !r.kantoor;
    $('tabScan').hidden = !r.kantoor; $('tabTekening').hidden = !r.kantoor; $('knopScanOpen').hidden = !r.kantoor;
    $('tabKantoor').hidden = !r.kantoor;
    if (window.BEHEER) window.BEHEER.check(r.naam);
    if (window.UREN) window.UREN.voorladen();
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
  /* Lange klantnamen uit Bouwmakers inkorten, bv.
     "Beekbergen - Droompark Beekbergen - Hoge Bergweg 16 (ingang blauw) EuroParcs Beekbergen" -> "EuroParcs Beekbergen" */
  function kortNaam(k) {
    k = String(k || '').trim();
    if (k.indexOf(' - ') < 0 && k.length <= 40) return k;
    const naHaakje = k.indexOf(')') >= 0 ? k.slice(k.lastIndexOf(')') + 1).trim() : '';
    if (naHaakje.length >= 3) return naHaakje;
    const delen = k.split(' - ').map((x) => x.trim()).filter(Boolean);
    if (delen.length >= 2) return delen[1];
    return k;
  }
  function planTijd(p) {
    if (p.start === '08:00' && (p.eind === '17:00' || !p.eind)) return 'Hele dag';
    return p.start + (p.eind ? ' – ' + p.eind : '');
  }
  /* Planning: bovenaan een strook met dagen, daaronder per medewerker één blok met zijn klussen. */
  let planDag = '';
  const KORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function isIk(wie) {
    const a = String(wie || '').trim().toLowerCase(), n = String((data && data.naam) || '').trim().toLowerCase();
    return !!a && (a === n || n.indexOf(a + ' ') === 0 || a.split(' ')[0] === n.split(' ')[0]);
  }
  function planDagen(lijst) {
    const datums = lijst.map((p) => p.datum).concat([data.vandaag]).filter(Boolean).sort();
    const heeft = {};
    lijst.forEach((p) => { heeft[p.datum] = true; });
    const uit = [];
    for (let d = new Date(datums[0] + 'T12:00:00'), eind = new Date(datums[datums.length - 1] + 'T12:00:00'); d <= eind && uit.length < 40; d.setDate(d.getDate() + 1)) {
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      if (!weekend || heeft[iso] || iso === data.vandaag) uit.push(iso);
    }
    return uit;
  }
  function tekenPlanning() {
    const lijst = data.planning || [];
    const gedaan = {};
    (data.werkbonnen || []).forEach((b) => { gedaan[b.wo] = true; });
    const dagen = planDagen(lijst);
    if (dagen.indexOf(planDag) < 0) planDag = data.vandaag;
    const ikWerk = {}, aantal = {};
    lijst.forEach((p) => { aantal[p.datum] = (aantal[p.datum] || 0) + 1; if (isIk(p.wie) || !data.kantoor) ikWerk[p.datum] = true; });
    $('dagStrip').innerHTML = dagen.map((d) => {
      const x = new Date(d + 'T12:00:00');
      return '<button role="tab" data-dag="' + d + '" class="' + (d === planDag ? 'actief' : '') + (aantal[d] ? ' heeft' : '') + (ikWerk[d] ? ' ikwerk' : '') + '">' +
        '<span class="wd">' + (d === data.vandaag ? 'vandaag' : KORT[x.getDay()]) + '</span><span class="nr">' + x.getDate() + '</span></button>';
    }).join('');
    const knop = $('dagStrip').querySelector('.actief');
    if (knop && knop.scrollIntoView) knop.scrollIntoView({ block: 'nearest', inline: 'center' });

    // Klussen van de gekozen dag, per medewerker.
    const personen = [], perPersoon = {};
    lijst.forEach((p, i) => {
      if (p.datum !== planDag) return;
      const wie = (p.wie || '').trim() || 'Nog niet ingedeeld';
      if (!perPersoon[wie]) { perPersoon[wie] = { naam: wie, ik: isIk(p.wie) || !data.kantoor, items: [] }; personen.push(perPersoon[wie]); }
      perPersoon[wie].items.push({ p: p, i: i });
    });
    const vroegste = (x) => x.items.reduce((m, y) => (y.p.start && y.p.start < m ? y.p.start : m), '99:99');
    personen.forEach((x) => x.items.sort((a, b) => String(a.p.start).localeCompare(String(b.p.start))));
    personen.sort((a, b) => (b.ik - a.ik) || vroegste(a).localeCompare(vroegste(b)) || a.naam.localeCompare(b.naam));

    const x = new Date(planDag + 'T12:00:00');
    const dagTekst = dagNaam(planDag);
    const vol = (/^(Vandaag|Morgen)$/.test(dagTekst) ? dagTekst + ', ' + DAGEN[x.getDay()] : DAGEN[x.getDay()].replace(/^./, (c) => c.toUpperCase())) + ' ' + x.getDate() + ' ' + MAANDEN[x.getMonth()];
    const totaal = personen.reduce((n, y) => n + y.items.length, 0);
    let html = '<h2>' + esc(vol) + (totaal ? ' <span class="telling">· ' + totaal + (totaal === 1 ? ' klus' : ' klussen') + (data.kantoor && personen.length > 1 ? ', ' + personen.length + ' mensen' : '') + '</span>' : '') + '</h2>';
    const regel = (p, i) => '<button class="kaart plan' + (gedaan[p.wo] ? ' gedaan' : '') + '" data-plan="' + i + '">' +
      '<div class="wonr">' + esc(planTijd(p)) + (p.nr ? ' · ' + esc(p.nr) : '') + (gedaan[p.wo] ? ' <span class="vink">✔ werkbon</span>' : '') + '</div>' +
      '<div class="t">' + esc(kortNaam(p.klant) || 'Geen klant') + '</div>' +
      (p.adres ? '<div class="klein">' + esc(p.adres) + '</div>' : '') +
      (p.oms ? '<div class="klein oms">' + esc(p.oms) + '</div>' : '') + '</button>';
    personen.forEach((y) => {
      html += '<section class="persoon' + (y.ik ? ' ik' : '') + '"><div class="persoonkop"><span class="avatar">' + esc(y.naam.charAt(0).toUpperCase()) + '</span>' +
        '<span class="naam">' + esc(y.naam) + (y.ik && data.kantoor ? ' <span class="zacht">(jij)</span>' : '') + '</span>' +
        '<span class="telling">' + y.items.length + (y.items.length === 1 ? ' klus' : ' klussen') + '</span></div>' +
        y.items.map((z) => regel(z.p, z.i)).join('') + '</section>';
    });
    if (!totaal) html += '<div class="leeg">' + (lijst.length ? 'Op deze dag staat er niets in de planning. Kies hierboven een andere dag.' : 'Er staat deze week niets voor je in de planning. Staat je klus er niet bij? Zoek hem bij <b>Werk</b> › <b>Andere klus zoeken</b>.') + '</div>';
    $('planLijst').innerHTML = html;
  }
  function openPlan(i) {
    const p = data.planning[i];
    if (!p || !p.wo) { toast('Hier hangt geen werkorder aan. Zoek de klus via Werkbonnen › Andere klus zoeken.'); return; }
    const w = data.werkorders.find((x) => x.id === p.wo) || { id: p.wo, nr: p.nr, titel: '', klant: p.klant, adres: p.adres, plaats: '' };
    const duur = p.start && p.eind ? (Number(p.eind.slice(0, 2)) * 60 + Number(p.eind.slice(3)) - Number(p.start.slice(0, 2)) * 60 - Number(p.start.slice(3))) / 60 : 0;
    openWo(w, { datum: p.datum, begin: p.start, uren: duur > 0 && duur <= 10 ? duur : 1, oms: p.oms });
  }

  /* ---------- werkbon ---------- */
  const CONCEPT = 'bh_concept_';
  function openWo(w, plan) {
    if (typeof w === 'string') w = data.werkorders.find((x) => x.id === w);
    if (w && onderweg.some((x) => x.status === 'bezig' && x.req.actie === 'werkbon' && x.req.werkorder === w.id)) { toast('De werkbon voor deze klus wordt nog verstuurd. Even geduld.'); return; }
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
    bewaarConcept();
    const woId = wo.id;
    achtergrond('Werkbon ' + (wo.nr || ''), metSleutel({
      actie: 'werkbon', werkorder: wo.id, datum: bon.datum, werk: werk, uren: bon.uren, begin: $('begin').value,
      regels: regels.filter((x) => x.id && Number(x.aantal) > 0), fotos: bon.fotos, klaar: bon.klaar,
      naamKlant: $('naamKlant').value.trim(), handtekening: bon.getekend ? $('teken').toDataURL('image/png') : '',
    }), (r) => {
      try { localStorage.removeItem(CONCEPT + woId); } catch (e) { /* niets */ }
      verwerkData(r);
    });
    toon('Planning');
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
    achtergrond('Opname ' + (op.wo ? op.wo.nr : op.klant.trim() || op.adres.trim()), metSleutel({
      actie: 'opname', werkorder: op.wie === 'wo' && op.wo ? op.wo.id : '', klant: op.klant.trim(), adres: op.adres.trim(), telefoon: op.tel.trim(),
      tekst: op.tekst.trim(), omschrijving: op.oms.trim(), regels: op.regels.filter((x) => Number(x.aantal) > 0 && (x.id || x.gezegd)),
      uren: op.uren, personen: op.personen, vragen: op.vragen, fotos: op.fotos,
    }), (r) => verwerkData(r));
    // Formulier meteen leeg voor de volgende opname; lukt versturen niet, dan staat hij onderin klaar met Opnieuw.
    try { localStorage.removeItem(OPNAME); } catch (e) { /* niets */ }
    laadOpname();
    $('knopOpUitwerken').textContent = '✨ Uitwerken';
    window.scrollTo(0, 0);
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
    return { kop: {}, datum: new Date().toISOString().slice(0, 10), wo: null, w: {}, t: {}, waar: {}, bijz: '', eind: '', getekend: false, fotos: [], auto: {}, info: null };
  }
  function laadKeuring() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(KEURING_OPSLAG) || 'null'); } catch (e) { c = null; }
    kr = Object.assign(legeKeuring(), c || {}, { getekend: false, fotos: [] });
    tekenKrFotos();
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
    try { localStorage.setItem(KEURING_OPSLAG, JSON.stringify(Object.assign({}, kr, { getekend: false, fotos: [] }))); } catch (e) { /* vol */ }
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
    [['kr_email', k[1]], ['kr_telefoon', k[2]], ['kr_adres', k[3]], ['kr_postcode', k[4]]].forEach(([id, v]) => { if (overschrijf || (v && !$(id).value)) $(id).value = v || ''; });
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
    let fotoMelding = '';
    if (kr.fotos.length) {
      const rf = await verstuurKrFotos(kr.kop, kr.datum);
      fotoMelding = rf && rf.ok ? ' + ' + kr.fotos.length + (kr.fotos.length > 1 ? " foto's" : ' foto') : ". ⚠ Foto's niet verstuurd: " + serverFout(rf);
    }
    try { localStorage.removeItem(KEURING_OPSLAG); } catch (e) { /* niets */ }
    verwerkData(r);
    laadKeuring();
    krTekenWis();
    window.scrollTo(0, 0);
    toast((r.waarschuwing || /⚠/.test(fotoMelding) ? '⚠ ' : '✔ ') + r.melding + fotoMelding);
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
  function tekenKrFotos() {
    $('krFotoLijst').innerHTML = kr.fotos.map((f, i) => '<div class="foto"><img src="' + f + '" alt=""><button class="weg" data-krfoto="' + i + '" aria-label="Foto weghalen">×</button></div>').join('');
  }
  let krMailBev = { id: '', t: 0 };
  function koppelKeuring() {
    laadKeuring();
    $('kr_opdrachtgever').addEventListener('input', () => { kr.info = null; zoekKlant(); });
    $('kr_opdrachtgever').addEventListener('blur', () => setTimeout(() => { $('krKlantKeuze').hidden = true; }, 250));
    $('krKlantKeuze').addEventListener('pointerdown', (e) => e.preventDefault());
    $('krKlantKeuze').addEventListener('click', (e) => { const b = e.target.closest('[data-klant]'); if (!b) return; const k = klantTreffers[Number(b.dataset.klant)]; vulKlant(k, true); haalTechniek('caravan', k[0], k[3]); });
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
      haalTechniek('caravan', w.klant, w.adres, kavel ? kavel[1] : '');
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
    $('krFotoIn').addEventListener('change', async (e) => {
      for (const f of Array.from(e.target.files)) {
        if (kr.fotos.length >= 8) { toast("Maximaal 8 foto's"); break; }
        const d = await verklein(f);
        if (d) kr.fotos.push(d);
      }
      e.target.value = '';
      tekenKrFotos();
    });
    $('krFotoLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-krfoto]'); if (b) { kr.fotos.splice(Number(b.dataset.krfoto), 1); tekenKrFotos(); } });
  }

  /* ---------- formulieren: opleverrapportage onderhoud ketel + gasdichtheidsverklaring ---------- */
  // Velden overgenomen uit "Werkbon gasverbrandingstoestel V2406-2.xlsx" en "BASISBESTAND Gasdichtheidsverklaring.xlsm".
  // Meetapparatuur per technicus (tabblad Filedata van de werkbon): [drukmeter, rookgasmeter].
  const MEETAPP = {
    dave: ['Euro Index Blauwe Lijn S2601 SN: 036008981', 'Testo 300 Flue Gas Analyzer SN: 63563583'],
    davey: ['Euro Index Blauwe Lijn S4601-ST SN:36603619', 'Testo 320 SN:3242369'],
    eddie: ['Euro Index Blauwe Lijn S2601 SN: 036010333', 'Testo 300 Flue Gas Analyzer SN: 63563583'],
    jonathan: ['Euro Index Blauwe Lijn S2601 SN: 036009097', 'Testo 300 Flue Gas Analyzer SN: 63561787'],
    nico: ['Euro Index Blauwe Lijn S2601 SN: 036011893', 'Testo 300 Flue Gas Analyzer SN: 63561787'],
    robbin: ['Euro Index Blauwe Lijn S4601-ST SN:36604646', 'Testo 300 Flue Gas Analyzer SN: 62185121'],
    willibrord: ['Euro Index Blauwe lIjn S2401-015A SN:32405789', 'Testo 300 SN:63568517'],
  };
  const AKKOORD = ['Akkoord', 'Niet akkoord', 'n.v.t.'];
  const FORM = {
    ketel: {
      opslag: 'bh_form_ketel', max: 8,
      velden: [
        ['soort', 'Soort beurt', 'keus', ['Onderhoud ketel', 'Onderhoud kachel', 'Onderhoud geiser', 'Inbedrijfname ketel']],
        ['datum', 'Datum', 'datum'], ['locatie', 'Locatie'], ['kavel', 'Kavel'],
        ['klant', 'Klant', 'klant'], ['adres', 'Adres'], ['postcode', 'Postcode'], ['plaats', 'Plaats'],
        ['toestel', 'Merk/type toestel'], ['serie', 'Serienummer/bouwjaar'], ['classificatie', 'Toestel classificatie'],
        ['gassoort', 'Gassoort', 'keus', ['aardgas', 'propaangas']],
        ['technicus', 'Technicus'], ['drukmeter', 'Meetapp. drukmeter'], ['rookgasmeter', 'Meetapp. rookgasmeter'],
        ['email', 'E-mail klant', 'email'],
      ],
      controles: ['Identificeren met Vakpaspoort en meting omgevingslucht', 'Opstellingsruimte volgens monteurshandboek', 'RGA / LTV volgens monteurshandboek',
        'Verbindingen niet plakken, kitten, lijmen of schroeven', 'Stormbeugel of beugel aan schachtwand', 'Gasdichtheid toevoerleiding', 'Opleveringsfoto(s)'],
      metingen: [['branderdruk', 'mbar'], ['O2 in rookgasafvoer bij vollast', '%'], ['CO2 uitstoot bij vollast %', ''], ['CO uitstoot bij vollast ppm', ''],
        ['O2 in rookgasafvoer bij deellast', '%'], ['CO2 uitstoot bij deellast %', ''], ['CO uitstoot bij deellast ppm', ''],
        ['gasvoordruk (dynamisch)', 'mbar'], ['gasvoordruk (statisch)', 'mbar']],
      slot: ['materialen / onderhoudset op werkbon vermeld'],
    },
    gasdicht: {
      opslag: 'bh_form_gas', max: 8,
      velden: [['datum', 'Hierbij verklaart ondergetekende dat op datum', 'datum'], ['locatie', 'Locatie'], ['naam', 'Naam', 'klant'], ['adres', 'Adres'], ['postcode', 'Postcode/Plaats'], ['email', 'E-mail klant', 'email']],
      onder: [['keurmeester', 'Keurmeester'], ['plaats', 'Plaats'], ['datum2', 'Datum', 'datum']],
      tekst: 'de propaan-/aardgas leiding is gecontroleerd op gasdichtheid en dat de installatie tot de gasafsluiters zijn afgeperst en gasdicht zijn bevonden. Deze verklaring is een momentopname en geldend tot het moment dat er werkzaamheden aan de installatie zijn uitgevoerd.',
    },
  };
  const VOORVOEG = { ketel: 'fk', gasdicht: 'fg' };
  const fm = { ketel: null, gasdicht: null };
  let krSoort = 'caravan';
  let fmLijst = [];
  let fmGeladen = false;

  function vandaagIso() { return new Date().toISOString().slice(0, 10); }
  function voornaam() { return data && data.naam ? data.naam.split(' ')[0] : ''; }
  function legeForm(soort) {
    const f = { v: {}, c: {}, m: {}, s: {}, opmerking: '', wo: null, fotos: [], getekend: false, auto: {}, info: null };
    f.v.datum = vandaagIso();
    if (soort === 'ketel') {
      f.v.technicus = voornaam();
      const mt = MEETAPP[f.v.technicus.toLowerCase()];
      if (mt) { f.v.drukmeter = mt[0]; f.v.rookgasmeter = mt[1]; }
    } else { f.v.keurmeester = voornaam(); f.v.datum2 = f.v.datum; }
    return f;
  }
  function laadForm(soort) {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(FORM[soort].opslag) || 'null'); } catch (e) { c = null; }
    fm[soort] = Object.assign(legeForm(soort), c || {}, { fotos: [], getekend: false });
    tekenForm(soort);
  }
  function bewaarForm(soort) {
    const f = fm[soort];
    if (!f) return;
    if (soort === 'ketel') f.opmerking = $('fk_opmerking').value;
    try { localStorage.setItem(FORM[soort].opslag, JSON.stringify(Object.assign({}, f, { fotos: [], getekend: false }))); } catch (e) { /* vol */ }
  }
  function veldHtml(soort, [k, label, type, keuzes]) {
    const f = fm[soort], p = VOORVOEG[soort], w = f.v[k] || '';
    if (type === 'keus') {
      return '<div class="fmbreed" style="grid-column:1/-1"><span class="fmlabel">' + esc(label) + '</span><div class="krknoppen">' +
        keuzes.map((x) => '<button class="krk' + (w === x ? ' aan' : '') + '" data-fkeus="' + esc(k) + '" data-waarde="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div></div>';
    }
    if (type === 'klant') {
      return '<label class="krklant">' + esc(label) + '<input id="' + p + '_' + k + '" data-fv="' + esc(k) + '" value="' + esc(w) + '" autocomplete="off" placeholder="Typ om een klant te zoeken"><div id="' + p + 'KlantKeuze" class="krsuggest" hidden></div></label>';
    }
    return '<label>' + esc(label) + '<input id="' + p + '_' + k + '" data-fv="' + esc(k) + '" value="' + esc(w) + '"' + (type === 'datum' ? ' type="date"' : type === 'email' ? ' type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"' : '') + '></label>';
  }
  function akkoordRij(f, groep, i, oms) {
    const w = f[groep][i];
    return '<div class="krrij' + (w ? ' klaar' : '') + '"><div class="krlabel">' + esc(oms) + '</div><div class="krknoppen fm3">' +
      AKKOORD.map((x, j) => '<button class="krv k' + [0, 1, 3][j] + (w === x ? ' aan' : '') + '" data-fc="' + groep + '" data-i="' + i + '" data-waarde="' + esc(x) + '">' + (w === x ? '✔ ' : '') + esc(x) + '</button>').join('') + '</div></div>';
  }
  function tekenForm(soort) {
    const f = fm[soort], d = FORM[soort], p = VOORVOEG[soort];
    $(p + 'Velden').innerHTML = d.velden.map((v) => veldHtml(soort, v)).join('');
    if (soort === 'ketel') {
      $('fkControles').innerHTML = d.controles.map((o, i) => akkoordRij(f, 'c', i, o + (i === 6 && f.fotos.length ? ' (' + f.fotos.length + ' foto' + (f.fotos.length > 1 ? "'s" : '') + ')' : ''))).join('');
      $('fkMetingen').innerHTML = d.metingen.map(([o, e], i) => '<div class="krrij' + (f.m[i] ? ' klaar' : '') + '"><div class="krlabel">' + esc(o) + '</div>' +
        '<input class="krtekst fmwaarde" data-fm="' + i + '" value="' + esc(f.m[i] || '') + '" inputmode="decimal" placeholder="Waarde"><span class="fmeenheid">' + esc(e) + '</span></div>').join('');
      $('fkSlot').innerHTML = d.slot.map((o, i) => akkoordRij(f, 's', i, o)).join('');
      $('fk_opmerking').value = f.opmerking || '';
    } else {
      $('fgTekst').textContent = d.tekst;
      $('fgOnder').innerHTML = d.onder.map((v) => veldHtml(soort, v)).join('');
    }
    tekenFormWo(soort); tekenFormFotos(soort);
  }
  function tekenFormWo(soort) {
    const f = fm[soort], p = VOORVOEG[soort];
    $(p + 'WoGekozen').hidden = !f.wo; $(p + 'WoZoek').hidden = !!f.wo; $(p + 'WoKeuze').hidden = !!f.wo;
    if (f.wo) $(p + 'WoGekozen').innerHTML = '<div><b>' + esc(f.wo.nr) + '</b> · ' + esc(f.wo.klant || f.wo.titel) + '</div><button class="weg" data-fwoweg="1" aria-label="Andere werkorder">×</button>';
  }
  function tekenFormFotos(soort) {
    const f = fm[soort], p = VOORVOEG[soort];
    $(p + 'FotoLijst').innerHTML = f.fotos.map((x, i) => '<div class="foto"><img src="' + x + '" alt=""><button class="weg" data-ffoto="' + i + '" aria-label="Foto weghalen">×</button></div>').join('');
  }
  function zetVeld(soort, k, w) {
    fm[soort].v[k] = w;
    const el = $(VOORVOEG[soort] + '_' + k);
    if (el) el.value = w;
  }
  function vulUitWo(soort, w) {
    const f = fm[soort], leeg = (k) => !f.v[k];
    const kavel = (w.titel || '').match(/kavel\s*:?\s*([\w-]+)/i);
    const park = (w.titel || '').split(/\s+-\s+/)[0].trim();
    const pc = String(w.plaats || '').match(/^\s*(\d{4}\s?[A-Z]{2})\s*(.*)$/i);
    if (leeg('email') && w.email) zetVeld(soort, 'email', w.email);
    if (soort === 'ketel') {
      if (leeg('klant')) zetVeld(soort, 'klant', w.klant || '');
      if (leeg('adres')) zetVeld(soort, 'adres', w.adres || '');
      if (pc) { if (leeg('postcode')) zetVeld(soort, 'postcode', pc[1]); if (leeg('plaats')) zetVeld(soort, 'plaats', pc[2]); }
      else if (leeg('plaats')) zetVeld(soort, 'plaats', w.plaats || '');
      if (kavel && leeg('kavel')) zetVeld(soort, 'kavel', kavel[1]);
      if (park && park !== w.titel && leeg('locatie')) zetVeld(soort, 'locatie', park);
    } else {
      if (leeg('naam')) zetVeld(soort, 'naam', w.klant || '');
      if (leeg('adres')) zetVeld(soort, 'adres', w.adres || '');
      if (leeg('postcode')) zetVeld(soort, 'postcode', w.plaats || '');
      if (leeg('locatie') && park && park !== w.titel) zetVeld(soort, 'locatie', park + (kavel ? ', kavel ' + kavel[1] : ''));
      if (leeg('plaats') && pc) zetVeld(soort, 'plaats', pc[2]);
    }
  }
  function vulUitKlant(soort, k) {
    // k = [naam, email, telefoon, adres, postcode+plaats]
    const pc = String(k[4] || '').match(/^\s*(\d{4}\s?[A-Z]{2})\s*(.*)$/i);
    if (k[1]) zetVeld(soort, 'email', k[1]);
    if (soort === 'ketel') {
      zetVeld(soort, 'klant', k[0]);
      if (k[3]) zetVeld(soort, 'adres', k[3]);
      if (pc) { zetVeld(soort, 'postcode', pc[1]); zetVeld(soort, 'plaats', pc[2]); } else if (k[4]) zetVeld(soort, 'plaats', k[4]);
    } else {
      zetVeld(soort, 'naam', k[0]);
      if (k[3]) zetVeld(soort, 'adres', k[3]);
      if (k[4]) zetVeld(soort, 'postcode', k[4]);
    }
    bewaarForm(soort);
  }

  /* ---------- technische gegevens uit Bouwmakers (merk/type, serienummer, bouwjaar, park, kavel) ----------
   * Bij het kiezen van een klant of werkorder vraagt de app de gegevens op die in Bouwmakers bij die klant staan
   * (tabblad Techniek + onderhoudscontract). Alleen lege velden, of velden die de app zelf eerder invulde,
   * worden (opnieuw) ingevuld: wat de monteur zelf typt blijft staan en alles blijft aan te passen. */
  const MERKEN = ['itho daalderop', 'atag', 'awb', 'bosch', 'bulex', 'cointra', 'daalderop', 'elco', 'ferroli', 'intergas', 'junkers', 'nefit', 'remeha', 'truma', 'vaillant', 'wagaparts', 'worcester', 'alde', 'whirlpool'];
  function splitsMerk(s) {
    s = String(s || '').trim();
    if (!s) return ['', ''];
    const l = s.toLowerCase(), m = MERKEN.find((x) => l === x || l.indexOf(x + ' ') === 0);
    const n = m ? m.length : (s.indexOf(' ') > 0 ? s.indexOf(' ') : s.length);
    return [s.slice(0, n).trim(), s.slice(n).trim()];
  }
  // Gegevens van één toestel ('cv', 'kachel' of 'geiser'): eerst de relatie, anders het onderhoudscontract.
  function toestelVoor(info, soort, kavel) {
    const uit = { merk: info[soort + 'Merk'] || '', serie: info[soort + 'Serie'] || '', bouwjaar: info[soort + 'Bouwjaar'] || '' };
    if (uit.merk || uit.serie) return uit;
    let delen = (info.onderdelen || []).filter((d) => d.soort === soort);
    const kv = String(kavel || '').trim().toLowerCase();
    if (delen.length > 1 && kv) delen = delen.filter((d) => String(d.kavel || '').trim().toLowerCase() === kv || (' ' + d.adres + ' ').toLowerCase().indexOf(' ' + kv + ' ') >= 0);
    if (delen.length !== 1) return uit; // niet zeker welk toestel: leeg laten
    return { merk: delen[0].oms, serie: delen[0].serie, bouwjaar: delen[0].bouwjaar };
  }
  // Vult één veld als het leeg is of nog de waarde heeft die de app er eerder zelf in zette.
  function vulAuto(auto, key, nieuw, huidig, zet) {
    nieuw = String(nieuw || '').trim(); huidig = String(huidig || '').trim();
    if (huidig && huidig !== auto[key]) return false;
    if (!nieuw && !auto[key]) return false;
    if (nieuw === huidig) { if (nieuw) auto[key] = nieuw; return false; }
    zet(nieuw);
    if (nieuw) auto[key] = nieuw; else delete auto[key];
    return nieuw ? 1 : -1; // 1 = ingevuld, -1 = leeggemaakt
  }
  function soortToestel(beurt) { return /kachel/i.test(beurt || '') ? 'kachel' : /geiser/i.test(beurt || '') ? 'geiser' : 'cv'; }
  function gasKeus(g, keuzes) { const l = String(g || '').toLowerCase(); return keuzes.find((k) => l && (l.indexOf(k.toLowerCase().slice(0, 5)) >= 0)) || ''; }

  // Formulier onderhoud ketel / gasdichtheid invullen met de opgehaalde gegevens. Geeft de ingevulde velden terug.
  function vulFormTechniek(soort) {
    const f = fm[soort], info = f.info;
    if (!info) return [];
    f.auto = f.auto || {};
    const gevuld = [];
    let anders = false;
    const vul = (k, w, naam) => { const r = vulAuto(f.auto, k, w, f.v[k], (x) => zetVeld(soort, k, x)); if (r) anders = true; if (r > 0) gevuld.push(naam); };
    if (soort === 'ketel') {
      vul('locatie', info.park, 'locatie');
      vul('kavel', info.kavel, 'kavel');
      const t = toestelVoor(info, soortToestel(f.v.soort), f.v.kavel || info.kavel);
      vul('toestel', t.merk, 'merk/type');
      vul('serie', [t.serie, t.bouwjaar].filter(Boolean).join(' / '), t.serie && t.bouwjaar ? 'serienummer/bouwjaar' : t.serie ? 'serienummer' : 'bouwjaar');
      vul('gassoort', gasKeus(info.gassoort, ['aardgas', 'propaangas']), 'gassoort');
    } else {
      vul('locatie', [info.park, info.kavel ? 'kavel ' + info.kavel : ''].filter(Boolean).join(', '), 'locatie');
    }
    if (anders) { bewaarForm(soort); tekenFormDelen(soort); }
    return gevuld;
  }
  // Keuring stacaravan / chalet invullen.
  function vulKrTechniek() {
    const info = kr.info;
    if (!info) return [];
    kr.auto = kr.auto || {};
    const gevuld = [];
    let anders = false;
    const telt = (r, naam) => { if (r) anders = true; if (r > 0) gevuld.push(naam); };
    const kop = (k, w, naam) => telt(vulAuto(kr.auto, 'kop.' + k, w, $('kr_' + k).value, (x) => { $('kr_' + k).value = x; kr.kop[k] = x; }), naam);
    const rij = (nr, w, naam) => telt(vulAuto(kr.auto, 't.' + nr, w, kr.t[nr], (x) => { kr.t[nr] = x; }), naam);
    kop('merk', info.chaletMerk, 'merk chalet');
    kop('chassis', info.chassis, 'chassisnr.');
    kop('park', info.park, 'park');
    kop('plaats', info.kavel, 'plaatsnr.');
    const kv = $('kr_plaats').value || info.kavel;
    [['cv', '6.2', 'a', 'b', 'c', 'cv-ketel'], ['geiser', '6.3', 'a', 'b', 'c', 'geiser'], ['kachel', '6.3', 'f', 'g', 'h', 'kachel']].forEach(([s, n, a, b, c, naam]) => {
      const t = toestelVoor(info, s, kv), [merk, type] = splitsMerk(t.merk);
      const voor = gevuld.length;
      rij(n + a, merk, naam); rij(n + b, type, naam); rij(n + c, t.bouwjaar, naam);
      gevuld.splice(voor + 1);
    });
    const g = gasKeus(info.gassoort, ['Aardgas', 'Propaan']);
    telt(vulAuto(kr.auto, 'w.5.1', g, kr.w['5.1'], (x) => { kr.w['5.1'] = x; }), 'gassoort');
    if (anders) { const y = window.scrollY; bewaarKeuring(); tekenKeuring(); window.scrollTo(0, y); }
    return gevuld;
  }
  let techVraag = 0;
  async function haalTechniek(soort, naam, adres, kavel) {
    naam = String(naam || '').trim();
    const nr = ++techVraag;
    const doel = soort === 'caravan' ? kr : fm[soort];
    if (!doel) return;
    if (!naam) { doel.info = null; return; }
    const r = await api(metSleutel({ actie: 'klantInfo', naam: naam, adres: adres || '', kavel: kavel || '' }), true);
    if (nr !== techVraag || !r || !r.ok) return; // server kent dit nog niet of geen verbinding: niets doen
    const info = r.info || null;
    if (info && info.dubbel) { doel.info = null; toast('Er staan ' + info.dubbel + ' klanten met deze naam in Bouwmakers. Kies het adres of vul merk/type zelf in.'); return; }
    // Geen gegevens voor deze klant: wat de app eerder (voor een andere klant) invulde weer leegmaken.
    doel.info = info || { onderdelen: [] };
    const gevuld = soort === 'caravan' ? vulKrTechniek() : vulFormTechniek(soort);
    if (!info) { doel.info = null; return; }
    if (gevuld.length) toast('✔ Uit Bouwmakers ingevuld: ' + gevuld.filter((x, i, a) => a.indexOf(x) === i).join(', ') + '. Controleer even.');
  }

  // handtekening op een canvas
  const fmTeken = {};
  function maakTeken(soort) {
    const id = VOORVOEG[soort] + 'Teken', c = $(id);
    let bezig = false;
    const pt = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const wis = () => {
      const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      const x = c.getContext('2d');
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1a1d20';
      if (fm[soort]) fm[soort].getekend = false;
    };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); bezig = true; c.setPointerCapture(e.pointerId); const [px, py] = pt(e); const x = c.getContext('2d'); x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke(); fm[soort].getekend = true; });
    c.addEventListener('pointermove', (e) => { if (!bezig) return; e.preventDefault(); const [px, py] = pt(e); const x = c.getContext('2d'); x.lineTo(px, py); x.stroke(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { bezig = false; }));
    $(VOORVOEG[soort] + 'TekenWis').addEventListener('click', wis);
    fmTeken[soort] = wis;
  }

  // Na het inloggen: technicus / keurmeester invullen als dat nog leeg is.
  function vulMonteur() {
    const n = voornaam();
    if (!n) return;
    const k = fm.ketel, g = fm.gasdicht;
    if (k && !k.v.technicus) {
      zetVeld('ketel', 'technicus', n);
      const mt = MEETAPP[n.toLowerCase()];
      if (mt && !k.v.drukmeter) { zetVeld('ketel', 'drukmeter', mt[0]); zetVeld('ketel', 'rookgasmeter', mt[1]); }
    }
    if (g && !g.v.keurmeester) zetVeld('gasdicht', 'keurmeester', n);
  }
  function kiesKrSoort(soort, stil) {
    vulMonteur();
    krSoort = FORM[soort] || soort === 'caravan' ? soort : 'caravan';
    try { localStorage.setItem('bh_krsoort', krSoort); } catch (e) { /* niets */ }
    document.querySelectorAll('#krSoort button').forEach((b) => b.classList.toggle('aan', b.dataset.soort === krSoort));
    $('krDeelCaravan').hidden = krSoort !== 'caravan';
    $('krDeelKetel').hidden = krSoort !== 'ketel';
    $('krDeelGas').hidden = krSoort !== 'gasdicht';
    if (krSoort === 'caravan') { if (kr && !kr.getekend) setTimeout(krTekenWis, 30); }
    else if (!fm[krSoort].getekend) setTimeout(fmTeken[krSoort], 30);
    tekenFmLijst();
    if (!stil) window.scrollTo(0, 0);
  }
  async function laadFmLijst() {
    const r = await api(metSleutel({ actie: 'formulieren' }), true);
    if (r && r.ok && r.formulieren) { fmLijst = r.formulieren; fmGeladen = true; tekenFmLijst(); }
  }
  function tekenFmMail() {
    const aan = !!(data && data.mail);
    ['fk', 'fg'].forEach((p) => { $('knop' + p[0].toUpperCase() + p[1] + 'Mail').disabled = !aan; $(p + 'MailTip').hidden = aan; });
  }
  function tekenFmLijst() {
    tekenFmMail();
    const soort = krSoort === 'caravan' ? 'fotos' : krSoort;
    const lijst = fmLijst.filter((x) => x.soort === soort);
    $('fmDeelLijst').hidden = krSoort === 'caravan' && !lijst.length;
    $('fmDeelLijst').querySelector('h2').textContent = { fotos: "Foto's bij keuringen", ketel: 'Verstuurde rapporten', gasdicht: 'Verstuurde verklaringen' }[soort];
    $('fmLijst').innerHTML = lijst.map((x) => '<div class="boeking"><div class="info"><b>' + (x.nummer ? 'Nr. ' + esc(x.nummer) + ' · ' : '') + esc(x.klant || '-') + (x.locatie ? ' · ' + esc(x.locatie) : '') + '</b><div class="klein">' +
      esc(x.tijd) + (x.titel ? ' · ' + esc(x.titel) : '') + (data && data.kantoor ? ' · ' + esc(x.wie) : '') + (x.fotos ? ' · ' + x.fotos + ' foto' + (x.fotos > 1 ? "'s" : '') : '') + '</div></div>' +
      '<button class="status geboekt pdfknop" data-pdf="formulier" data-id="' + esc(x.id) + '">PDF</button>' +
      (x.soort !== 'fotos' && x.email && data && data.mail ? ' <button class="status ' + (x.gemaild ? 'geboekt' : 'nieuw') + ' pdfknop" data-fmmail="' + esc(x.id) + '" data-email="' + esc(x.email) + '">' + (x.gemaild ? '✔ gemaild' : '✉ mail') + '</button>' : '') + '</div>').join('') ||
      '<div class="leeg">' + (fmGeladen ? 'Nog niets verstuurd.' : 'Lijst wordt geladen…') + '</div>';
  }
  function serverFout(r) {
    const f = (r && r.fout) || 'Versturen lukte niet';
    return /onbekend|unknown|actie/i.test(f) ? 'De server kent dit formulier nog niet. Kantoor moet Formulieren.gs nog in Apps Script zetten. Je invoer blijft bewaard.' : f;
  }
  async function verstuurForm(soort, mailen) {
    bewaarForm(soort);
    const f = fm[soort], d = FORM[soort];
    mailen = mailen === true;
    if (mailen) {
      f.v.email = String(f.v.email || '').replace(/\s+/g, '');
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(f.v.email)) { toast('Vul een goed e-mailadres van de klant in'); $(VOORVOEG[soort] + '_email').focus(); return; }
    }
    let req;
    if (soort === 'ketel') {
      if (!f.v.soort) { toast('Kies de soort beurt'); window.scrollTo(0, 0); return; }
      if (!f.v.klant && !f.v.locatie && !f.wo) { toast('Vul de klant of locatie in'); $('fk_klant').focus(); return; }
      const open = d.controles.filter((o, i) => !f.c[i]).length + d.slot.filter((o, i) => !f.s[i]).length;
      if (open && Date.now() - (verstuurForm.bev || 0) > 8000) { verstuurForm.bev = Date.now(); toast('Nog ' + open + ' controles niet ingevuld. Tik nog een keer op versturen om toch te versturen.'); return; }
      req = {
        controles: d.controles.map((o, i) => ({ oms: o, waarde: f.c[i] || '' })),
        metingen: d.metingen.map(([o, e], i) => ({ oms: o, eenheid: e, waarde: f.m[i] || '' })),
        slot: d.slot.map((o, i) => ({ oms: o, waarde: f.s[i] || '' })),
        opmerking: f.opmerking,
      };
    } else {
      if (!f.v.naam && !f.v.locatie && !f.wo) { toast('Vul de naam of locatie in'); $('fg_naam').focus(); return; }
      if (!f.v.datum) { toast('Vul de datum in'); $('fg_datum').focus(); return; }
      if (!f.getekend) { toast('Zet je paraaf / handtekening'); $('fgTeken').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      req = { tekst: d.tekst };
    }
    const r = await api(metSleutel(Object.assign({
      actie: 'formulier', soort: soort, mailen: mailen, werkorder: f.wo ? f.wo.id : '', velden: f.v, fotos: f.fotos,
      handtekening: f.getekend ? $(VOORVOEG[soort] + 'Teken').toDataURL('image/png') : '',
    }, req)));
    if (!r || !r.ok) { toast(serverFout(r)); return; }
    try { localStorage.removeItem(d.opslag); } catch (e) { /* niets */ }
    if (r.formulieren) { fmLijst = r.formulieren; fmGeladen = true; }
    laadForm(soort); fmTeken[soort]();
    tekenFmLijst();
    window.scrollTo(0, 0);
    toast((r.waarschuwing ? '⚠ ' : '✔ ') + (r.melding || 'Verstuurd'));
  }
  // Foto's bij de stacaravan-keuring: na het versturen van de keuring als losse PDF erbij.
  async function verstuurKrFotos(kop, datum) {
    const r = await api(metSleutel({ actie: 'formulier', soort: 'fotos', werkorder: kr.wo ? kr.wo.id : '', velden: { klant: kop.opdrachtgever || kop.park || '', locatie: [kop.park, kop.plaats].filter(Boolean).join(' '), datum: datum, titel: 'Keuring stacaravan / chalet' }, fotos: kr.fotos }));
    if (r && r.formulieren) { fmLijst = r.formulieren; fmGeladen = true; tekenFmLijst(); }
    return r;
  }

  function koppelFormulieren() {
    laadForm('ketel'); laadForm('gasdicht');
    maakTeken('ketel'); maakTeken('gasdicht');
    let s = 'caravan';
    try { s = localStorage.getItem('bh_krsoort') || 'caravan'; } catch (e) { /* niets */ }
    kiesKrSoort(s, true);
    $('krSoort').addEventListener('click', (e) => { const b = e.target.closest('[data-soort]'); if (b) kiesKrSoort(b.dataset.soort); });
    Object.keys(VOORVOEG).forEach((soort) => {
      const p = VOORVOEG[soort], deel = $(soort === 'ketel' ? 'krDeelKetel' : 'krDeelGas');
      deel.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.fv) {
          fm[soort].v[t.dataset.fv] = t.value;
          if (soort === 'ketel' && t.dataset.fv === 'technicus') {
            const mt = MEETAPP[t.value.trim().toLowerCase()];
            if (mt) { zetVeld(soort, 'drukmeter', mt[0]); zetVeld(soort, 'rookgasmeter', mt[1]); }
          }
          if (t.dataset.fv === (soort === 'ketel' ? 'klant' : 'naam')) { fm[soort].info = null; zoekFmKlant(soort, t.value); }
        } else if (t.dataset.fm !== undefined) {
          fm[soort].m[t.dataset.fm] = t.value;
          t.closest('.krrij').classList.toggle('klaar', !!t.value);
        } else if (t.id === p + 'WoZoek') { zoekFmWo(soort); return; }
        bewaarForm(soort);
      });
      deel.addEventListener('click', (e) => {
        const f = fm[soort];
        const kb = e.target.closest('[data-fkeus]'), cb = e.target.closest('[data-fc]'), ab = e.target.closest('[data-fallesgoed]');
        const wb = e.target.closest('[data-fwo]'), ww = e.target.closest('[data-fwoweg]'), fb = e.target.closest('[data-ffoto]'), kl = e.target.closest('[data-fklant]');
        if (kb) {
          const k = kb.dataset.fkeus; f.v[k] = f.v[k] === kb.dataset.waarde ? '' : kb.dataset.waarde;
          if (k === 'soort' && f.info) vulFormTechniek(soort);
        }
        else if (cb) { const g = cb.dataset.fc, i = cb.dataset.i; f[g][i] = f[g][i] === cb.dataset.waarde ? '' : cb.dataset.waarde; }
        else if (ab) { FORM.ketel.controles.forEach((o, i) => { if (!f.c[i]) f.c[i] = 'Akkoord'; }); FORM.ketel.slot.forEach((o, i) => { if (!f.s[i]) f.s[i] = 'Akkoord'; }); }
        else if (wb) {
          const w = data.werkorders.find((x) => x.id === wb.dataset.fwo);
          if (!w) return;
          f.wo = { id: w.id, nr: w.nr, klant: w.klant, titel: w.titel };
          vulUitWo(soort, w);
          haalTechniek(soort, w.klant, w.adres, ((w.titel || '').match(/kavel\s*:?\s*([\w-]+)/i) || [])[1]);
          $(p + 'WoZoek').value = ''; $(p + 'WoKeuze').innerHTML = '';
        } else if (ww) { f.wo = null; }
        else if (fb) { f.fotos.splice(Number(fb.dataset.ffoto), 1); }
        else if (kl) { const k = fmKlanten[Number(kl.dataset.fklant)]; vulUitKlant(soort, k); $(p + 'KlantKeuze').hidden = true; haalTechniek(soort, k[0], k[3]); return; }
        else return;
        const y = window.scrollY;
        bewaarForm(soort);
        if (kb || cb || ab || fb) tekenFormDelen(soort); else tekenFormWo(soort);
        window.scrollTo(0, y);
      });
      deel.addEventListener('pointerdown', (e) => { if (e.target.closest('.krsuggest')) e.preventDefault(); });
      deel.addEventListener('focusout', (e) => { if (e.target.dataset && (e.target.dataset.fv === 'klant' || e.target.dataset.fv === 'naam')) setTimeout(() => { const k = $(p + 'KlantKeuze'); if (k) k.hidden = true; }, 250); });
      $(p + 'FotoIn').addEventListener('change', async (e) => {
        const f = fm[soort];
        for (const b of Array.from(e.target.files)) {
          if (f.fotos.length >= FORM[soort].max) { toast('Maximaal ' + FORM[soort].max + " foto's"); break; }
          const x = await verklein(b);
          if (x) f.fotos.push(x);
        }
        e.target.value = '';
        if (soort === 'ketel' && f.fotos.length && !f.c[6]) { f.c[6] = 'Akkoord'; bewaarForm(soort); }
        tekenFormDelen(soort);
      });
      $('knop' + (soort === 'ketel' ? 'Fk' : 'Fg') + 'Verstuur').addEventListener('click', () => verstuurForm(soort, false));
      $('knop' + (soort === 'ketel' ? 'Fk' : 'Fg') + 'Mail').addEventListener('click', () => verstuurForm(soort, true));
      $('knop' + (soort === 'ketel' ? 'Fk' : 'Fg') + 'Nieuw').addEventListener('click', () => {
        const k = 'nieuw' + soort;
        if (Date.now() - (fmTeken[k] || 0) < 8000) { fmTeken[k] = 0; try { localStorage.removeItem(FORM[soort].opslag); } catch (e) { /* niets */ } laadForm(soort); fmTeken[soort](); window.scrollTo(0, 0); toast('Leeg formulier'); return; }
        fmTeken[k] = Date.now(); toast('Tik nog een keer om alles te wissen en opnieuw te beginnen');
      });
    });
    let fmMailBev = { id: '', t: 0 };
    $('fmLijst').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fmmail]');
      if (!b) return;
      if (fmMailBev.id !== b.dataset.fmmail || Date.now() - fmMailBev.t > 8000) { fmMailBev = { id: b.dataset.fmmail, t: Date.now() }; toast('Tik nog een keer om de PDF te mailen naar ' + b.dataset.email); return; }
      fmMailBev = { id: '', t: 0 };
      const r = await api(metSleutel({ actie: 'formulierMail', id: b.dataset.fmmail, email: b.dataset.email }));
      if (!r || !r.ok) { toast((r && r.fout) || 'Mailen lukte niet'); return; }
      if (r.formulieren) { fmLijst = r.formulieren; tekenFmLijst(); }
      toast('✔ ' + r.melding);
    });
    $('knopFkSpreek').addEventListener('click', () => startLuisteren({ vak: 'fk_opmerking', tip: 'fkTip', knop: 'knopFkSpreek', scheiding: '. ', bewaar: () => bewaarForm('ketel') }));
    $('fk_opmerking').addEventListener('input', () => bewaarForm('ketel'));
  }
  // Alleen de knoppen/foto's opnieuw tekenen, zodat invulvelden hun focus houden.
  function tekenFormDelen(soort) {
    const f = fm[soort], d = FORM[soort], p = VOORVOEG[soort];
    document.querySelectorAll('#' + p + 'Velden [data-fkeus]').forEach((b) => b.classList.toggle('aan', f.v[b.dataset.fkeus] === b.dataset.waarde));
    if (soort === 'ketel') {
      $('fkControles').innerHTML = d.controles.map((o, i) => akkoordRij(f, 'c', i, o + (i === 6 && f.fotos.length ? ' (' + f.fotos.length + ' foto' + (f.fotos.length > 1 ? "'s" : '') + ')' : ''))).join('');
      $('fkSlot').innerHTML = d.slot.map((o, i) => akkoordRij(f, 's', i, o)).join('');
    }
    tekenFormWo(soort); tekenFormFotos(soort);
  }
  function zoekFmWo(soort) {
    const p = VOORVOEG[soort], q = $(p + 'WoZoek').value.trim().toLowerCase();
    if (q.length < 2) { $(p + 'WoKeuze').innerHTML = ''; return; }
    const lijst = data.werkorders.filter((w) => (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q.replace(/^w-?0*/, '')) >= 0).slice(0, 8);
    $(p + 'WoKeuze').innerHTML = lijst.map((w) => '<button class="keuze" data-fwo="' + esc(w.id) + '"><b>' + esc(w.nr) + '</b> · ' + esc(w.klant || w.titel) + (w.plaats ? ' <span class="code">' + esc(w.plaats) + '</span>' : '') + '</button>').join('') || '<div class="leeg">Niets gevonden.</div>';
  }
  let fmKlanten = [], fmKlantTimer = 0, fmKlantVraag = 0;
  function zoekFmKlant(soort, q) {
    clearTimeout(fmKlantTimer);
    const keuze = $(VOORVOEG[soort] + 'KlantKeuze');
    q = q.trim();
    if (q.length < 2) { keuze.hidden = true; return; }
    fmKlantTimer = setTimeout(async () => {
      const nr = ++fmKlantVraag;
      const r = await api(metSleutel({ actie: 'klanten', q: q }), true);
      if (nr !== fmKlantVraag || !r || !r.ok) return;
      fmKlanten = r.klanten || [];
      keuze.innerHTML = fmKlanten.map((k, i) => '<button type="button" data-fklant="' + i + '"><b>' + esc(k[0]) + '</b><span>' + esc([k[1], k[4]].filter(String).join(' · ')) + '</span></button>').join('');
      keuze.hidden = !fmKlanten.length;
    }, 350);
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
    $('knopUit').addEventListener('click', () => { wis(); data = null; try { localStorage.removeItem(DATA_OPSLAG); } catch (e) { /* niets */ } if (window.BEHEER) window.BEHEER.uit(); toonLogin(); });
    $('knopTerug').addEventListener('click', () => { if (huidig === 'Lijst') { toon('Geboekt'); return; } stopLuisteren(); bewaarConcept(); toon(geschiedenis.filter((x) => x !== 'Wo').pop() || 'Planning'); });
    $('planLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-plan]'); if (b) openPlan(Number(b.dataset.plan)); });
    $('dagStrip').addEventListener('click', (e) => { const b = e.target.closest('[data-dag]'); if (b) { planDag = b.dataset.dag; tekenPlanning(); } });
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
      const b = e.target.closest('button[data-groep]');
      if (b) { stopLuisteren(); openGroep(b.dataset.groep); }
    });
    const tabKlik = (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) { stopLuisteren(); toon(b.dataset.tab); }
    };
    $('subTabs').addEventListener('click', tabKlik);
    $('tabBeheer').addEventListener('click', tabKlik);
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
    koppelFormulieren();
    $('onderweg').addEventListener('click', (e) => {
      const a = e.target.closest('[data-owopnieuw]'), w = e.target.closest('[data-owweg]');
      if (a) stuurItem(onderweg[Number(a.dataset.owopnieuw)]);
      if (w) { onderweg.splice(Number(w.dataset.owweg), 1); tekenOnderweg(); }
    });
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

  // Niet inzoomen met twee vingers of dubbeltikken (iOS negeert user-scalable=no).
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

  window.BH = { api: api, esc: esc, toast: toast, data: () => data, toon: toon, metSleutel: metSleutel };

  async function start() {
    koppel();
    if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!lees()) { toonLogin(); return; }
    let bewaard = null;
    try { bewaard = JSON.parse(localStorage.getItem(DATA_OPSLAG)); } catch (e) { /* niets */ }
    if (bewaard && bewaard.naam) { verwerkData(bewaard); toon('Planning'); }
    const r = await api(metSleutel({ actie: 'data' }), !!bewaard);
    if (!r.ok) {
      if (r.opnieuw) return;
      if (!bewaard) toonLogin(r.fout); else toast('Geen verbinding: je ziet de laatste stand');
      return;
    }
    const op = huidig;
    verwerkData(r);
    if (!bewaard) toon('Planning'); else if (op === 'Planning') tekenPlanning();
    aiCheck();
  }
  start();
})();
