/* Beheer-tab: alleen voor beheerders. De echte controle zit op de server (apps-script/Beheer.gs). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH;
  let sleutel = null;      // beheer-sleutel, alleen in geheugen
  let deel = 'mw';         // 'mw' of 'plan'
  let tabel = { mw: null, plan: null };
  let bewerk = null;       // { soort, rij|null, was[] }
  let toonPin = {};

  function esc(s) { return BH().esc(s); }
  async function call(req) {
    const r = await BH().api(Object.assign({ beheerSleutel: sleutel }, req));
    if (r && r.beheerOpnieuw) { sleutel = null; teken(); }
    return r || { ok: false, fout: 'Geen antwoord' };
  }

  /* Knop in Meer alleen tonen als de server zegt dat je beheerder bent. */
  async function check(naam) {
    $('tabBeheer').hidden = true;
    const r = await BH().api({ actie: 'beheerCheck', naam: naam }, true);
    $('tabBeheer').hidden = !(r && r.ok && r.beheerder);
  }
  function uit() { sleutel = null; tabel = { mw: null, plan: null }; bewerk = null; toonPin = {}; $('tabBeheer').hidden = true; }

  async function open() { teken(); if (sleutel && !tabel[deel]) await laad(deel); }

  async function login() {
    const r = await BH().api({ actie: 'beheerLogin', naam: BH().data().naam, pin: $('bhPin').value.trim() });
    $('bhPin').value = '';
    if (!r.ok) { $('bhFout').hidden = false; $('bhFout').textContent = r.fout; return; }
    $('bhFout').hidden = true;
    sleutel = r.beheerSleutel;
    await laad(deel);
  }

  async function laad(soort) {
    const r = await call({ actie: soort === 'mw' ? 'beheerMedewerkers' : 'beheerPlanning' });
    if (!r.ok) { BH().toast(r.fout); return; }
    tabel[soort] = r; teken();
  }

  /* ---------- tekenen ---------- */
  function teken() {
    $('bhLogin').hidden = !!sleutel;
    $('bhInhoud').hidden = !sleutel;
    if (!sleutel) return;
    document.querySelectorAll('#bhDelen button').forEach((b) => b.classList.toggle('gekozen', b.dataset.deel === deel));
    $('bhMw').hidden = deel !== 'mw' || !!bewerk; $('bhPlan').hidden = deel !== 'plan' || !!bewerk; $('bhVernieuw').hidden = !!bewerk;
    $('bhForm').hidden = !bewerk;
    if (bewerk) { tekenForm(); return; }
    if (deel === 'mw') tekenMw(); else tekenPlan();
  }

  function tekenMw() {
    const t = tabel.mw;
    if (!t) { $('bhMwLijst').innerHTML = '<div class="leeg">Laden…</div>'; return; }
    $('bhMwTip').hidden = !t.versleuteld;
    const ni = t.naamKolom, pi = t.pinKolom;
    $('bhMwLijst').innerHTML = t.rijen.map((r, i) => {
      const pin = pi >= 0 ? r.w[pi] : '';
      const extra = t.kop.map((k, j) => (j !== ni && j !== pi && r.w[j] ? esc(k) + ': ' + esc(r.w[j]) : '')).filter(Boolean).join(' · ');
      return '<div class="boeking"><div class="info"><b>' + esc(ni >= 0 ? r.w[ni] : r.w[0]) + '</b>' +
        '<div class="klein">Pincode: <span class="bhpin">' + (t.versleuteld ? 'versleuteld' : toonPin[r.rij] ? esc(pin) : '••••') + '</span>' +
        (t.versleuteld ? '' : ' <button class="wissel" data-toon="' + r.rij + '">' + (toonPin[r.rij] ? 'verberg' : 'toon') + '</button>') + '</div>' +
        (extra ? '<div class="klein">' + extra + '</div>' : '') + '</div>' +
        '<button class="tweede bhklein" data-bewerk="' + i + '">Wijzig</button></div>';
    }).join('') || '<div class="leeg">Geen medewerkers gevonden.</div>';
  }

  function samenvatting(t, w) {
    return t.kop.map((k, j) => (j !== t.datumKolom && !/ ID$/.test(k) && w[j] ? esc(w[j]) : '')).filter(Boolean).join(' · ');
  }
  function tekenPlan() {
    const t = tabel.plan;
    if (!t) { $('bhPlanLijst').innerHTML = '<div class="leeg">Laden…</div>'; return; }
    const q = $('bhPlanZoek').value.trim().toLowerCase();
    let html = '', dag = null;
    t.rijen.forEach((r, i) => {
      if (q && r.w.join(' ').toLowerCase().indexOf(q) < 0) return;
      const d = t.datumKolom >= 0 ? r.w[t.datumKolom].slice(0, 10) : '';
      if (d !== dag) { dag = d; html += '<h2>' + esc(d ? d.split('-').reverse().join('-') : 'Zonder datum') + '</h2>'; }
      const st = { aangepast: 'aangepast', nieuw: 'nieuw', weg: 'verwijderd' }[r.status];
      html += '<button class="kaart' + (r.status === 'weg' ? ' bhweg-kaart' : '') + '" data-bewerk="' + i + '">' +
        (st ? '<span class="status bh-' + r.status + '">' + st + '</span> ' : '') + '<div class="klein">' + samenvatting(t, r.w) + '</div></button>';
    });
    $('bhPlanLijst').innerHTML = html || '<div class="leeg">Niets gevonden.</div>';
  }

  function tekenForm() {
    const t = tabel[bewerk.soort];
    const isPin = (j) => bewerk.soort === 'mw' && j === t.pinKolom;
    $('bhFormKop').textContent = bewerk.rij ? 'Wijzigen' : (bewerk.soort === 'mw' ? 'Nieuwe medewerker' : 'Nieuwe planningsregel');
    $('bhVelden').innerHTML = t.kop.map((k, j) => {
      if (!k) return '';
      const v = bewerk.was ? bewerk.was[j] : '';
      const soort = j === t.datumKolom ? ' placeholder="jjjj-mm-dd"' : isPin(j) ? ' inputmode="numeric" maxlength="6"' : '';
      return '<label>' + esc(k) + (isPin(j) ? ' (4–6 cijfers)' : '') + '<input data-veld="' + j + '" value="' + esc(v) + '"' + soort + ' autocomplete="off" autocorrect="off" spellcheck="false"></label>';
    }).join('');
    $('bhWeg').hidden = !(bewerk.soort === 'plan' && bewerk.rij && bewerk.status !== 'weg');
    $('bhTerug').hidden = !(bewerk.soort === 'plan' && (bewerk.status === 'aangepast' || bewerk.status === 'weg'));
    $('bhWeg').textContent = 'Verwijderen'; $('bhWeg').dataset.zeker = '';
  }

  /* ---------- acties ---------- */
  function startBewerk(soort, i) {
    const t = tabel[soort];
    bewerk = i == null ? { soort: soort, rij: null, was: null } : { soort: soort, rij: t.rijen[i].rij, was: t.rijen[i].w.slice(), status: t.rijen[i].status };
    teken(); window.scrollTo(0, 0);
  }
  async function opslaan() {
    const waarden = {};
    document.querySelectorAll('#bhVelden [data-veld]').forEach((el) => {
      const j = Number(el.dataset.veld);
      if (!bewerk.was || el.value !== bewerk.was[j]) waarden[j] = el.value;
    });
    if (bewerk.rij && !Object.keys(waarden).length) { bewerk = null; teken(); return; }
    const r = await call(bewerk.rij ? { actie: 'beheerOpslaan', soort: bewerk.soort, rij: bewerk.rij, was: bewerk.was, waarden: waarden }
      : { actie: 'beheerToevoegen', soort: bewerk.soort, waarden: waarden });
    if (!r.ok) { BH().toast(r.fout); return; }
    BH().toast(r.melding || 'Opgeslagen');
    const soort = bewerk.soort; bewerk = null; tabel[soort] = null; teken(); await laad(soort);
  }
  async function verwijder() {
    const b = $('bhWeg');
    if (!b.dataset.zeker) { b.dataset.zeker = '1'; b.textContent = 'Zeker weten? Tik nog een keer'; return; }
    const r = await call({ actie: 'beheerVerwijder', soort: 'plan', rij: bewerk.rij, was: bewerk.was });
    if (!r.ok) { BH().toast(r.fout); return; }
    BH().toast('Verwijderd'); bewerk = null; tabel.plan = null; teken(); await laad('plan');
  }

  async function terugzetten() {
    const r = await call({ actie: 'beheerTerugzetten', soort: 'plan', rij: bewerk.rij });
    if (!r.ok) { BH().toast(r.fout); return; }
    BH().toast(r.melding); bewerk = null; tabel.plan = null; teken(); await laad('plan');
  }

  function koppel() {
    $('bhKnopLogin').addEventListener('click', login);
    $('bhPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
    $('bhDelen').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-deel]'); if (!b) return;
      deel = b.dataset.deel; bewerk = null; teken(); if (!tabel[deel]) await laad(deel);
    });
    $('bhMwLijst').addEventListener('click', (e) => {
      const t = e.target.closest('[data-toon]');
      if (t) { toonPin[t.dataset.toon] = !toonPin[t.dataset.toon]; tekenMw(); return; }
      const b = e.target.closest('[data-bewerk]'); if (b) startBewerk('mw', Number(b.dataset.bewerk));
    });
    $('bhPlanLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-bewerk]'); if (b) startBewerk('plan', Number(b.dataset.bewerk)); });
    $('bhPlanZoek').addEventListener('input', tekenPlan);
    $('bhMwNieuw').addEventListener('click', () => startBewerk('mw', null));
    $('bhPlanNieuw').addEventListener('click', () => startBewerk('plan', null));
    $('bhOpslaan').addEventListener('click', opslaan);
    $('bhAnnuleer').addEventListener('click', () => { bewerk = null; teken(); });
    $('bhWeg').addEventListener('click', verwijder);
    $('bhTerug').addEventListener('click', terugzetten);
    $('bhVernieuw').addEventListener('click', () => { tabel[deel] = null; teken(); laad(deel); });
  }

  /* ---------- testversie (zonder Google): nepdata ---------- */
  if (typeof window.DEMO_API === 'function') {
    const echt = window.DEMO_API;
    const mw = { kop: ['Naam', 'Pincode', 'Bus', 'Rol'], rijen: [['Joas', '1234', 'Bus Joas', 'monteur'], ['Nathan', '9999', '', 'beheer']] };
    const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
    const plan = { kop: ['Datum', 'Start', 'Eind', 'Medewerker ID', 'Medewerker', 'Werkorder ID', 'Werkorder', 'Klant', 'Adres', 'Omschrijving'], rijen: [
      { rij: 'k1', status: 'bouwmakers', w: [iso(0), '08:00', '10:00', '18', 'Joas', '1', 'W-09001', 'Voorbeeldpark', 'Kavel 12, Apeldoorn', 'Onderhoud cv-ketel'] },
      { rij: 'k2', status: 'bouwmakers', w: [iso(1), '08:00', '17:00', '18', 'Joas', '3', 'W-09003', 'Voorbeeldpark', 'Kavel 7, Apeldoorn', 'Gasaansluiting nieuwe stacaravan'] }] };
    const leesMw = () => ({ ok: true, kop: mw.kop, rijen: mw.rijen.map((w, i) => ({ rij: i + 2, w: w.slice() })), naamKolom: 0, pinKolom: 1, versleuteld: false });
    const leesPlan = () => ({ ok: true, kop: plan.kop, datumKolom: 0, rijen: plan.rijen.map((r) => ({ rij: r.rij, status: r.status, w: r.w.slice() })) });
    window.DEMO_API = async function (req) {
      const a = String(req.actie || '');
      if (a.indexOf('beheer') !== 0) return echt(req);
      if (a === 'beheerCheck') return { ok: true, beheerder: req.naam === 'Nathan' };
      if (a === 'beheerLogin') return req.naam === 'Nathan' && req.pin === '9999' ? { ok: true, beheerSleutel: 'demo' } : { ok: false, fout: 'Naam of pincode klopt niet, of je bent geen beheerder.' };
      if (req.beheerSleutel !== 'demo') return { ok: false, beheerOpnieuw: true, fout: 'Log opnieuw in bij Beheer.' };
      if (a === 'beheerMedewerkers') return leesMw();
      if (a === 'beheerPlanning') return leesPlan();
      const p = plan.rijen.find((r) => r.rij === req.rij);
      if (req.soort === 'mw' && a === 'beheerOpslaan') { Object.keys(req.waarden).forEach((j) => { mw.rijen[req.rij - 2][j] = req.waarden[j]; }); return { ok: true, melding: 'Opgeslagen' }; }
      if (req.soort === 'mw' && a === 'beheerToevoegen') { mw.rijen.push(mw.kop.map((k, j) => req.waarden[j] || '')); return { ok: true, melding: 'Toegevoegd' }; }
      if (a === 'beheerOpslaan') { Object.keys(req.waarden).forEach((j) => { p.w[j] = req.waarden[j]; }); if (p.status !== 'nieuw') p.status = 'aangepast'; return { ok: true, melding: 'Opgeslagen (blijft staan na de sync)' }; }
      if (a === 'beheerToevoegen') { plan.rijen.push({ rij: 'n' + Date.now(), status: 'nieuw', w: plan.kop.map((k, j) => req.waarden[j] || '') }); return { ok: true, melding: 'Toegevoegd' }; }
      if (a === 'beheerVerwijder') { if (p.status === 'nieuw') plan.rijen.splice(plan.rijen.indexOf(p), 1); else p.status = 'weg'; return { ok: true, melding: 'Verwijderd uit de app-planning' }; }
      if (a === 'beheerTerugzetten') { p.status = 'bouwmakers'; return { ok: true, melding: 'Terug naar Bouwmakers' }; }
      return { ok: false, fout: 'Onbekend' };
    };
  }

  window.BEHEER = { check: check, open: open, uit: uit };
  document.addEventListener('DOMContentLoaded', koppel);
  if (document.readyState !== 'loading') koppel();
})();
