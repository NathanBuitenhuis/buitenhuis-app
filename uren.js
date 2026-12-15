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
  const ANDERS = { Werkplaats: 'Werkplaats', Reistijd: 'Reistijd', Overig: 'Overig' };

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

  /* ---------- laden ---------- */
  async function laad(nieuwVan, req) {
    const r = await BH().api(BH().metSleutel(Object.assign({ actie: 'uren', van: nieuwVan || van }, req || {})));
    if (!r || !r.ok) { BH().toast((r && r.fout) || 'Uren laden lukte niet'); return false; }
    week = r; van = r.van;
    if (!dag || dag < van || dag > plus(van, 6)) dag = van <= vandaag() && vandaag() <= plus(van, 6) ? vandaag() : van;
    if (r.melding) BH().toast(r.melding);
    teken();
    return true;
  }

  function open() {
    koppel();
    f = null;
    if (!week) { dag = vandaag(); van = maandag(dag); }
    teken();
    laad(van);
  }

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
          : r.status === 'bezig' ? '<span class="status nieuw">wordt verstuurd</span>' : '<span class="status nieuw">verstuurd</span>';
      const kan = r.status === 'nieuw';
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
    const tips = dag <= vd ? planVan(dag).filter((p) => p.wo && !heeft[p.wo] && !heeft[p.nr]) : [];
    if (tips.length) {
      html += '<h3 class="urkop">Uit je planning</h3>' + tips.map((p) => '<button class="kaart plan urtip" data-uplan="' + esc(JSON.stringify({ wo: p.wo, nr: p.nr, klant: p.klant, van: p.start, tot: p.eind })) + '">' +
        '<div class="wonr">' + esc((p.start || '') + (p.eind ? '–' + p.eind : '')) + (p.nr ? ' · ' + esc(p.nr) : '') + '</div><div class="t">' + esc(p.klant || 'Geen klant') + '</div>' +
        '<div class="klein">Tik om deze uren in te vullen</div></button>').join('');
    }
    if (!rijen.length && !tips.length) html += '<div class="leeg">' + (dag > vd ? 'Deze dag is nog niet geweest.' : 'Nog geen uren op deze dag.') + '</div>';
    $('urDag').innerHTML = html;
    $('urNieuw').hidden = !!f || dag > vd;
  }

  function tekenForm() {
    $('urForm').hidden = !f;
    $('urNieuw').hidden = !!f || dag > vandaag();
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
    const regel = { id: f.id, datum: dag, soort: f.soort, wo: f.soort === 'Klus' ? f.wo.id : '', opm: f.opm,
      van: f.manier === 'tijd' ? f.van : '', tot: f.manier === 'tijd' ? f.tot : '', pauze: f.manier === 'tijd' ? f.pauze : 0, uren: u };
    const r = await BH().api(BH().metSleutel({ actie: 'urenOpslaan', van: van, regel: regel }));
    if (!r || !r.ok) { BH().toast((r && r.fout) || 'Opslaan lukte niet'); return; }
    f = null; zeker = '';
    week = r; van = r.van;
    BH().toast(r.melding || 'Opgeslagen');
    teken();
  }

  async function weg(id) {
    if (zeker !== 'weg' + id) { zeker = 'weg' + id; BH().toast('Tik nog een keer op × om deze uren weg te halen'); return; }
    zeker = '';
    const r = await BH().api(BH().metSleutel({ actie: 'urenWeg', van: van, id: id }));
    if (!r || !r.ok) { BH().toast((r && r.fout) || 'Weghalen lukte niet'); return; }
    if (f && f.id === id) f = null;
    week = r; BH().toast(r.melding || 'Weggehaald');
    teken();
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
      dag = nv; van = nv; week = null;
      teken(); laad(nv);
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

  window.UREN = { open: open };
})();
