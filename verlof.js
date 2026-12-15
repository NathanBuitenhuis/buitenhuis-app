/* Verlof (tab "Uren" > Verlof).
 * Bovenaan: hoeveel verlofuren je nog hebt dit jaar. Daaronder: verlof aanvragen en je eigen aanvragen.
 * Server: apps-script/Verlof.gs (acties verlof, verlofAanvraag, verlofIntrekken).
 * Kantoor keurt aanvragen goed of af in de urencontrole (controle.html). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BH = () => window.BH;
  const esc = (s) => BH().esc(s);
  const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DAGEN = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const STD_SOORTEN = ['Vakantie', 'Vrije dag', 'Dokter / tandarts', 'Bijzonder verlof'];

  let o = null;          // antwoord server: { vandaag, saldo, aanvragen, soorten, urenPerDag }
  let f = { soort: 'Vakantie', van: '', tot: '', manier: 'dag', uren: 2, opm: '' };
  let zeker = '';
  let bezig = false;
  let gekoppeld = false;

  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function datum(s) { return new Date(s + 'T12:00:00'); }
  function plus(s, n) { const d = datum(s); d.setDate(d.getDate() + n); return iso(d); }
  function vandaag() { return (o && o.vandaag) || (BH().data() && BH().data().vandaag) || iso(new Date()); }
  function getal(u) { return String(Math.round(Number(u) * 100) / 100).replace('.', ','); }
  function uurTekst(u) { return getal(u) + ' uur'; }
  function dagTekst(s) { const d = datum(s); return DAGEN[d.getDay()] + ' ' + d.getDate() + ' ' + MAANDEN[d.getMonth()]; }
  function periode(a) {
    if (a.soort === 'Ziek') return a.tot ? 'Ziek ' + (a.tot === a.van ? dagTekst(a.van) : dagTekst(a.van) + ' t/m ' + dagTekst(a.tot)) : 'Ziek sinds ' + dagTekst(a.van);
    return a.van === a.tot ? dagTekst(a.van) : dagTekst(a.van) + ' t/m ' + dagTekst(a.tot); }
  function werkdagen(van, tot) {
    let n = 0;
    for (let d = van; d <= tot; d = plus(d, 1)) { const x = datum(d).getDay(); if (x !== 0 && x !== 6) n++; }
    return n;
  }
  function perDag() { return (o && o.urenPerDag) || 8; }
  function aantal() {
    if (!f.van) return 0;
    if (f.manier === 'uren') return f.uren;
    return werkdagen(f.van, f.tot || f.van) * perDag();
  }

  /* ---------- laden (eerst uit het geheugen van de telefoon) ---------- */
  const naam = () => String((BH().data() && BH().data().naam) || '').toLowerCase();
  const CACHE = 'bh_verlof_';
  function bewaar() { try { localStorage.setItem(CACHE + naam(), JSON.stringify(o)); } catch (e) { /* vol */ } }
  function uitGeheugen() { try { return JSON.parse(localStorage.getItem(CACHE + naam())); } catch (e) { return null; } }

  async function laad() {
    const r = await BH().api(BH().metSleutel({ actie: 'verlof' }), true);
    if (!r || !r.ok) { if (!o) { $('vlSaldo').innerHTML = '<div class="leeg">' + esc((r && r.fout) || 'Verlof laden lukte niet') + '</div>'; } return; }
    zet(r);
  }
  function zet(r) {
    o = { vandaag: r.vandaag, ziek: r.ziek || null, saldo: r.saldo, aanvragen: r.aanvragen || [], soorten: r.soorten || STD_SOORTEN, urenPerDag: r.urenPerDag || 8 };
    bewaar();
    teken();
  }

  function open() {
    koppel();
    if (!o) o = uitGeheugen();
    if (!f.van) { f.van = plus(vandaag(), 1); f.tot = f.van; }
    teken();
    laad();
  }

  /* ---------- tekenen ---------- */
  function teken() {
    tekenZiek();
    tekenSaldo();
    tekenForm();
    tekenLijst();
  }

  function tekenZiek() {
    const el = $('vlZiek');
    if (o && o.ziek) {
      el.className = 'vlziek is';
      el.innerHTML = '<b>Je bent ziek gemeld sinds ' + esc(dagTekst(o.ziek.van)) + '.</b><p class="klein">Beterschap! Kantoor weet het.</p>' +
        '<button id="vlBeter" class="hoofdknop groen"' + (bezig ? ' disabled' : '') + '>Ik ben weer beter</button>';
      return;
    }
    el.className = 'vlziek';
    el.innerHTML = '<b>Ziek?</b> <span class="klein">Laat het kantoor meteen weten.</span>' +
      (zeker === 'ziek' ? '<input id="vlZiekOpm" maxlength="200" placeholder="Opmerking (mag leeg)">' : '') +
      '<button id="vlZiekKnop" class="tweede rood"' + (bezig ? ' disabled' : '') + '>' + (zeker === 'ziek' ? 'Ja, meld mij ziek' : 'Ik ben ziek') + '</button>' +
      '<p class="klein">Bel ook even naar kantoor als dat kan.</p>';
  }

  function tekenSaldo() {
    const el = $('vlSaldo');
    if (!o || !o.saldo) { el.innerHTML = '<div class="leeg">Je verlof wordt geladen…</div>'; return; }
    const s = o.saldo;
    if (s.onbekend) {
      el.innerHTML = '<div class="vlgroot"><span>Verlof ' + esc(s.jaar) + '</span><b>?</b></div>' +
        '<p class="klein">Kantoor heeft jouw verlof nog niet ingevuld. Vraag het na bij kantoor.</p>';
      return;
    }
    const dagen = perDag() ? Math.round((s.over / perDag()) * 10) / 10 : 0;
    const r = (t, u, extra) => '<div class="vlr' + (extra || '') + '"><span>' + t + '</span><b>' + esc(uurTekst(u)) + '</b></div>';
    el.innerHTML =
      '<div class="vlgroot' + (s.over < 0 ? ' min' : '') + '"><span>Nog over in ' + esc(s.jaar) + '</span><b>' + esc(uurTekst(s.over)) + '</b>' +
      '<em>ongeveer ' + esc(String(dagen).replace('.', ',')) + ' ' + (Math.abs(dagen) === 1 ? 'dag' : 'dagen') + '</em></div>' +
      '<div class="vlrijen">' +
      (s.vorig ? r('Over van vorig jaar', s.vorig) : '') +
      r('Recht dit jaar', s.recht) +
      r('Al opgenomen', -s.opgenomen) +
      (s.gepland ? r('Al gepland', -s.gepland) : '') +
      '</div>' +
      (s.aangevraagd ? '<p class="klein">Nog niet goedgekeurd: ' + esc(uurTekst(s.aangevraagd)) + ' (zit nog niet in "nog over").</p>' : '');
  }

  function tekenForm() {
    const soorten = (o && o.soorten) || STD_SOORTEN;
    $('vlSoort').innerHTML = soorten.map((s) => '<button data-vlsoort="' + esc(s) + '"' + (s === f.soort ? ' class="gekozen"' : '') + '>' + esc(s) + '</button>').join('');
    $('vlVan').value = f.van; $('vlTot').value = f.tot;
    $('vlVan').min = plus(vandaag(), -30);
    $('vlTot').min = f.van || '';
    document.querySelectorAll('[data-vlmanier]').forEach((b) => b.classList.toggle('gekozen', b.dataset.vlmanier === f.manier));
    $('vlUrenBlok').hidden = f.manier !== 'uren';
    $('vlTot').closest('label').style.visibility = f.manier === 'uren' ? 'hidden' : '';
    $('vlUren').textContent = uurTekst(f.uren);
    const u = aantal();
    if (!f.van) $('vlTotaal').textContent = '';
    else if (f.manier === 'dag') {
      const n = werkdagen(f.van, f.tot || f.van);
      $('vlTotaal').textContent = n ? n + ' werkdag' + (n === 1 ? '' : 'en') + ' = ' + uurTekst(u) : 'Geen werkdagen in deze periode';
    } else $('vlTotaal').textContent = 'Totaal: ' + uurTekst(u);
    $('vlOpm').value = f.opm;
    $('vlVerstuur').disabled = bezig;
    $('vlVerstuur').textContent = bezig ? 'Bezig…' : 'Aanvragen';
  }

  function tekenLijst() {
    const el = $('vlLijst');
    if (!o) { el.innerHTML = ''; return; }
    if (!o.aanvragen.length) { el.innerHTML = '<div class="leeg">Je hebt nog niets aangevraagd.</div>'; return; }
    el.innerHTML = o.aanvragen.map((a) => {
      const st = a.status === 'goedgekeurd' ? '<span class="status geboekt">goedgekeurd</span>'
        : a.status === 'afgewezen' ? '<span class="status fout">afgewezen</span>'
          : a.status === 'ingetrokken' ? '<span class="status">ingetrokken</span>'
            : a.status === 'wacht' ? '<span class="status nieuw">wordt verstuurd</span>'
              : a.status === 'ziek' ? '<span class="status fout">ziek gemeld</span>'
                : a.status === 'beter' ? '<span class="status">beter gemeld</span>'
              : '<span class="status nieuw">aangevraagd</span>';
      const kan = a.status === 'aangevraagd';
      return '<div class="boeking urrij' + (a.status === 'ingetrokken' ? ' vluit' : '') + '"><div class="info"><b>' + esc(periode(a)) + '</b>' +
        '<div class="klein">' + esc(a.soort === 'Ziek' ? 'Ziekmelding' : a.soort + ' · ' + uurTekst(a.uren)) + (a.opm ? ' · ' + esc(a.opm) : '') + '</div>' +
        (a.status === 'afgewezen' && a.reden ? '<div class="klein fout">' + esc(a.reden) + '</div>' : '') + '</div>' +
        st + (kan ? '<button class="weg" data-vlweg="' + esc(a.id) + '" aria-label="Intrekken">×</button>' : '') + '</div>';
    }).join('');
  }

  /* ---------- acties ---------- */
  async function verstuur() {
    if (bezig) return;
    if (!f.van) { BH().toast('Kies de eerste dag'); return; }
    if (f.manier === 'dag' && f.tot < f.van) { BH().toast('De laatste dag moet na de eerste dag liggen'); return; }
    const u = aantal();
    if (!(u > 0)) { BH().toast(f.manier === 'dag' ? 'In deze periode zitten geen werkdagen' : 'Vul het aantal uren in'); return; }
    const req = { actie: 'verlofAanvraag', aanvraag: { id: 'VA-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      van: f.van, tot: f.manier === 'uren' ? f.van : f.tot, heleDag: f.manier === 'dag', uren: f.manier === 'uren' ? f.uren : undefined, soort: f.soort, opm: f.opm.trim() } };
    bezig = true; tekenForm();
    let r = await BH().api(BH().metSleutel(req), true);
    if (r && !r.ok && /verbinding/i.test(r.fout || '')) r = await BH().api(BH().metSleutel(req), true); // één keer opnieuw, zelfde id
    bezig = false;
    if (!r || !r.ok) { tekenForm(); BH().toast((r && r.fout) || 'Aanvragen lukte niet'); return; }
    f.opm = '';
    zet(r);
    BH().toast(r.melding || 'Verlof aangevraagd');
  }

  async function intrekken(id) {
    if (zeker !== 'weg' + id) { zeker = 'weg' + id; BH().toast('Tik nog een keer op × om deze aanvraag in te trekken'); return; }
    zeker = '';
    const r = await BH().api(BH().metSleutel({ actie: 'verlofIntrekken', id: id }));
    if (!r || !r.ok) { BH().toast((r && r.fout) || 'Intrekken lukte niet'); return; }
    zet(r);
    BH().toast(r.melding || 'Ingetrokken');
  }

  async function ziekOfBeter(actie) {
    if (bezig) return;
    const req = { actie: actie };
    if (actie === 'ziekMelden') {
      if (zeker !== 'ziek') { zeker = 'ziek'; tekenZiek(); BH().toast('Tik nog een keer om je ziek te melden'); return; }
      req.id = 'ZK-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
      req.opm = ($('vlZiekOpm') && $('vlZiekOpm').value.trim()) || '';
    }
    zeker = '';
    bezig = true; tekenZiek();
    let r = await BH().api(BH().metSleutel(req), true);
    if (r && !r.ok && /verbinding/i.test(r.fout || '')) r = await BH().api(BH().metSleutel(req), true);
    bezig = false;
    if (!r || !r.ok) { tekenZiek(); BH().toast((r && r.fout) || 'Versturen lukte niet. Bel kantoor.'); return; }
    zet(r);
    BH().toast(r.melding || 'Verstuurd');
  }

  function koppel() {
    if (gekoppeld) return;
    gekoppeld = true;
    $('vlSoort').addEventListener('click', (e) => { const b = e.target.closest('[data-vlsoort]'); if (!b) return; f.soort = b.dataset.vlsoort; tekenForm(); });
    $('vlManier').addEventListener('click', (e) => { const b = e.target.closest('[data-vlmanier]'); if (!b) return; f.manier = b.dataset.vlmanier; if (f.manier === 'uren') f.tot = f.van; tekenForm(); });
    $('vlVan').addEventListener('change', () => { f.van = $('vlVan').value; if (!f.tot || f.tot < f.van || f.manier === 'uren') f.tot = f.van; tekenForm(); });
    $('vlTot').addEventListener('change', () => { f.tot = $('vlTot').value || f.van; tekenForm(); });
    $('vlMin').addEventListener('click', () => { f.uren = Math.max(0.5, f.uren - 0.5); tekenForm(); });
    $('vlPlus').addEventListener('click', () => { f.uren = Math.min(12, f.uren + 0.5); tekenForm(); });
    $('vlOpm').addEventListener('input', () => { f.opm = $('vlOpm').value; });
    $('vlVerstuur').addEventListener('click', verstuur);
    $('vlZiek').addEventListener('click', (e) => {
      if (e.target.id === 'vlZiekKnop') ziekOfBeter('ziekMelden');
      if (e.target.id === 'vlBeter') ziekOfBeter('beterMelden');
    });
    $('vlLijst').addEventListener('click', (e) => { const b = e.target.closest('[data-vlweg]'); if (b) intrekken(b.dataset.vlweg); });
  }

  window.VERLOF = { open };
})();
