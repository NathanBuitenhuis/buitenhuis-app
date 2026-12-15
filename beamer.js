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
  const VOLGORDE = ['VT', 'RT', 'IT', 'Werkplaats', 'Inhuur', 'ZZP', 'Ongepland onderhoud', 'Kantoor'];
  const AFD_NAAM = { VT: 'VT', RT: 'RT', IT: 'IT', Werkplaats: 'Werkplaats', Inhuur: 'Inhuur', ZZP: 'ZZP', Kantoor: 'Kantoor', 'Ongepland onderhoud': 'Onderhoud' };
  const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const twee = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());
  const min = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const demo = /[?&]demo=1/.test(location.search);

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
    return dagKeuze === 'morgen' ? data.morgen : data.vandaag;
  }

  function teken() {
    if (!data) return;
    const dag = welkeDatum();
    const sig = dag + '|' + JSON.stringify([data.planning, data.teams, data.afwezig]);
    kopTekst(dag);
    vers();
    if (sig !== getekend) { getekend = sig; bouwBord(dag); }
    status();
  }

  function kopTekst(dag) {
    const d = new Date(dag + 'T12:00:00');
    $('welkeDag').textContent = dag === data.vandaag ? 'Planning vandaag' : 'Planning ' + (d.getDay() === 1 && new Date().getDay() >= 5 ? 'maandag' : 'morgen');
    $('datum').textContent = DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()];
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
    const afwezig = (data.afwezig || []).filter((a) => a.datum === dag);
    const afwezigSet = {};
    afwezig.forEach((a) => { afwezigSet[sleutelVan(a)] = true; });

    // Groeperen per afdeling
    const groepen = {};
    Object.keys(per).forEach((k) => {
      const m = per[k];
      m.klussen.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      const team = teamVan[m.mwId] || 'Overig';
      (groepen[team] = groepen[team] || []).push(m);
    });
    const orde = Object.keys(groepen).sort((a, b) => {
      const x = VOLGORDE.indexOf(a), y = VOLGORDE.indexOf(b);
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.localeCompare(b);
    });

    let html = '';
    orde.forEach((team, ti) => {
      const mensen = groepen[team].sort((a, b) => (a.klussen[0].start || '').localeCompare(b.klussen[0].start || '') || a.wie.localeCompare(b.wie));
      const kop = '<div class="afdkop' + (ti ? ' na' : '') + '">' + esc(AFD_NAAM[team] || team) + ' <small>' + mensen.length + (mensen.length === 1 ? ' collega' : ' collega\'s') + '</small></div>';
      // kop + eerste kaart samen, zodat een kop nooit los onderaan een kolom staat
      html += mensen.map((m, i) => i === 0 ? '<div class="mw-groep">' + kop + kaart(m, i) + '</div>' : kaart(m, i)).join('');
    });
    if (!orde.length) html = '<div class="leeg">Er staat voor deze dag nog niets in de planning.</div>';

    bord.classList.add('weg');
    setTimeout(() => {
      bord.innerHTML = html;
      passen();
      status();
      bord.classList.remove('weg');
    }, bord.childElementCount ? 600 : 0);

    // Onderin: afwezig + niet ingepland
    const namen = (lijst) => lijst.map((x) => '<b>' + esc(x) + '</b>').join(', ');
    const afwNamen = [...new Set(afwezig.map((a) => a.wie || naamVan[a.mwId]).filter(Boolean))].sort();
    $('afwezig').innerHTML = afwNamen.length ? '<span class="lbl">Afwezig</span>' + namen(afwNamen) : '';
    const uitv = data.uitvoerend || [];
    const niet = (data.teams || []).filter((t) => uitv.indexOf(t.team) >= 0 && !per[t.mwId] && !afwezigSet[t.mwId]).map((t) => t.wie).sort();
    $('nietIngepland').innerHTML = niet.length ? '<span class="lbl">Niet ingepland</span>' + namen(niet) : '';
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

  // Kies kolommen en lettergrootte zo dat iedereen op één scherm past (groot als het kan).
  function passen() {
    const bord = $('bord');
    const past = () => bord.scrollWidth <= bord.clientWidth + 2 && bord.scrollHeight <= bord.clientHeight + 2;
    const kaarten = bord.querySelectorAll('.mw').length;
    const kolommen = kaarten <= 3 ? [kaarten || 1] : kaarten <= 6 ? [3, 4] : [4, 5, 6];
    let beste = null;
    for (let k = 1.25; k >= 0.6 && !beste; k = Math.round((k - 0.05) * 100) / 100) {
      for (const kol of kolommen) {
        bord.style.setProperty('--k', k); bord.style.setProperty('--kol', kol);
        if (past()) { beste = { k, kol }; break; }
      }
    }
    if (!beste) { bord.style.setProperty('--k', 0.6); bord.style.setProperty('--kol', 6); }
  }

  /* ---------- klok en tijdlijn ---------- */
  function klok() {
    const nu = new Date();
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
    const nu = new Date(), t = nu.getHours() * 60 + nu.getMinutes();
    const morgenHeeft = (data.planning || []).some((r) => r.datum === data.morgen);
    const weekend = nu.getDay() === 0 || nu.getDay() === 6;
    let doel = 'vandaag';
    if (morgenHeeft && (weekend || t >= MORGEN_VANAF)) doel = (dagKeuze === 'vandaag' || weekend) ? 'morgen' : 'vandaag';
    if (weekend && morgenHeeft) doel = 'morgen';
    if (doel !== dagKeuze) { dagKeuze = doel; teken(); }
  }

  /* ---------- start ---------- */
  urenLabels();
  klok();
  setInterval(klok, 15000);
  setInterval(() => { if (data) { status(); vers(); } }, 30000);
  setInterval(wissel, WISSEL_MS);
  window.addEventListener('resize', () => requestAnimationFrame(passen));
  haal();
  setInterval(haal, OPHALEN_MS);
  setTimeout(() => location.reload(), HERLADEN_MS);
  window.__beamer = { haal, data: () => data };
})();
