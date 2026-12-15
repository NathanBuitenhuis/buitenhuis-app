/* beamer.js – planning van vandaag op de beamer op kantoor.
 *
 * Koppelen (eenmalig op de beamer-pc): open beamer.html#k=<beamer-sleutel>. De sleutel gaat naar
 * localStorage en verdwijnt meteen uit de adresbalk. Daarna is gewoon beamer.html genoeg.
 * Ontkoppelen: beamer.html#uit. Proberen zonder echte gegevens: beamer.html?demo=1
 *
 * Haalt elke minuut de planning op (alleen lezen). De iMac zet wijzigingen uit Bouwmakers
 * binnen ~5 minuten in de app; dus binnen ~6 minuten staat een wijziging op de beamer.
 */
(function () {
  'use strict';
  const OPHALEN_MS = 60 * 1000;
  const HERLADEN_MS = 6 * 3600 * 1000; // hele pagina af en toe vers (nieuwe versie, geheugen)
  const DAG_VAN = 7, DAG_TOT = 17;      // tijdlijn onderin
  const MORGEN_VANAF = 15 * 60;         // vanaf 15:00 wisselt het scherm met morgen
  const WISSEL_MS = 30 * 1000;
  // Vaste kolommen van links naar rechts (wens Nathan 15-12). ZZP valt onder Inhuur. Andere afdelingen komen er alleen bij als er iemand gepland is.
  const VASTE_KOLOMMEN = ['VT', 'RT', 'IT', 'Werkplaats', 'Inhuur'];
  const KOLOM_VAN = { ZZP: 'Inhuur' };
  const VOLGORDE = VASTE_KOLOMMEN.concat(['Ongepland onderhoud', 'Kantoor']);
  const AFD_NAAM = { VT: 'VT', RT: 'RT', IT: 'IT', Werkplaats: 'Werkplaats', Inhuur: 'Inhuur', ZZP: 'ZZP', Kantoor: 'Kantoor', 'Ongepland onderhoud': 'Onderhoud' };
  const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const twee = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());
  const min = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const demo = /[?&]demo=(1|vol)/.test(location.search);

  /* ---------- sleutel ---------- */
  (function sleutelUitAdres() {
    const h = location.hash || '';
    const m = h.match(/[#&]k=([A-Za-z0-9]{20,})/);
    if (m) localStorage.setItem('bh_beamer', m[1]);
    if (/[#&]uit\b/.test(h)) localStorage.removeItem('bh_beamer');
    if (h) history.replaceState(null, '', location.pathname + location.search);
  })();
  const sleutel = () => localStorage.getItem('bh_beamer') || '';
  window.addEventListener('hashchange', () => location.reload());

  /* ---------- staat ---------- */
  let data = null, laatsteOk = 0, fout = '', dagKeuze = 'vandaag', getekend = '';
  let gekozen = null, gekozenTijd = 0; // zelf gekozen dag (pijltjes); na 10 min niets doen terug naar automatisch
  const TERUG_NA_MS = 10 * 60 * 1000;

  async function haal() {
    try {
      let j;
      if (demo) j = window.BEAMER_DEMO();
      else {
        if (!sleutel()) { toonMelding('Beamer nog niet gekoppeld', 'Open deze pagina één keer via de beamer-link (met sleutel). Vraag de link aan Nathan.'); return; }
        const r = await fetch(window.BUITENHUIS_CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ actie: 'beamerPlanning', beamer: sleutel() }) });
        j = await r.json();
      }
      if (!j.ok) {
        if (j.sleutelFout) { toonMelding('Beamer-sleutel werkt niet meer', 'De sleutel is vernieuwd of klopt niet. Open de nieuwe beamer-link één keer op deze pc.'); return; }
        throw new Error(j.fout || 'onbekende fout');
      }
      data = j; laatsteOk = Date.now(); fout = '';
      $('melding').hidden = true;
    } catch (e) {
      fout = 'Geen verbinding';
      console.warn('[beamer]', e);
      if (!data) toonMelding('Even geen verbinding', 'De planning komt vanzelf terug zodra er weer internet is.');
    }
    teken();
  }

  function toonMelding(titel, tekst) {
    $('meldTitel').textContent = titel; $('meldTekst').textContent = tekst; $('melding').hidden = false;
  }

  /* ---------- tekenen ---------- */
  function welkeDatum() {
    if (!data) return null;
    if (gekozen) return gekozen;
    return dagKeuze === 'morgen' ? data.morgen : data.vandaag;
  }

  function teken() {
    if (!data) return;
    const dag = welkeDatum();
    const sig = dag + '|' + JSON.stringify([data.planning, data.teams]);
    kopTekst(dag);
    vers();
    if (sig !== getekend) { getekend = sig; bouwBord(dag); }
    status();
  }

  function kopTekst(dag) {
    const d = new Date(dag + 'T12:00:00');
    const verschil = Math.round((d - new Date(data.vandaag + 'T12:00:00')) / 86400000);
    $('welkeDag').textContent = verschil === 0 ? 'Planning vandaag' : verschil === 1 ? 'Planning morgen' : verschil === -1 ? 'Planning gisteren' :
      'Planning ' + DAGEN[d.getDay()];
    $('datum').textContent = DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()];
    $('dagNu').hidden = !gekozen || dag === data.vandaag;
    document.querySelector('.dagtitel').classList.toggle('zelf', !!gekozen && dag !== data.vandaag);
    $('dagTerug').disabled = dag <= grens(-1);
    $('dagVerder').disabled = dag >= grens(14);
    $('tijdlijn').style.opacity = dag === data.vandaag ? 1 : 0.25; // busje hoort bij vandaag
  }

  function vers() {
    const el = $('vers');
    if (fout) { el.textContent = fout + ' · stand van ' + hhmm(new Date(laatsteOk)); el.classList.add('oud'); return; }
    const g = data.gecheckt ? new Date(data.gecheckt) : null;
    const nu = new Date(), t = nu.getHours() * 60 + nu.getMinutes();
    const werktijd = nu.getDay() > 0 && nu.getDay() < 6 && t > 420 && t < 1080;
    if (!g || isNaN(g)) { el.textContent = 'Planning uit Bouwmakers'; el.classList.remove('oud'); return; }
    const oud = werktijd && Date.now() - g.getTime() > 20 * 60000;
    el.textContent = (oud ? 'Let op: Bouwmakers laatst gecheckt ' : 'Bouwmakers gecheckt ') + hhmm(g);
    el.classList.toggle('oud', oud);
  }
  const hhmm = (d) => twee(d.getHours()) + ':' + twee(d.getMinutes());

  function bouwBord(dag) {
    const bord = $('bord');
    const teamVan = {}, naamVan = {};
    (data.teams || []).forEach((t) => { teamVan[t.mwId] = t.team; naamVan[t.mwId] = t.wie; });
    const sleutelVan = (r) => r.mwId || ('n:' + r.wie);

    // Per medewerker de klussen van deze dag
    const per = {};
    (data.planning || []).filter((r) => r.datum === dag).forEach((r) => {
      const k = sleutelVan(r);
      (per[k] = per[k] || { wie: r.wie || naamVan[r.mwId] || '?', mwId: r.mwId, klussen: [] }).klussen.push(r);
    });

    // Groeperen per afdeling
    const groepen = {};
    VASTE_KOLOMMEN.forEach((t) => { groepen[t] = []; });
    Object.keys(per).forEach((k) => {
      const m = per[k];
      m.klussen.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      const t = teamVan[m.mwId] || 'Overig';
      const team = KOLOM_VAN[t] || t;
      (groepen[team] = groepen[team] || []).push(m);
    });
    const orde = Object.keys(groepen).sort((a, b) => {
      const x = VOLGORDE.indexOf(a), y = VOLGORDE.indexOf(b);
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.localeCompare(b);
    });

    let html = '';
    let n = 0;
    orde.forEach((team) => {
      const mensen = groepen[team].sort((a, b) => (a.klussen[0].start || '').localeCompare(b.klussen[0].start || '') || a.wie.localeCompare(b.wie));
      html += '<section class="kolom"><div class="afdkop">' + esc(AFD_NAAM[team] || team) + ' <small>' +
        (mensen.length ? mensen.length + (mensen.length === 1 ? ' collega' : ' collega\'s') : '') + '</small></div>' +
        '<div class="kolomlijf">' + (mensen.length ? mensen.map((m) => kaart(m, n++)).join('') : '<div class="niemand">Niemand gepland</div>') + '</div></section>';
    });

    bord.classList.add('weg');
    setTimeout(() => {
      bord.innerHTML = html;
      passen();
      status();
      bord.classList.remove('weg');
    }, bord.childElementCount ? 600 : 0);

  }

  function kaart(m, i) {
    const letter = (m.wie || '?').trim().charAt(0).toUpperCase();
    return '<article class="mw" style="animation-delay:' + (i * 60) + 'ms">' +
      '<div class="mwkop"><div class="av">' + esc(letter) + '</div><div class="naam">' + esc(m.wie) + '</div></div>' +
      m.klussen.map((k) => {
        const waar = (k.nr ? '<span class="nr">' + esc(k.nr) + '</span>' : '') + esc(k.adres || '');
        return '<div class="klus" data-start="' + esc(k.start) + '" data-eind="' + esc(k.eind) + '">' +
          '<div class="tijdklant"><span class="tijd">' + esc(k.start) + (k.eind ? '–' + esc(k.eind) : '') + '</span>' +
          '<span class="nulabel" hidden>NU BEZIG</span></div>' +
          '<div class="klant">' + esc(k.klant || k.oms || 'Klus') + '</div>' +
          (waar ? '<div class="waar">' + waar + '</div>' : '') +
          (k.oms && k.klant ? '<div class="oms">' + esc(k.oms) + '</div>' : '') + '</div>';
      }).join('') + '</article>';
  }

  // Lopende klus oranje, afgelopen klussen wat lichter (alleen vandaag)
  function status() {
    const nu = new Date(), t = nu.getHours() * 60 + nu.getMinutes();
    const isVandaag = data && welkeDatum() === iso(nu);
    document.querySelectorAll('.klus').forEach((el) => {
      const s = min(el.dataset.start), e = min(el.dataset.eind);
      const bezig = isVandaag && s != null && t >= s && (e == null ? t < s + 60 : t < e);
      const klaar = isVandaag && e != null && t >= e;
      el.classList.toggle('nu', bezig); el.classList.toggle('klaar', klaar);
      el.querySelector('.nulabel').hidden = !bezig;
    });
  }

  // Kies de lettergrootte zo dat elke kolom op het scherm past (groot als het kan).
  // Past het nog niet, dan eerst de omschrijving weg, en pas als laatste rustig laten schuiven.
  function passen() {
    const bord = $('bord');
    const kolommen = [...bord.querySelectorAll('.kolom')];
    const lijven = kolommen.map((k) => k.querySelector('.kolomlijf'));
    const over = (l) => Math.max(l.scrollHeight - l.clientHeight, l.scrollWidth - l.clientWidth);
    const past = () => lijven.every((l) => over(l) <= 2);
    const subs = kolommen.map(() => 1);
    const zet = () => kolommen.forEach((k, i) => { k.style.flexGrow = subs[i]; k.style.setProperty('--sub', subs[i]); });
    lijven.forEach((l) => [...l.children].forEach((c) => c.getAnimations().forEach((x) => x.cancel())));
    // Eerst groot proberen; volle afdeling? Dan krijgt die afdeling 2 (of 3) rijtjes naast elkaar.
    for (let ronde = 0; ronde < 6; ronde++) {
      zet();
      for (const compact of [false, true]) {
        bord.classList.toggle('compact', compact);
        for (let k = 1.3; k >= 0.78; k = Math.round((k - 0.04) * 100) / 100) {
          bord.style.setProperty('--k', k);
          if (past()) return;
        }
      }
      let slechtste = -1, max = 0;
      lijven.forEach((l, i) => {
        const hoog = [...l.children].reduce((t, c) => t + c.getBoundingClientRect().height, 0); // alle kaarten onder elkaar
        const r = hoog / Math.max(1, l.clientHeight) / subs[i];
        if (subs[i] < 3 && r > max) { max = r; slechtste = i; }
      });
      if (slechtste < 0) break;
      subs[slechtste]++;
    }
    bord.style.setProperty('--k', 0.66);
    if (past()) return;
    // Te vol voor één scherm: te lange kolommen rustig op en neer laten schuiven
    lijven.forEach((l) => {
      const over = l.scrollHeight - l.clientHeight;
      if (over <= 2) return;
      const duur = Math.max(16000, over * 120);
      [...l.children].forEach((c) => c.animate([
        { transform: 'translateY(0)', offset: 0 }, { transform: 'translateY(0)', offset: 0.2 },
        { transform: 'translateY(' + (-over) + 'px)', offset: 0.5 }, { transform: 'translateY(' + (-over) + 'px)', offset: 0.7 },
        { transform: 'translateY(0)', offset: 1 }], { duration: duur * 2, iterations: Infinity, easing: 'ease-in-out' }));
    });
  }

  /* ---------- klok en tijdlijn ---------- */
  // Om 00:00 (nieuwe datum) meteen naar de nieuwe dag, ook als er een andere dag gekozen was
  let klokDag = '';
  function klok() {
    const nu = new Date();
    const vandaagNu = iso(nu);
    if (klokDag && klokDag !== vandaagNu) { gekozen = null; dagKeuze = 'vandaag'; haal(); }
    klokDag = vandaagNu;
    $('klok').textContent = hhmm(nu);
    const t = nu.getHours() + nu.getMinutes() / 60;
    const p = Math.max(0, Math.min(1, (t - DAG_VAN) / (DAG_TOT - DAG_VAN)));
    $('gedaan').style.width = (p * 100) + '%';
    $('busje').style.left = (p * 100) + '%';
  }
  function urenLabels() {
    let h = '';
    for (let u = DAG_VAN; u <= DAG_TOT; u++) h += '<span style="left:' + ((u - DAG_VAN) / (DAG_TOT - DAG_VAN) * 100) + '%">' + twee(u) + ':00</span>';
    $('urenLabels').innerHTML = h;
  }

  // Vanaf 15:00 wisselt het scherm tussen vandaag en morgen (als morgen al planning heeft)
  function wissel() {
    if (!data) return;
    if (gekozen) { if (Date.now() - gekozenTijd < TERUG_NA_MS) return; gekozen = null; teken(); }
    const nu = new Date(), t = nu.getHours() * 60 + nu.getMinutes();
    const morgenHeeft = (data.planning || []).some((r) => r.datum === data.morgen);
    const weekend = nu.getDay() === 0 || nu.getDay() === 6;
    let doel = 'vandaag';
    if (morgenHeeft && (weekend || t >= MORGEN_VANAF)) doel = (dagKeuze === 'vandaag' || weekend) ? 'morgen' : 'vandaag';
    if (weekend && morgenHeeft) doel = 'morgen';
    if (doel !== dagKeuze) { dagKeuze = doel; teken(); }
  }

  /* ---------- zelf een dag kiezen (knoppen of pijltjestoetsen) ---------- */
  function plusDagen(isoDag, n) { const d = new Date(isoDag + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); }
  function grens(n) { return data ? plusDagen(data.vandaag, n) : ''; }
  function stap(richting) {
    if (!data) return;
    let d = welkeDatum();
    do { d = plusDagen(d, richting); } while ([0, 6].indexOf(new Date(d + 'T12:00:00').getDay()) >= 0 && d > grens(-1) && d < grens(14));
    if (d < grens(-1) || d > grens(14)) return;
    gekozen = d === data.vandaag ? null : d; gekozenTijd = Date.now();
    if (!gekozen) dagKeuze = 'vandaag';
    teken();
  }
  function naarVandaag() { gekozen = null; dagKeuze = 'vandaag'; teken(); }
  $('dagTerug').addEventListener('click', () => stap(-1));
  $('dagVerder').addEventListener('click', () => stap(1));
  $('dagNu').addEventListener('click', naarVandaag);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') stap(-1);
    else if (e.key === 'ArrowRight') stap(1);
    else if (e.key === 'Home' || e.key === 'Escape') naarVandaag();
  });
  // Muis alleen zichtbaar als hij beweegt (op de beamer staat hij anders in beeld)
  let muisTimer = null;
  document.addEventListener('mousemove', () => { document.body.classList.add('muis'); clearTimeout(muisTimer); muisTimer = setTimeout(() => document.body.classList.remove('muis'), 3000); });

  /* ---------- volledig scherm (knop, F-toets of dubbelklik) ---------- */
  function wisselVol() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  $('volScherm').addEventListener('click', wisselVol);
  document.addEventListener('dblclick', wisselVol);
  document.addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') wisselVol(); });
  document.addEventListener('fullscreenchange', () => {
    document.body.classList.toggle('vol', !!document.fullscreenElement);
    requestAnimationFrame(passen);
  });

  /* ---------- start ---------- */
  urenLabels();
  klok();
  setInterval(klok, 5000);
  setInterval(() => { if (data) { status(); vers(); } }, 30000);
  setInterval(wissel, WISSEL_MS);
  window.addEventListener('resize', () => requestAnimationFrame(passen));
  haal();
  setInterval(haal, OPHALEN_MS);
  setTimeout(() => location.reload(), HERLADEN_MS);
  window.__beamer = { haal, data: () => data };
})();
