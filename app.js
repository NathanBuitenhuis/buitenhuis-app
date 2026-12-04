/* Buitenhuis app – materiaal inspreken op werkorders + voorraad per bus */
(function () {
  'use strict';

  const CFG = window.BUITENHUIS_CONFIG || {};
  const DEMO = !CFG.endpoint;
  const OPSLAG = 'bh_sleutel';
  const $ = (id) => document.getElementById(id);
  let data = null;
  let wo = null;          // gekozen werkorder
  let regels = [];        // te boeken regels
  let vensterDoel = null; // index van regel die gewisseld wordt (of -1 = nieuw)
  let gekozen = { vr: null, tl: null };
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
  const SCHERMEN = ['Login', 'Lijst', 'Wo', 'Bus', 'Geboekt', 'Voorraad'];
  function toon(naam, terug) {
    SCHERMEN.forEach((s) => { $('scherm' + s).hidden = s !== naam; });
    $('tabs').hidden = naam === 'Login';
    $('knopUit').hidden = naam === 'Login' || naam === 'Wo';
    $('knopTerug').hidden = naam !== 'Wo';
    $('kopWat').textContent = { Lijst: 'Werkorders', Wo: 'Materiaal boeken', Bus: 'Mijn bus', Geboekt: 'Geboekt', Voorraad: 'Voorraad', Login: 'Materiaal' }[naam];
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('actief', b.dataset.tab === naam));
    if (!terug) geschiedenis.push(naam);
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
    toon('Lijst');
  }

  function verwerkData(r) {
    data = r;
    $('hallo').textContent = 'Hoi ' + r.naam.split(' ')[0];
    $('busNaam').textContent = r.bus || 'geen bus';
    $('busNaam').hidden = !r.bus;
    $('tabVoorraad').hidden = !r.kantoor;
    tekenLijst(); tekenBus(); tekenGeboekt(); if (r.kantoor) tekenVoorraad();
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

  function openWo(id) {
    wo = data.werkorders.find((w) => w.id === id);
    if (!wo) return;
    $('woNr').textContent = wo.nr;
    $('woTitel').textContent = wo.titel;
    $('woAdres').textContent = [wo.klant, wo.adres, wo.plaats].filter(Boolean).join(' · ');
    $('tekst').value = '';
    regels = [];
    $('stapSpreek').hidden = false; $('stapControle').hidden = true; $('woMelding').hidden = true;
    toon('Wo');
  }

  /* ---------- spraak ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let herkenner = null;
  let luistert = false;
  let basis = '';

  function startLuisteren() {
    if (!SR) {
      $('micTip').textContent = 'Inspreken via deze knop werkt niet op deze telefoon. Tik in het vak hieronder en gebruik de microfoon op je toetsenbord.';
      $('tekst').focus();
      return;
    }
    herkenner = new SR();
    herkenner.lang = 'nl-NL';
    herkenner.interimResults = true;
    herkenner.continuous = true;
    basis = $('tekst').value ? $('tekst').value.trim() + ', ' : '';
    herkenner.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      $('tekst').value = basis + t.trim();
    };
    herkenner.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') $('micTip').textContent = 'Geef de app toestemming voor de microfoon, of gebruik de microfoon op je toetsenbord.';
    };
    herkenner.onend = () => { zetMic(false); if ($('tekst').value.trim()) verwerkTekst(); };
    try { herkenner.start(); zetMic(true); } catch (e) { zetMic(false); }
  }
  function stopLuisteren() { if (herkenner) try { herkenner.stop(); } catch (e) { /* niets */ } }
  function zetMic(aan) {
    luistert = aan;
    $('knopMic').classList.toggle('luistert', aan);
    $('micTekst').textContent = aan ? 'Ik luister… druk om te stoppen' : 'Druk en zeg wat je gebruikt hebt';
  }

  /* ---------- tekst -> regels ---------- */
  async function verwerkTekst() {
    const tekst = $('tekst').value.trim();
    if (!tekst) { toast('Spreek eerst iets in'); return; }
    const r = await api(metSleutel({ actie: 'interpreteer', tekst: tekst }));
    if (!r.ok) { toast(r.fout); return; }
    regels = r.regels;
    tekenRegels();
    $('stapSpreek').hidden = true; $('stapControle').hidden = false;
  }

  function tekenRegels() {
    $('regels').innerHTML = regels.map((r, i) => {
      const cls = !r.id ? 'onbekend' : r.zeker === 'laag' ? 'twijfel' : '';
      const naam = r.id ? esc(r.oms) + ' <span class="code">' + esc(r.code) + '</span>' : 'Niet gevonden: kies een artikel';
      return '<div class="regel ' + cls + '"><div class="boven"><div class="oms">' + naam +
        (r.gezegd ? '<div class="gezegd">Gezegd: "' + esc(r.gezegd) + '"</div>' : '') + '</div>' +
        '<button class="weg" data-weg="' + i + '" aria-label="Verwijderen">×</button></div>' +
        '<div class="onder"><button class="stap" data-min="' + i + '">−</button><input class="aantal" inputmode="decimal" data-aantal="' + i + '" value="' + getal(r.aantal) + '">' +
        '<button class="stap" data-plus="' + i + '">+</button><span class="eenheid">' + esc(r.eenheid || '') + '</span>' +
        '<button class="wissel" data-wissel="' + i + '">' + (r.id ? 'Ander artikel' : 'Kiezen') + '</button></div></div>';
    }).join('') || '<div class="leeg">Geen materiaal herkend. Voeg een artikel toe of spreek opnieuw in.</div>';
    $('knopBoek').disabled = !regels.some((r) => r.id);
  }

  async function boek() {
    const goed = regels.filter((r) => r.id && Number(r.aantal) > 0);
    if (regels.some((r) => !r.id)) { toast('Kies eerst een artikel bij de rode regel, of verwijder hem'); return; }
    const r = await api(metSleutel({ actie: 'boek', werkorder: wo.id, regels: goed, tekst: $('tekst').value.trim() }));
    if (!r.ok) { toast(r.fout); return; }
    verwerkData(r);
    $('stapControle').hidden = true; $('stapSpreek').hidden = false;
    $('tekst').value = ''; regels = [];
    $('woMelding').hidden = false; $('woMelding').textContent = '✔ ' + r.melding + '. Nog meer? Spreek opnieuw in.';
  }

  /* ---------- artikel kiezen ---------- */
  function openVenster(i) {
    vensterDoel = i;
    $('vensterZoek').value = i >= 0 && regels[i].gezegd ? regels[i].gezegd : '';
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
    if (vensterDoel >= 0) Object.assign(regels[vensterDoel], { id: a.id, code: a.code, oms: a.oms, eenheid: a.eenheid, zeker: 'hoog' });
    else regels.push({ id: a.id, code: a.code, oms: a.oms, eenheid: a.eenheid, aantal: 1, zeker: 'hoog', gezegd: '' });
    $('venster').hidden = true;
    tekenRegels();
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
    $('knopTerug').addEventListener('click', () => { stopLuisteren(); toon('Lijst'); });
    $('zoekWo').addEventListener('input', tekenLijst);
    document.querySelector('.tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) toon(b.dataset.tab);
    });
    ['lijstMijn', 'lijstAndere'].forEach((id) => $(id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-wo]');
      if (b) openWo(b.dataset.wo);
    }));
    $('knopMic').addEventListener('click', () => { if (luistert) stopLuisteren(); else startLuisteren(); });
    $('knopVerwerk').addEventListener('click', () => { stopLuisteren(); verwerkTekst(); });
    $('knopOpnieuw').addEventListener('click', () => { $('stapControle').hidden = true; $('stapSpreek').hidden = false; });
    $('knopBoek').addEventListener('click', boek);
    $('knopExtra').addEventListener('click', () => openVenster(-1));
    $('regels').addEventListener('click', (e) => {
      const t = e.target;
      if (t.dataset.weg !== undefined) { regels.splice(Number(t.dataset.weg), 1); tekenRegels(); }
      else if (t.dataset.min !== undefined) { const r = regels[t.dataset.min]; r.aantal = Math.max(0, Number(r.aantal) - 1); tekenRegels(); }
      else if (t.dataset.plus !== undefined) { const r = regels[t.dataset.plus]; r.aantal = Number(r.aantal) + 1; tekenRegels(); }
      else if (t.dataset.wissel !== undefined) openVenster(Number(t.dataset.wissel));
    });
    $('regels').addEventListener('change', (e) => {
      const i = e.target.dataset.aantal;
      if (i !== undefined) { const n = Number(String(e.target.value).replace(',', '.')); regels[i].aantal = isNaN(n) ? 1 : n; tekenRegels(); }
    });
    $('vensterDicht').addEventListener('click', () => { $('venster').hidden = true; });
    $('vensterZoek').addEventListener('input', zoekVenster);
    $('vensterLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-kies]'); if (b) kies(JSON.parse(b.dataset.kies)); });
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
    toon('Lijst');
  }
  start();
})();
