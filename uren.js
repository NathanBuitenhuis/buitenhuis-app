/* Uren schrijven (tab "Uren" onderin).
 * Per dag: klus uit de planning aantikken of zelf een klus/werkplaats/reistijd toevoegen,
 * met van-tot of een aantal uren. Server: apps-script/Uren.gs (acties uren, urenOpslaan, urenWeg).
 * Uren van werkbonnen worden alleen getoond: die gaan al via de werkbon naar Bouwmakers. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH;
  const esc = (s) => BH().esc(s);
  const KORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const ANDERS = { Werkplaats: 'Werkplaats', Reistijd: 'Reistijd', Opleiding: 'Opleiding', Overig: 'Overig' };

  let week = null;       // antwoord van de server: { van, vandaag, regels, werkbonnen }
  let van = '';          // maandag van de getoonde week
  let dag = '';          // gekozen dag
  let f = null;          // formulier: { id, soort, wo:{id,nr,klant}, manier:'tijd'|'uren', van, tot, pauze, uren, opm }
  let zeker = '';        // tweede tik nodig (bijv. al een werkbon voor deze klus)
  let gekoppeld = false;

  /* ---------- datums ---------- */
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function datum(s) { return new Date(s + 'T12:00:00'); }
  function plus(s, n) { const d = datum(s); d.setDate(d.getDate() + n); return iso(d); }
  function maandag(s) { const d = datum(s); return plus(s, -((d.getDay() + 6) % 7)); }
  function weekNr(s) {
    const d = datum(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 3);
    const j = new Date(d.getFullYear(), 0, 4, 12); j.setDate(j.getDate() - ((j.getDay() + 6) % 7) + 3);
    return 1 + Math.round((d - j) / (7 * 86400000));
  }
  function vandaag() { return (week && week.vandaag) || (BH().data() && BH().data().vandaag) || iso(new Date()); }
  function uurTekst(u) {
    u = Math.round(Number(u) * 100) / 100;
    if (!u) return '0 uur';
    if (u < 1) return Math.round(u * 60) + ' min';
    return String(u).replace('.', ',') + ' uur';
  }
  function minuten(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); }
  function duur(x) {
    if (x.manier === 'tijd') { if (!x.van || !x.tot) return 0; return Math.round(((minuten(x.tot) - minuten(x.van) - (Number(x.pauze) || 0)) / 60) * 4) / 4; }
    return Number(x.uren) || 0;
  }
  function isIk(wie) {
    const d = BH().data();
    const a = String(wie || '').trim().toLowerCase(), n = String((d && d.naam) || '').trim().toLowerCase();
    return !d.kantoor || (!!a && (a === n || n.indexOf(a + ' ') === 0 || a.split(' ')[0] === n.split(' ')[0]));
  }

  /* ---------- laden (eerst uit het geheugen van de telefoon, dan stil verversen) ---------- */
  const naam = () => String((BH().data() && BH().data().naam) || '').toLowerCase();
  const CACHE = 'bh_uren_week_', RIJ_ = 'bh_uren_rij_';
  function leesJson(k, std) { try { return JSON.parse(localStorage.getItem(k)) || std; } catch (e) { return std; } }
  function schrijfJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* vol */ } }
  function bewaarWeek() { if (week) schrijfJson(CACHE + naam() + '_' + week.van, { van: week.van, vandaag: week.vandaag, regels: week.regels, werkbonnen: week.werkbonnen, akkoord: !!week.akkoord }); }
  function rij() { return leesJson(RIJ_ + naam(), []); }

  // Wat nog in de wachtrij staat, over de week van de server heen leggen (zodat het niet even verdwijnt).
  function metWachtrij(w) {
    rij().forEach((q) => {
      if (q.actie === 'urenWeg') { w.regels = w.regels.filter((r) => r.id !== q.id); return; }
      if (q.regel.datum < w.van || q.regel.datum > plus(w.van, 6)) return;
      const r = Object.assign({}, q.toon, { status: 'wacht' });
      const i = w.regels.findIndex((x) => x.id === r.id);
      if (i >= 0) w.regels[i] = r; else w.regels.push(r);
    });
    return w;
  }
  function zetWeek(w) {
    week = metWachtrij({ van: w.van, vandaag: w.vandaag, regels: (w.regels || []).slice(), werkbonnen: w.werkbonnen || [], akkoord: !!w.akkoord });
    van = w.van;
    if (!dag || dag < van || dag > plus(van, 6)) dag = van <= vandaag() && vandaag() <= plus(van, 6) ? vandaag() : van;
  }

  let laadNr = 0;
  async function laad(nieuwVan) {
    const nr = ++laadNr;
    const r = await BH().api(BH().metSleutel({ actie: 'uren', van: nieuwVan || van }), true);
    if (nr !== laadNr || (nieuwVan || van) !== van) return; // intussen een andere week gekozen
    if (!r || !r.ok) { if (!week || !week.regels) BH().toast((r && r.fout) || 'Uren laden lukte niet'); return; }
    if (rij().length) return; // eerst de wachtrij versturen; daarna komt er vanzelf een verse week
    zetWeek(r); bewaarWeek(); teken();
  }

  function toonWeek(v) {
    van = v;
    const c = leesJson(CACHE + naam() + '_' + v, null);
    if (c) zetWeek(c); else week = null;
    teken();
    laad(v);
  }

  function open() {
    koppel();
    f = null;
    if (!van) { dag = vandaag(); van = maandag(dag); }
    toonWeek(van);
    verstuurRij();
  }

  // Na inloggen alvast de week ophalen, zodat de tab meteen klaar is.
  function voorladen() {
    if (voorladen.gedaan === naam()) return;
    voorladen.gedaan = naam();
    week = null; f = null;
    dag = vandaag(); van = maandag(dag);
    const c = leesJson(CACHE + naam() + '_' + van, null);
    if (c) zetWeek(c);
    laad(van);
    verstuurRij();
  }

  /* ---------- wachtrij: opslaan gaat op de achtergrond, ook bij slecht bereik ---------- */
  let bezig = false;
  async function verstuurRij() {
    if (bezig) return;
    bezig = true;
    try {
      let q = rij();
      while (q.length) {
        const item = q[0];
        const req = item.actie === 'urenWeg' ? { actie: 'urenWeg', van: van, id: item.id } : { actie: 'urenOpslaan', van: van, regel: item.regel };
        const r = await BH().api(BH().metSleutel(req), true);
        if (!r || (!r.ok && /verbinding/i.test(r.fout || ''))) { setTimeout(verstuurRij, 30000); return; } // geen bereik: later opnieuw
        q = rij();
        if (q.length && q[0].nr === item.nr) q.shift();
        schrijfJson(RIJ_ + naam(), q);
        if (!r.ok) BH().toast(r.fout || 'Opslaan lukte niet');
        if (!q.length && r.ok && r.van === van) { zetWeek(r); bewaarWeek(); if (!f) teken(); else tekenDag(); }
        else if (!q.length) laad(van);
      }
    } finally { bezig = false; }
  }
  function inRij(item) {
    const q = rij();
    item.nr = Date.now() + Math.random();
    // Een regel die nog niet verstuurd is: oude opdracht vervangen in plaats van er een bij zetten.
    const oud = q.findIndex((x) => x.actie === 'urenOpslaan' && x.regel.id === (item.regel ? item.regel.id : item.id));
    if (oud >= 0 && item.actie === 'urenWeg' && q[oud].regel.nieuw) q.splice(oud, 1);
    else if (oud >= 0 && item.actie === 'urenOpslaan') { item.regel.nieuw = q[oud].regel.nieuw; q[oud] = item; }
    else q.push(item);
    schrijfJson(RIJ_ + naam(), q);
    setTimeout(verstuurRij, 0);
  }
  window.addEventListener('online', () => setTimeout(verstuurRij, 1000));

  /* ---------- tekenen ---------- */
  function totaalVan(d) {
    if (!week) return 0;
    return week.regels.filter((r) => r.datum === d).reduce((n, r) => n + r.uren, 0) + week.werkbonnen.filter((b) => b.datum === d).reduce((n, b) => n + b.uren, 0);
  }
  function planVan(d) { return ((BH().data() && BH().data().planning) || []).filter((p) => p.datum === d && isIk(p.wie)); }

  function teken() {
    if (!van) return;
    const vd = vandaag();
    let wt = 0;
    const knoppen = [];
    for (let i = 0; i < 7; i++) {
      const d = plus(van, i), t = totaalVan(d), x = datum(d);
      wt += t;
      if (i >= 5 && !t && d !== dag) continue; // weekend alleen als er iets staat
      knoppen.push('<button role="tab" data-udag="' + d + '" class="' + (d === dag ? 'actief' : '') + (d > vd ? ' toekomst' : '') + '">' +
        '<span class="wd">' + (d === vd ? 'vandaag' : KORT[x.getDay()]) + '</span><span class="nr">' + x.getDate() + '</span>' +
        '<span class="ut">' + (t ? String(Math.round(t * 100) / 100).replace('.', ',') : '–') + '</span></button>');
    }
    $('urWeek').innerHTML = '<button class="stap" data-uweek="-7" aria-label="Vorige week">‹</button>' +
      '<div><b>Week ' + weekNr(van) + '</b><div class="klein">' + (week ? 'totaal ' + uurTekst(wt) : 'laden…') + '</div></div>' +
      '<button class="stap" data-uweek="7" aria-label="Volgende week"' + (plus(van, 7) > vd ? ' disabled' : '') + '>›</button>';
    $('urDagen').innerHTML = knoppen.join('');
    tekenDag();
    tekenForm();
  }

  function tekenDag() {
    const x = datum(dag), vd = vandaag();
    const naam = dag === vd ? 'Vandaag, ' + DAGEN[x.getDay()] : DAGEN[x.getDay()].replace(/^./, (c) => c.toUpperCase());
    const t = totaalVan(dag);
    let html = '<h2>' + esc(naam + ' ' + x.getDate() + ' ' + MAANDEN[x.getMonth()]) + (t ? ' <span class="telling">· ' + esc(uurTekst(t)) + '</span>' : '') + '</h2>';
    if (!week) { $('urDag').innerHTML = html + '<div class="leeg">Laden…</div>'; return; }
    const rijen = [];
    week.werkbonnen.filter((b) => b.datum === dag).forEach((b) => rijen.push({ k: b.begin || '99', h:
      '<div class="boeking urrij"><div class="info"><b>' + esc(uurTekst(b.uren)) + (b.begin ? ' <span class="zacht">vanaf ' + esc(b.begin) + '</span>' : '') + '</b>' +
      '<div class="klein">' + esc([b.nr, b.klant].filter(Boolean).join(' · ')) + '</div></div><span class="status geboekt">via werkbon</span></div>' }));
    week.regels.filter((r) => r.datum === dag).forEach((r) => {
      const st = r.status === 'in Bouwmakers' ? '<span class="status geboekt">in Bouwmakers</span>'
        : r.status === 'fout' ? '<span class="status fout" title="' + esc(r.melding) + '">fout, kantoor kijkt</span>'
          : r.status === 'bezig' ? '<span class="status nieuw">wordt verstuurd</span>'
            : r.status === 'wacht' ? '<span class="status nieuw">bewaard</span>'
              : week.akkoord ? '<span class="status geboekt">goedgekeurd</span>' : '<span class="status nieuw">wacht op akkoord</span>';
      const kan = (r.status === 'nieuw' || r.status === 'wacht') && !week.akkoord;
      rijen.push({ k: r.van || '99', h:
        '<div class="boeking urrij' + (kan ? ' kan' : '') + '"' + (kan ? ' data-uedit="' + esc(r.id) + '"' : '') + '><div class="info"><b>' + esc(uurTekst(r.uren)) +
        (r.van ? ' <span class="zacht">' + esc(r.van + '–' + r.tot) + (r.pauze ? ', ' + r.pauze + ' min pauze' : '') + '</span>' : '') + '</b>' +
        '<div class="klein">' + esc(r.soort === 'Klus' ? [r.nr, r.klant].filter(Boolean).join(' · ') : ANDERS[r.soort] || r.soort) + (r.opm ? ' · ' + esc(r.opm) : '') + '</div></div>' +
        st + (kan ? '<button class="weg" data-uweg="' + esc(r.id) + '" aria-label="Weghalen">×</button>' : '') + '</div>' });
    });
    rijen.sort((a, b) => a.k.localeCompare(b.k));
    html += rijen.map((r) => r.h).join('');

    // Klussen uit de planning waar nog geen uren of werkbon voor staan: één tik = invullen.
    const heeft = {};
    week.regels.concat(week.werkbonnen).filter((r) => r.datum === dag).forEach((r) => { if (r.wo) heeft[r.wo] = true; if (r.nr) heeft[r.nr] = true; });
    if (week.akkoord) html = '<p class="tip">Kantoor heeft deze week goedgekeurd. Iets aanpassen? Vraag het aan kantoor.</p>' + html;
    const tips = dag <= vd && !week.akkoord ? planVan(dag).filter((p) => p.wo && !heeft[p.wo] && !heeft[p.nr]) : [];
    if (tips.length) {
      html += '<h3 class="urkop">Uit je planning</h3>' + tips.map((p) => '<button class="kaart plan urtip" data-uplan="' + esc(JSON.stringify({ wo: p.wo, nr: p.nr, klant: p.klant, van: p.start, tot: p.eind })) + '">' +
        '<div class="wonr">' + esc((p.start || '') + (p.eind ? '–' + p.eind : '')) + (p.nr ? ' · ' + esc(p.nr) : '') + '</div><div class="t">' + esc(p.klant || 'Geen klant') + '</div>' +
        '<div class="klein">Tik om deze uren in te vullen</div></button>').join('');
    }
    if (!rijen.length && !tips.length) html += '<div class="leeg">' + (dag > vd ? 'Deze dag is nog niet geweest.' : 'Nog geen uren op deze dag.') + '</div>';
    $('urDag').innerHTML = html;
    $('urNieuw').hidden = !!f || dag > vd || !!week.akkoord;
  }

  function tekenForm() {
    $('urForm').hidden = !f;
    $('urNieuw').hidden = !!f || dag > vandaag() || !!(week && week.akkoord);
    if (!f) return;
    $('urFormKop').textContent = f.id ? 'Uren aanpassen' : 'Uren toevoegen';
    // waar
    const plan = planVan(dag).filter((p) => p.wo);
    const gezien = {};
    const klussen = [];
    plan.forEach((p) => { if (!gezien[p.wo]) { gezien[p.wo] = true; klussen.push({ id: p.wo, nr: p.nr, klant: p.klant }); } });
    if (f.wo && !gezien[f.wo.id]) klussen.unshift(f.wo);
    $('urWaar').innerHTML = klussen.map((w) => '<button data-uwo="' + esc(JSON.stringify(w)) + '" class="' + (f.soort === 'Klus' && f.wo && f.wo.id === w.id ? 'gekozen' : '') + '">' + esc((w.nr ? w.nr + ' · ' : '') + (w.klant || '')) + '</button>').join('') +
      '<button data-uzoek="1" class="' + (f.zoeken ? 'gekozen' : '') + '">🔍 Andere klus</button>' +
      Object.keys(ANDERS).map((k) => '<button data-usoort="' + k + '" class="' + (f.soort === k ? 'gekozen' : '') + '">' + esc(ANDERS[k]) + '</button>').join('');
    $('urZoekBlok').hidden = !f.zoeken;
    // hoe
    document.querySelectorAll('#urManier [data-umanier]').forEach((b) => b.classList.toggle('gekozen', b.dataset.umanier === f.manier));
    $('urTijdBlok').hidden = f.manier !== 'tijd';
    $('urAantalBlok').hidden = f.manier !== 'uren';
    if ($('urVan').value !== f.van) $('urVan').value = f.van || '';
    if ($('urTot').value !== f.tot) $('urTot').value = f.tot || '';
    document.querySelectorAll('#urPauze [data-upauze]').forEach((b) => b.classList.toggle('gekozen', Number(b.dataset.upauze) === Number(f.pauze || 0)));
    $('urAantal').textContent = uurTekst(f.uren);
    document.querySelectorAll('#urAantalChips [data-u]').forEach((b) => b.classList.toggle('gekozen', Number(b.dataset.u) === Number(f.uren)));
    const u = duur(f);
    $('urTotaal').textContent = u > 0 ? 'Samen: ' + uurTekst(u) : (f.manier === 'tijd' ? 'Vul begin- en eindtijd in' : '');
    if ($('urOpm').value !== (f.opm || '')) $('urOpm').value = f.opm || '';
  }

  function zoekWo() {
    const q = $('urZoek').value.trim().toLowerCase().replace(/^w-?0*/, '');
    const lijst = ((BH().data() && BH().data().werkorders) || []).filter((w) => !q || (w.nr + ' ' + w.titel + ' ' + w.klant + ' ' + w.adres + ' ' + w.plaats).toLowerCase().indexOf(q) >= 0);
    lijst.sort((a, b) => (b.mijn ? 1 : 0) - (a.mijn ? 1 : 0));
    $('urZoekLijst').innerHTML = lijst.slice(0, 8).map((w) => '<button class="keuze" data-uwo="' + esc(JSON.stringify({ id: w.id, nr: w.nr, klant: w.klant })) + '">' + esc(w.nr + ' · ' + (w.klant || w.titel)) + '</button>').join('') ||
      '<div class="leeg">Niets gevonden.</div>';
  }

  /* ---------- formulier ---------- */
  function nieuw(vul) {
    zeker = '';
    f = Object.assign({ id: '', soort: 'Klus', wo: null, manier: 'tijd', van: '', tot: '', pauze: 0, uren: 1, opm: '', zoeken: false }, vul || {});
    if (!f.wo && f.soort === 'Klus') {
      const p = planVan(dag).filter((x) => x.wo);
      if (p.length === 1) f.wo = { id: p[0].wo, nr: p[0].nr, klant: p[0].klant };
    }
    tekenDag(); tekenForm();
    $('urForm').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  async function opslaan() {
    if (!f) return;
    if (!week) { BH().toast('Even geduld, je uren worden nog geladen'); return; }
    if (f.soort === 'Klus' && !f.wo) { BH().toast('Kies eerst de klus'); return; }
    const u = duur(f);
    if (f.manier === 'tijd' && (!f.van || !f.tot)) { BH().toast('Vul begin- en eindtijd in'); return; }
    if (!(u > 0)) { BH().toast(f.manier === 'tijd' ? 'De eindtijd moet na de begintijd liggen' : 'Vul in hoe lang je gewerkt hebt'); return; }
    // Al een werkbon voor deze klus op deze dag? Die uren gaan al naar Bouwmakers.
    if (f.soort === 'Klus' && !f.id) {
      const wb = week.werkbonnen.find((b) => b.datum === dag && ((b.wo && b.wo === f.wo.id) || (b.nr && b.nr === f.wo.nr)));
      const sleutel = dag + f.wo.id;
      if (wb && zeker !== sleutel) {
        zeker = sleutel;
        BH().toast('Op je werkbon staat al ' + uurTekst(wb.uren) + ' voor deze klus. Alleen extra uren? Tik nog een keer op Opslaan.');
        return;
      }
    }
    const nieuw = !f.id;
    const id = f.id || 'U-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0');
    const regel = { id: id, nieuw: nieuw, datum: dag, soort: f.soort, wo: f.soort === 'Klus' ? f.wo.id : '', opm: f.opm,
      van: f.manier === 'tijd' ? f.van : '', tot: f.manier === 'tijd' ? f.tot : '', pauze: f.manier === 'tijd' ? f.pauze : 0, uren: u };
    const toon = { id: id, datum: dag, soort: f.soort, wo: regel.wo, nr: f.wo ? f.wo.nr : '', klant: f.wo ? f.wo.klant : '', opm: f.opm,
      van: regel.van, tot: regel.tot, pauze: regel.pauze, uren: u, status: 'wacht' };
    const i = week.regels.findIndex((x) => x.id === id);
    if (i >= 0) week.regels[i] = toon; else week.regels.push(toon);
    f = null; zeker = '';
    bewaarWeek(); teken();
    BH().toast(uurTekst(u) + ' opgeslagen');
    inRij({ actie: 'urenOpslaan', regel: regel, toon: toon });
  }

  function weg(id) {
    if (zeker !== 'weg' + id) { zeker = 'weg' + id; BH().toast('Tik nog een keer op × om deze uren weg te halen'); return; }
    zeker = '';
    week.regels = week.regels.filter((x) => x.id !== id);
    if (f && f.id === id) f = null;
    bewaarWeek(); teken();
    BH().toast('Weggehaald');
    inRij({ actie: 'urenWeg', id: id });
  }

  function stapUren(d) { f.uren = Math.max(0.25, Math.min(16, Math.round((Number(f.uren) + d) * 4) / 4)); tekenForm(); }

  function koppel() {
    if (gekoppeld) return;
    gekoppeld = true;
    $('urWeek').addEventListener('click', (e) => {
      const b = e.target.closest('[data-uweek]');
      if (!b || b.disabled) return;
      f = null;
      const nv = plus(van, Number(b.dataset.uweek));
      dag = nv;
      toonWeek(nv);
    });
    $('urDagen').addEventListener('click', (e) => { const b = e.target.closest('[data-udag]'); if (b) { dag = b.dataset.udag; if (f && f.id) f = null; teken(); } });
    $('urDag').addEventListener('click', (e) => {
      const w = e.target.closest('[data-uweg]');
      if (w) { e.stopPropagation(); weg(w.dataset.uweg); return; }
      const t = e.target.closest('[data-uplan]');
      if (t) {
        const p = JSON.parse(t.dataset.uplan);
        nieuw({ soort: 'Klus', wo: { id: p.wo, nr: p.nr, klant: p.klant }, manier: p.van && p.tot ? 'tijd' : 'uren', van: p.van || '', tot: p.tot || '' });
        return;
      }
      const r = e.target.closest('[data-uedit]');
      if (r && week) {
        const x = week.regels.find((y) => y.id === r.dataset.uedit);
        if (x) nieuw({ id: x.id, soort: x.soort, wo: x.wo ? { id: x.wo, nr: x.nr, klant: x.klant } : null, manier: x.van ? 'tijd' : 'uren', van: x.van, tot: x.tot, pauze: x.pauze, uren: x.uren, opm: x.opm });
      }
    });
    $('urNieuw').addEventListener('click', () => nieuw());
    $('urWaar').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.uwo) { f.soort = 'Klus'; f.wo = JSON.parse(b.dataset.uwo); f.zoeken = false; }
      else if (b.dataset.uzoek) { f.zoeken = !f.zoeken; if (f.zoeken) { $('urZoek').value = ''; zoekWo(); setTimeout(() => $('urZoek').focus(), 50); } }
      else if (b.dataset.usoort) { f.soort = b.dataset.usoort; f.wo = null; f.zoeken = false; }
      tekenForm();
    });
    $('urZoek').addEventListener('input', zoekWo);
    $('urZoekLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-uwo]'); if (b) { f.soort = 'Klus'; f.wo = JSON.parse(b.dataset.uwo); f.zoeken = false; tekenForm(); } });
    $('urManier').addEventListener('click', (e) => { const b = e.target.closest('[data-umanier]'); if (b) { if (b.dataset.umanier === 'uren' && f.manier === 'tijd' && duur(f) > 0) f.uren = duur(f); f.manier = b.dataset.umanier; tekenForm(); } });
    $('urVan').addEventListener('change', () => { f.van = $('urVan').value; tekenForm(); });
    $('urTot').addEventListener('change', () => { f.tot = $('urTot').value; tekenForm(); });
    $('urPauze').addEventListener('click', (e) => { const b = e.target.closest('[data-upauze]'); if (b) { f.pauze = Number(b.dataset.upauze); tekenForm(); } });
    $('urMin').addEventListener('click', () => stapUren(-0.25));
    $('urPlus').addEventListener('click', () => stapUren(0.25));
    $('urAantalChips').addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) { f.uren = Number(b.dataset.u); tekenForm(); } });
    $('urOpm').addEventListener('input', () => { f.opm = $('urOpm').value; });
    $('urOpslaan').addEventListener('click', opslaan);
    $('urAnnuleer').addEventListener('click', () => { f = null; zeker = ''; teken(); });
  }

  window.UREN = { open: open, voorladen: voorladen };
})();
