/* Urencontrole op de pc (kantoor). Leest per week alles uit de app-Sheet (Controle.gs) en
 * rekent hier de controles uit. Monteurs hoeven niets extra in te vullen.
 * Proefmodus met verzonnen gegevens: controle.html?demo=1
 */
(function () {
  'use strict';
  const CFG = window.BUITENHUIS_CONFIG || {};
  const DEMO = /[?&]demo=1/.test(location.search) || !CFG.endpoint;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  // Dubbele voornamen: "Erik-Jan" in de app is "Erik Jan" in Bouwmakers. Geleerd uit namen met een streepje.
  const DUBBEL = new Set();
  const leerDubbel = (lijst) => (lijst || []).forEach((n) => { const v = String(n || '').trim().split(/\s+/)[0]; if (v.indexOf('-') > 0) DUBBEL.add(norm(v)); });
  const voornaam = (s) => {
    const t = String(s || '').trim().split(/\s+/);
    return t.length > 1 && DUBBEL.has(norm(t[0] + t[1])) ? norm(t[0] + t[1]) : norm(t[0]);
  };
  const getal = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
  const uu = (min) => { const m = Math.round(Math.abs(min)); return (min < 0 ? '-' : '') + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
  const min = (t) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const duur = (t) => { const m = String(t || '').match(/(\d+):(\d{2})(?::(\d{2}))?/); return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60 : 0; };
  const DAGEN = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  // Niet in de urencontrole: zzp'ers (Eddie, Martin) en wie er niet meer werkt (Davey, Bob, Bram, Nick; Nathan 15-12).
  const NIET_TONEN = /^(eddie|martin|davey|bob|bram|nick)$/;
  const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const ZAAK = /buitenhuis/i;
  // In Bouwmakers staan ook blokkades als 'verlof' (bijv. "Robbin helpen"). Alleen deze woorden tellen als afwezig.
  const EIGEN = /ouderschap|zwanger|bevalling/i; // eigen regeling, niet van het gewone verlof af
  const AFWEZIG = /vakantie|verlof|vrij|ziek|adv|atv|feestdag|snipper|dokter|tandarts|bijzonder|zorg/i;

  /* ---------- instellingen ---------- */
  const STD = { marge: 30, pauze: 60, pauzeVanaf: 5.5, woonwerk: false };
  let IN = Object.assign({}, STD);
  try { IN = Object.assign(IN, JSON.parse(localStorage.getItem('bh_controle_instel') || '{}')); } catch (e) { /* niets */ }
  // Afdeling (VT/RT/IT...) uit Bouwmakers; filter onthouden op deze pc.
  let AFD = '';
  try { AFD = localStorage.getItem('bh_controle_afd') || ''; } catch (e) { /* niets */ }
  function afdelingVan(teams, sl, bmId) {
    const lijst = teams || [];
    const t = (bmId && lijst.find((x) => String(x.mwId) === String(bmId))) || lijst.find((x) => voornaam(x.wie) === sl || norm(x.wie) === sl);
    return t ? t.team : '';
  }
  const AFD_VOLGORDE = ['VT', 'RT', 'IT', 'Werkplaats', 'Kantoor'];
  function tekenAfdKeus(teams) {
    const el = $('afdeling'); if (!el) return;
    const er = {}; (teams || []).forEach((t) => { if (t.team) er[t.team] = true; });
    const namen = AFD_VOLGORDE.filter((a) => er[a]).concat(Object.keys(er).filter((a) => AFD_VOLGORDE.indexOf(a) < 0 && a !== 'ZZP').sort());
    el.hidden = !namen.length;
    el.innerHTML = '<option value="">Alle afdelingen</option>' + namen.map((a) => '<option' + (a === AFD ? ' selected' : '') + '>' + esc(a) + '</option>').join('') +
      '<option value="-"' + (AFD === '-' ? ' selected' : '') + '>Zonder afdeling</option>';
    if (!namen.length || (AFD && AFD !== '-' && !er[AFD])) el.value = '';
  }
  const afdTelt = (afd) => { const k = $('afdeling').value; return !k || (k === '-' ? !afd : afd === k); };
  const bewaarIn = () => { try { localStorage.setItem('bh_controle_instel', JSON.stringify(IN)); } catch (e) { /* niets */ } };

  /* ---------- server ---------- */
  let sleutel = '';
  try { sleutel = sessionStorage.getItem('bh_controle') || ''; } catch (e) { /* niets */ }
  async function api(req) {
    $('laden').hidden = false;
    try {
      let r;
      if (DEMO) r = await window.CONTROLE_DEMO(req);
      else {
        const res = await fetch(CFG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ controleSleutel: sleutel }, req)) });
        r = await res.json();
      }
      if (r && r.controleOpnieuw) { zetSleutel(''); toonLogin(r.fout); }
      return r || { ok: false, fout: 'Leeg antwoord' };
    } catch (e) { return { ok: false, fout: 'Geen verbinding. Probeer het zo nog eens.' }; }
    finally { $('laden').hidden = true; }
  }
  function zetSleutel(s) { sleutel = s; try { s ? sessionStorage.setItem('bh_controle', s) : sessionStorage.removeItem('bh_controle'); } catch (e) { /* niets */ } }
  function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3000); }

  /* ---------- schermen ---------- */
  function scherm(n) {
    ['Login', 'Week', 'Instel', 'Verlof', 'Plan'].forEach((s) => { $('scherm' + s).hidden = s !== n; });
    $('weekNav').hidden = n !== 'Week' && n !== 'Plan';
    if (n !== 'Plan') planOpen = false; $('kopRechts').hidden = n === 'Login';
  }
  function toonLogin(fout) { scherm('Login'); $('lFout').hidden = !fout; $('lFout').textContent = fout || ''; setTimeout(() => $('lNaam').focus(), 50); }

  $('lKnop').onclick = async () => {
    const r = await api({ actie: 'controleLogin', naam: $('lNaam').value.trim(), pin: $('lPin').value.trim() });
    if (!r.ok) { $('lFout').hidden = false; $('lFout').textContent = r.fout || 'Inloggen lukte niet'; return; }
    $('lPin').value = ''; zetSleutel(r.controleSleutel); V = null; W = null; laadWeek(maandag(new Date()));
  };
  $('lPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('lKnop').click(); });
  $('knopUit').onclick = () => { zetSleutel(''); V = null; W = null; document.body.classList.remove('afd'); $('titelAfd').textContent = ''; toonLogin(); };

  /* ---------- week ---------- */
  let W = null, van = '', gekozen = null;
  function isoVan(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function datumVan(iso) { return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12); }
  function maandag(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return isoVan(x); }
  function plus(iso, n) { const d = datumVan(iso); d.setDate(d.getDate() + n); return isoVan(d); }
  function weekNr(iso) { const d = datumVan(iso); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const j = new Date(d.getFullYear(), 0, 4, 12); return 1 + Math.round(((d - j) / 86400000 - 3 + ((j.getDay() + 6) % 7)) / 7); }
  const kortDatum = (iso) => Number(iso.slice(8, 10)) + ' ' + MAANDEN[Number(iso.slice(5, 7)) - 1];

  $('weekTerug').onclick = () => laadWeek(plus(van, -7));
  $('weekVerder').onclick = () => laadWeek(plus(van, 7));
  $('weekNu').onclick = () => laadWeek(maandag(new Date()));
  $('alleenAfwijk').onchange = () => tekenWeek();
  $('afdeling').onchange = () => {
    AFD = $('afdeling').value;
    try { localStorage.setItem('bh_controle_afd', AFD); } catch (e) { /* niets */ }
    if (!$('schermVerlof').hidden && V) tekenVerlof(); else if (planOpen && W) tekenPlan(); else if (W) tekenWeek();
  };

  async function laadWeek(v) {
    van = v;
    const r = await api({ actie: 'controleWeek', van: v });
    if (!r.ok) { if (!r.controleOpnieuw) toast(r.fout || 'Laden lukte niet'); return; }
    W = r;
    // Afdelingshoofd: de server stuurt alleen de eigen afdeling; verlof en verlofkaart zijn voor kantoor.
    document.body.classList.toggle('afd', !!W.afdeling);
    $('titelAfd').textContent = W.afdeling ? '· ' + W.afdeling : '';
    reken();
    if (planOpen) { scherm('Plan'); tekenPlan(); return; }
    scherm('Week'); tekenWeek();
    if (gekozen && W.personen.find((p) => p.sl === gekozen.sl)) toonDetail(gekozen.sl, gekozen.datum); else $('detail').hidden = true;
  }

  /* ---------- rekenen ---------- */
  function verlofUren(v) {
    if (v.uren != null && v.uren !== '') return Number(v.uren) || 0; // met de hand geboekt
    const a = min(v.start), b = min(v.eind);
    if (a == null || b == null || b <= a) return 8;
    let m = b - a; if (m >= 6 * 60) m -= 60;
    return Math.round(m / 15) / 4;
  }

  function reken() {
    const personen = [], per = {};
    const voeg = (naam, extra) => {
      const sl = voornaam(naam);
      if (!sl) return null;
      if (!per[sl]) { per[sl] = Object.assign({ sl: sl, naam: String(naam).trim(), bmId: '', rol: '', dagen: {} }, extra || {}); personen.push(per[sl]); }
      return per[sl];
    };
    // Iedereen: medewerkers uit de app, collega's van de verlofkaart en wie er in de planning/uren/ritten staat.
    // Behalve de zzp'ers (geen urencontrole en geen verlof).
    const ZZP = NIET_TONEN;
    leerDubbel((W.medewerkers || []).map((m) => m.naam).concat((W.contract || []).map((c) => c.wie)));
    const voegMw = (naam, extra) => (ZZP.test(voornaam(naam)) ? null : voeg(naam, extra));
    (W.medewerkers || []).forEach((m) => voegMw(m.naam, { bmId: m.bmId, rol: m.rol, bus: m.bus }));
    (W.contract || []).forEach((c) => voegMw(c.wie));
    // Iedereen uit Bouwmakers met een afdeling (VT/RT/IT/Werkplaats/Kantoor...), behalve de zzp'ers
    (W.teams || []).forEach((t) => { if (t.team && t.team !== 'ZZP' && t.team !== 'Inhuur') { const p = voegMw(t.wie); if (p && !p.bmId) p.bmId = t.mwId; } });
    [W.uren, W.werkbonnen, W.planning, W.verlof, W.ritten].forEach((l) => (l || []).forEach((x) => { if (x.wie) voegMw(x.wie); }));
    const bijBm = {};
    personen.forEach((p) => { if (p.bmId) bijBm[String(p.bmId)] = p; });
    const vind = (wie, mwId) => (mwId && bijBm[String(mwId)]) || per[voornaam(wie)] || null;
    const contractVan = {};
    (W.contract || []).forEach((c) => { contractVan[voornaam(c.wie)] = c; });

    personen.forEach((p) => {
      p.contract = contractVan[p.sl] || null;
      p.afd = afdelingVan(W.teams, p.sl, p.bmId);
      W.dagen.forEach((d) => { p.dagen[d] = { datum: d, uren: [], werkbonnen: [], plan: [], verlof: [], blok: [], ritten: [] }; });
    });
    const zet = (p, d, soort, x) => { if (p && p.dagen[d]) p.dagen[d][soort].push(x); };
    (W.uren || []).forEach((x) => zet(vind(x.wie), x.datum, 'uren', x));
    (W.werkbonnen || []).forEach((x) => zet(vind(x.wie), x.datum, 'werkbonnen', x));
    (W.planning || []).forEach((x) => zet(vind(x.wie, x.mwId), x.datum, 'plan', x));
    (W.verlof || []).forEach((x) => zet(vind(x.wie, x.mwId), x.datum, AFWEZIG.test(x.soort) && !/eventueel/i.test(x.soort) ? 'verlof' : 'blok', x));
    (W.ritten || []).forEach((x) => zet(vind(x.wie), x.datum, 'ritten', x));
    (W.boekingen || []).forEach((x) => zet(vind(x.wie), x.datum, 'verlof', Object.assign({ start: '', eind: '' }, x)));
    // Ziekmeldingen (kantoor of app): elke werkdag in de periode telt als afwezig, tenzij de planning al ziek zegt
    (W.ziek || []).forEach((z) => {
      const p = vind(z.wie); if (!p) return;
      W.dagen.slice(0, 5).forEach((d) => {
        if (d < z.van || (z.tot && d > z.tot) || (!z.tot && d > W.vandaag)) return;
        if (p.dagen[d].verlof.some((v) => /ziek/i.test(v.soort))) return;
        zet(p, d, 'verlof', { soort: 'Ziek' + (z.status === 'ziek' ? ' (gemeld)' : ''), start: '', eind: '', uren: p.contract && p.contract.week ? p.contract.week / 5 : 8 });
      });
    });

    personen.forEach((p) => {
      // Thuisadres = waar de bus 's ochtends het vaakst vertrekt (niet de zaak)
      const tel = {};
      W.dagen.forEach((d) => { const r = p.dagen[d].ritten.slice().sort((a, b) => min(a.start) - min(b.start))[0]; if (r && !ZAAK.test(r.van)) tel[r.van] = (tel[r.van] || 0) + 1; });
      const thuis = Object.keys(tel).sort((a, b) => tel[b] - tel[a])[0] || '';
      p.thuis = thuis && tel[thuis] >= 2 ? thuis : '';
      p.heeftBus = W.dagen.some((d) => p.dagen[d].ritten.length);
    });
    meerijden(personen);
    personen.forEach((p) => {
      W.dagen.forEach((d, i) => rekenDag(p, p.dagen[d], i));
      rekenWeek(p);
    });
    personen.sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
    W.personen = personen;
    W.akkoordVan = {};
    (W.akkoord || []).forEach((a) => { W.akkoordVan[voornaam(a.wie)] = a; });
  }

  // Klussen van die dag (werkbon, klus-uren, planning) met de tekst om in de ritten te zoeken.
  function klussenVan(D) {
    const uit = {}, plek = (nr) => D.plan.find((x) => x.nr && x.nr === nr) || {};
    const voeg = (nr, tekst) => { if (nr) uit[nr] = ((uit[nr] || '') + ' ' + (tekst || '')).trim(); };
    D.werkbonnen.forEach((w) => voeg(w.nr, w.klant + ' ' + w.adres));
    D.uren.filter((u) => u.soort === 'Klus').forEach((u) => voeg(u.nr, u.klant + ' ' + (plek(u.nr).adres || '')));
    D.plan.forEach((x) => voeg(x.nr, (x.klant || '') + ' ' + (x.adres || '')));
    return uit;
  }
  // Is de bus (deze ritten) bij de klus geweest? null = niets om op te zoeken.
  function busZiet(ritten, tekst) {
    const plekken = norm(ritten.map((r) => r.van + ' ' + r.naar).join(' '));
    const woorden = String(tekst).split(/[\s,]+/).map(norm).filter((w) => w.length >= 5 && !/^(camping|vakantiepark|recreatiepark|europarcs|landal|roompot|park|chalet|stacaravan|kavel|nederland)$/.test(w));
    const pc = (String(tekst).match(/\b\d{4}\s?[A-Z]{2}\b/) || [])[0];
    if (!woorden.length && !pc) return null;
    return !!((pc && plekken.indexOf(norm(pc)) >= 0) || woorden.some((w) => plekken.indexOf(w) >= 0));
  }
  // Twee man op één klus in één bus: wie zelf niet bij de klus reed, krijgt de bus van de collega die er wel was.
  function meerijden(personen) {
    W.dagen.forEach((d) => {
      const info = personen.map((p) => {
        const D = p.dagen[d], k = klussenVan(D);
        const ziet = Object.keys(k).filter((nr) => D.ritten.length && busZiet(D.ritten, k[nr]));
        return { p, D, k, ziet };
      });
      info.forEach((a) => {
        if (a.ziet.length || !Object.keys(a.k).length) return; // eigen bus was bij de klus, of geen klus
        if (!a.D.uren.length && !a.D.werkbonnen.length && !a.D.plan.length) return;
        const maat = info.find((b) => b !== a && b.D.ritten.length && b.ziet.some((nr) => a.k[nr]));
        if (!maat) return;
        const nr = maat.ziet.find((nr) => a.k[nr]);
        a.D.eigenRitten = a.D.ritten;
        a.D.ritten = maat.D.ritten.slice();
        a.D.meeMet = { naam: maat.p.naam, nr: nr, kenteken: (maat.D.ritten[0] || {}).kenteken || '', thuis: maat.p.thuis };
      });
    });
  }

  function rekenDag(p, D, i) {
    const melding = (niveau, tekst) => D.meldingen.push({ niveau, tekst });
    D.meldingen = [];
    D.ritten.sort((a, b) => min(a.start) - min(b.start));
    D.geschreven = D.uren.reduce((s, x) => s + (Number(x.uren) || 0), 0) + D.werkbonnen.reduce((s, x) => s + (Number(x.uren) || 0), 0);
    D.verlofUren = D.verlof.reduce((s, x) => s + verlofUren(x), 0);
    D.werkdag = i < 5;
    D.toekomst = D.datum > W.vandaag;
    D.vandaag = D.datum === W.vandaag;
    const marge = IN.marge;

    // Bus: eerste vertrek tot laatste aankomst, eventueel zonder woon-werkrit, min pauze
    D.bus = null;
    if (D.ritten.length) {
      const eerste = D.ritten[0], laatste = D.ritten[D.ritten.length - 1];
      let begin = min(eerste.start), eind = min(laatste.eind || laatste.start), ww = 0;
      const thuis = D.meeMet ? D.meeMet.thuis : p.thuis;
      if (!IN.woonwerk && thuis) {
        if (eerste.van === thuis && min(eerste.eind) != null) { ww += min(eerste.eind) - begin; begin = min(eerste.eind); }
        if (laatste.naar === thuis && D.ritten.length > 1 && min(laatste.start) != null) { ww += eind - min(laatste.start); eind = min(laatste.start); }
      }
      const span = Math.max(0, eind - begin);
      const pauze = span > IN.pauzeVanaf * 60 ? IN.pauze : 0;
      D.bus = { begin, eind, span, pauze, woonwerk: ww, uren: Math.max(0, span - pauze) / 60, rij: D.ritten.reduce((s, r) => s + duur(r.rijtijd), 0), km: D.ritten.reduce((s, r) => s + (Number(r.km) || 0), 0) };
    }

    if (D.toekomst) { D.status = 'leeg'; return; }
    const dagNorm = p.contract && p.contract.week ? p.contract.week / 5 : 8;
    const deeltijd = p.contract && p.contract.week && p.contract.week < 38;

    if (!D.werkdag) {
      if (D.geschreven) melding('info', 'Weekenduren: ' + getal(D.geschreven) + ' uur geschreven.');
      if (D.bus && !D.geschreven) melding('info', 'Bus heeft in het weekend gereden (' + uu(D.bus.span) + ').');
    } else if (!D.geschreven && !D.verlofUren) {
      if (D.vandaag) melding('info', 'Vandaag nog geen uren (dag is nog bezig).');
      else if (D.bus) melding('fout', 'Geen uren geschreven, maar de bus heeft wel gereden (' + uu(D.bus.begin) + ' tot ' + uu(D.bus.eind) + ').');
      else if (deeltijd) melding('let', 'Geen uren en geen verlof. Vrije dag (deeltijd)?');
      else melding('fout', 'Geen uren en geen verlof.');
    }

    if (D.verlofUren && D.geschreven && D.geschreven + D.verlofUren > dagNorm + marge / 60) {
      melding('let', 'Verlof (' + getal(D.verlofUren) + ' u) en toch ' + getal(D.geschreven) + ' uur geschreven.');
    }
    if (D.verlofUren && D.bus && !D.geschreven) melding('let', 'Verlof, maar de bus heeft wel gereden (' + uu(D.bus.span) + ').');

    if (D.bus && D.geschreven && !D.vandaag) {
      const verschil = D.geschreven * 60 - D.bus.uren * 60;
      if (Math.abs(verschil) > marge) {
        melding(Math.abs(verschil) > marge * 2 ? 'fout' : 'let', (verschil > 0 ? 'Meer' : 'Minder') + ' uren geschreven dan de bus laat zien: ' +
          getal(D.geschreven) + ' u geschreven, bus ' + getal(Math.round(D.bus.uren * 4) / 4) + ' u (' + uu(D.bus.begin) + '–' + uu(D.bus.eind) + (D.bus.pauze ? ', min ' + D.bus.pauze + ' min pauze' : '') + ').');
      }
    }
    if (D.geschreven && !D.bus && p.heeftBus && D.werkdag && !D.vandaag) {
      const alleenWerkplaats = D.uren.length && !D.werkbonnen.length && D.uren.every((x) => /werkplaats|opleiding|overig/i.test(x.soort));
      if (!alleenWerkplaats) melding('info', 'Uren geschreven maar de bus heeft niet gereden (meegereden met een collega?).');
    }

    if (D.meeMet) melding('info', 'Meegereden met ' + D.meeMet.naam + ' op ' + D.meeMet.nr + ': vergeleken met de bus van ' + D.meeMet.naam + (D.meeMet.kenteken ? ' (' + D.meeMet.kenteken + ')' : '') + '.');
    // Klus-adres tegen de plekken waar de bus stond
    if (D.ritten.length) {
      const k = {}, plek = (nr) => D.plan.find((x) => x.nr && x.nr === nr) || {};
      D.werkbonnen.forEach((w) => { if (w.nr && !k[w.nr]) k[w.nr] = w.klant + ' ' + w.adres; });
      D.uren.filter((u) => u.soort === 'Klus').forEach((u) => { if (u.nr && !k[u.nr]) k[u.nr] = u.klant + ' ' + (plek(u.nr).adres || ''); });
      Object.keys(k).forEach((nr) => {
        if (busZiet(D.ritten, k[nr]) === false) melding('let', 'Uren op ' + nr + ' (' + String(k[nr]).trim().slice(0, 50) + '), maar de bus is daar niet gezien.');
      });
    }

    // Gepland maar geen uren op die klus
    const metUren = {};
    D.werkbonnen.forEach((w) => { if (w.nr) metUren[w.nr] = 1; });
    D.uren.forEach((u) => { if (u.nr) metUren[u.nr] = 1; });
    if (!D.vandaag) D.plan.forEach((x) => { if (x.nr && !metUren[x.nr] && (D.geschreven || D.bus)) melding('info', 'Gepland op ' + x.nr + ' (' + (x.klant || x.adres || '').slice(0, 40) + '), maar daar geen uren op.'); });

    const ernst = D.meldingen.reduce((m, x) => Math.max(m, { info: 0, let: 1, fout: 2 }[x.niveau] || 0), 0);
    D.status = ernst === 2 ? 'fout' : ernst === 1 ? 'let' : (D.geschreven || D.verlofUren) ? 'ok' : 'leeg';
  }

  function rekenWeek(p) {
    const ds = W.dagen.map((d) => p.dagen[d]);
    p.totaal = ds.reduce((s, D) => s + D.geschreven, 0);
    p.verlofTot = ds.reduce((s, D) => s + D.verlofUren, 0);
    p.busTot = ds.reduce((s, D) => s + (D.bus && !D.toekomst ? D.bus.uren : 0), 0);
    p.weekStatus = '';
    const afgelopen = W.dagen[4] < W.vandaag;
    if (p.contract && p.contract.week && afgelopen) {
      const tekort = p.contract.week - p.totaal - p.verlofTot;
      p.tekort = tekort;
      if (Math.abs(tekort) * 60 > IN.marge) p.weekStatus = Math.abs(tekort) > 4 ? 'fout' : 'let';
    }
    p.ergste = ds.reduce((m, D) => (D.status === 'fout' ? 'fout' : D.status === 'let' && m !== 'fout' ? 'let' : m), p.weekStatus || '');
  }

  /* ---------- tekenen ---------- */
  function tekenWeek() {
    $('weekTitel').textContent = 'Week ' + weekNr(van) + ' · ' + kortDatum(van) + ' – ' + kortDatum(plus(van, 6));
    $('ritInfo').textContent = W.rittenBijgewerkt ? 'Ritten bijgewerkt ' + W.rittenBijgewerkt.slice(8, 10) + '-' + W.rittenBijgewerkt.slice(5, 7) + ' ' + W.rittenBijgewerkt.slice(11) : 'Nog geen ritten uit TraxGo';
    const weekend = W.dagen.slice(5).filter((d) => W.personen.some((p) => p.dagen[d].geschreven || p.dagen[d].ritten.length));
    const toonDagen = W.dagen.slice(0, 5).concat(weekend);
    const alleen = $('alleenAfwijk').checked;
    tekenAfdKeus(W.teams);
    let h = '<thead><tr><th>Medewerker</th>' + toonDagen.map((d) => '<th class="dag' + (d === W.vandaag ? ' vandaag' : '') + '">' + DAGEN[W.dagen.indexOf(d)] + ' ' + kortDatum(d) + '</th>').join('') + '<th>Week</th><th>Akkoord</th></tr></thead><tbody>';
    W.personen.forEach((p) => {
      const akk = W.akkoordVan[p.sl];
      if (!afdTelt(p.afd)) return;
            if (alleen && (!p.ergste || (akk && akk.status === 'akkoord'))) return;
      h += '<tr class="' + (akk && akk.status === 'akkoord' ? 'akkoord' : '') + '"><td class="naam" data-p="' + p.sl + '">' + esc(p.naam) +
        '<div class="klein">' + (p.contract && p.contract.week ? getal(p.contract.week) + ' u/week' : 'contract onbekend') + (p.heeftBus ? ' · bus' : '') + (p.afd ? ' · ' + esc(p.afd) : '') + '</div></td>';
      toonDagen.forEach((d) => {
        const D = p.dagen[d], we = W.dagen.indexOf(d) >= 5;
        let inhoud = '';
        if (D.geschreven || D.verlofUren || D.bus) {
          inhoud = '<div class="getal">' + (D.geschreven ? getal(D.geschreven) : '–') + (D.geschreven ? ' <small>u</small>' : '') + '</div>';
          if (D.verlofUren) inhoud += '<div><span class="label verlof">' + (D.verlof.every((x) => /ziek/i.test(x.soort)) ? 'ziek ' : D.verlof.every((x) => EIGEN.test(x.soort)) ? 'ouderschap/zwanger ' : 'verlof ') + getal(D.verlofUren) + '</span></div>';
          if (D.bus) inhoud += '<div class="klein"><span class="label bus">' + (D.meeMet ? 'mee met ' + esc(String(D.meeMet.naam).split(' ')[0]) : 'bus') + '</span>' + uu(D.bus.begin) + '–' + uu(D.bus.eind) + ' · ' + getal(Math.round(D.bus.uren * 4) / 4) + ' u</div>';
        } else inhoud = '<div class="klein">' + (D.toekomst ? '' : D.werkdag ? 'niets' : '') + '</div>';
        const m = D.meldingen.filter((x) => x.niveau !== 'info').length;
        if (m) inhoud += '<div class="klein">' + m + (m === 1 ? ' punt' : ' punten') + '</div>';
        h += '<td class="cel ' + D.status + (we ? ' weekend' : '') + (gekozen && gekozen.sl === p.sl && gekozen.datum === d ? ' gekozen' : '') + '" data-p="' + p.sl + '" data-d="' + d + '">' + inhoud + '</td>';
      });
      h += '<td class="tot ' + p.weekStatus + '"><div class="getal">' + getal(p.totaal) + ' u</div><div class="klein">' +
        (p.verlofTot ? '+ ' + getal(p.verlofTot) + ' verlof<br>' : '') + (p.contract && p.contract.week ? 'van ' + getal(p.contract.week) : '') +
        (p.busTot ? '<br>bus ' + getal(Math.round(p.busTot * 4) / 4) + ' u' : '') + '</div></td>';
      h += '<td class="akk" data-p="' + p.sl + '">' + akkHtml(p, akk) + '</td></tr>';
    });
    h += '</tbody>';
    $('weekTabel').innerHTML = h;
  }

  function akkHtml(p, a) {
    if (a && a.status === 'akkoord') return '<div class="gedaan">✓ Akkoord</div><div class="klein">' + esc(a.door.split(' ')[0]) + ', ' + esc(a.tijd.slice(8, 10) + '-' + a.tijd.slice(5, 7)) + '</div><div class="klein">Uren gaan naar Bouwmakers, week dicht in de app.</div><button data-akk="" title="De collega kan de week weer aanpassen en uren die nog niet in Bouwmakers staan gaan niet mee. Uren die al in Bouwmakers staan blijven daar staan: pas die in Bouwmakers aan.">Terugdraaien</button>';
    let h = '';
    if (a && a.status === 'vraag') h += '<div class="vraag">? Navragen</div><div class="klein">' + esc(a.opm) + '</div><button data-akk="" title="Haalt het navragen weg.">Terugdraaien</button>';
    h += '<button class="ja" data-akk="akkoord" title="Na akkoord gaan de app-uren van deze week naar Bouwmakers en kan de collega de week in de app niet meer aanpassen.">Akkoord</button><button data-akk="vraag">Navragen</button>';
    if (p.tekort > IN.marge / 60) h += '<div class="klein">' + getal(Math.round(p.tekort * 4) / 4) + ' u te weinig</div><button data-tekort="' + (Math.round(p.tekort * 4) / 4) + '">Als verlof boeken</button>';
    return h;
  }

  $('weekTabel').addEventListener('click', async (e) => {
    const tk = e.target.closest('button[data-tekort]');
    if (tk) {
      const p = W.personen.find((x) => x.sl === tk.closest('td').dataset.p);
      const r = await api({ actie: 'controleVerlofBoek', datum: van, wie: p.naam, uren: Number(tk.dataset.tekort), soort: 'Tekort uren', opm: 'Week ' + weekNr(van) });
      if (!r.ok) { toast(r.fout || 'Boeken lukte niet'); return; }
      V = null; toast(getal(Number(tk.dataset.tekort)) + ' u verlof geboekt voor ' + p.naam); laadWeek(van); return;
    }
    const knop = e.target.closest('button[data-akk]');
    if (knop) {
      const td = knop.closest('td'), p = W.personen.find((x) => x.sl === td.dataset.p), status = knop.dataset.akk;
      if (status === 'vraag' && !td.querySelector('textarea')) {
        td.insertAdjacentHTML('beforeend', '<textarea rows="2" placeholder="Wat moet er nagevraagd worden?"></textarea><button data-akk="vraag">Bewaar</button>');
        td.querySelector('textarea').focus(); return;
      }
      const opm = td.querySelector('textarea') ? td.querySelector('textarea').value.trim() : '';
      const r = await api({ actie: 'controleAkkoord', week: van, wie: p.naam, status: status, opm: opm });
      if (!r.ok) { toast(r.fout || 'Opslaan lukte niet'); return; }
      toast(status === 'akkoord' ? 'Week van ' + p.naam + ' akkoord' : status === 'vraag' ? 'Bewaard' : 'Teruggedraaid');
      laadWeek(van); return;
    }
    const td = e.target.closest('td.cel, td.naam');
    if (!td) return;
    toonDetail(td.dataset.p, td.dataset.d || '');
  });

  function balk(soort, a, b, tekst, titel) {
    if (a == null || b == null) return '';
    const L = 5 * 60, R = 20 * 60;
    const x = Math.max(0, (Math.max(a, L) - L) / (R - L) * 100), w = Math.max(0.8, (Math.min(b, R) - Math.max(a, L)) / (R - L) * 100);
    return '<div class="stuk ' + soort + '" style="left:' + x + '%;width:' + w + '%" title="' + esc(titel || tekst) + '">' + esc(tekst) + '</div>';
  }

  function toonDetail(sl, datum) {
    const p = W.personen.find((x) => x.sl === sl);
    if (!p) return;
    gekozen = { sl, datum };
    document.querySelectorAll('td.cel.gekozen').forEach((x) => x.classList.remove('gekozen'));
    const td = document.querySelector('td.cel[data-p="' + sl + '"][data-d="' + datum + '"]');
    if (td) td.classList.add('gekozen');
    const el = $('detail');
    el.hidden = false;
    if (!datum) { el.innerHTML = persoonHtml(p); return; }
    const D = p.dagen[datum];
    let h = '<button class="sluit" title="Sluiten">×</button><h2>' + esc(p.naam) + '</h2><div class="zacht">' + ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'][W.dagen.indexOf(datum)] + ' ' + kortDatum(datum) + '</div>';
    h += '<ul class="meldingen">' + (D.meldingen.length ? D.meldingen.map((m) => '<li class="' + m.niveau + '">' + esc(m.tekst) + '</li>').join('') : (D.toekomst ? '<li class="info">Deze dag is nog niet geweest.</li>' : '<li class="ok">Niets bijzonders gevonden.</li>')) + '</ul>';
    h += '<div class="cijfers"><div><b>' + getal(D.geschreven) + '</b><span>uur geschreven</span></div><div><b>' + (D.bus ? getal(Math.round(D.bus.uren * 4) / 4) : '–') + '</b><span>uur volgens bus</span></div>' +
      '<div><b>' + (D.verlofUren ? getal(D.verlofUren) : '–') + '</b><span>uur verlof</span></div><div><b>' + (D.bus ? getal(Math.round(D.bus.km)) : '–') + '</b><span>km gereden</span></div></div>';

    // tijdlijn 05:00 - 20:00
    let tl = '<div class="tijdlijn"><div class="baan" data-naam="Planning">' + D.plan.map((x) => balk('plan', min(x.start), min(x.eind), (x.nr || '') + ' ' + (x.klant || ''), x.start + '–' + x.eind + ' ' + x.klant + ' ' + x.adres)).join('') +
      D.verlof.map((x) => balk('verlof', min(x.start), min(x.eind), x.soort)).join('') + D.blok.map((x) => balk('plan', min(x.start), min(x.eind), x.soort)).join('') + '</div>';
    tl += '<div class="baan" data-naam="Bus">';
    D.ritten.forEach((r, i) => {
      tl += balk('rit', min(r.start), min(r.eind), '', r.start + '–' + r.eind + ' rijden: ' + r.van + ' → ' + r.naar);
      const volg = D.ritten[i + 1];
      if (volg) tl += balk('stil', min(r.eind), min(volg.start), r.naar.split(',')[0], r.eind + '–' + volg.start + ' stil bij ' + r.naar);
    });
    tl += '</div><div class="baan" data-naam="Uren">' + D.werkbonnen.map((w) => balk('uren', min(w.begin), min(w.eind), w.nr + ' ' + getal(w.uren) + 'u', 'Werkbon ' + w.nr + ' ' + w.klant)).join('') +
      D.uren.map((u) => balk('uren', min(u.van), min(u.tot), (u.soort === 'Klus' ? u.nr : u.soort) + ' ' + getal(u.uren) + 'u')).join('') + '</div>';
    tl += '<div class="schaal">' + [6, 8, 10, 12, 14, 16, 18].map((u) => '<span style="left:' + ((u * 60 - 300) / 900 * 100) + '%">' + u + ':00</span>').join('') + '</div></div>';
    h += '<h3>Tijdlijn</h3>' + tl;

    if (D.werkbonnen.length || D.uren.length) {
      h += '<h3>Geschreven uren</h3><table class="lijst"><tr><th>Wat</th><th>Tijd</th><th>Uren</th></tr>' +
        D.werkbonnen.map((w) => '<tr><td>Werkbon ' + esc(w.nr) + '<div class="klein">' + esc(w.klant) + (w.adres ? ', ' + esc(w.adres) : '') + '</div></td><td>' + esc(w.begin && w.eind ? w.begin + '–' + w.eind : '') + '</td><td>' + getal(w.uren) + '</td></tr>').join('') +
        D.uren.map((u) => '<tr><td>' + esc(u.soort === 'Klus' ? u.nr + ' ' + u.klant : u.soort) + (u.opm ? '<div class="klein">' + esc(u.opm) + '</div>' : '') + '</td><td>' + esc(u.van && u.tot ? u.van + '–' + u.tot : '') + '</td><td>' + getal(u.uren) + '</td></tr>').join('') + '</table>';
    }
    if (D.ritten.length) {
      h += '<h3>Ritten van de bus' + (D.meeMet ? ' van ' + esc(D.meeMet.naam) : '') + (D.ritten[0].kenteken ? ' (' + esc(D.ritten[0].kenteken) + ')' : '') + '</h3><table class="lijst"><tr><th>Tijd</th><th>Van → naar</th><th>Km</th></tr>' +
        D.ritten.map((r) => '<tr><td>' + esc(r.start + '–' + r.eind) + '</td><td>' + esc(r.van) + ' → <b>' + esc(r.naar) + '</b>' + (r.stil ? '<div class="klein">daarna ' + esc(uu(duur(r.stil))) + ' stil</div>' : '') + '</td><td>' + (r.km ? getal(r.km) : '') + '</td></tr>').join('') + '</table>';
      if (D.bus && D.bus.woonwerk) h += '<p class="klein">Woon-werkrit (' + uu(D.bus.woonwerk) + ') telt niet mee. Aanpassen bij Instellingen.</p>';
    }
    if (D.plan.length || D.blok.length || D.verlof.length) h += '<h3>Planning</h3><table class="lijst">' + D.plan.map((x) => '<tr><td>' + esc(x.start + '–' + x.eind) + '</td><td>' + esc(x.nr) + ' ' + esc(x.klant) + '<div class="klein">' + esc(x.adres) + '</div></td></tr>').join('') +
      D.verlof.concat(D.blok).map((x) => '<tr><td>' + esc(x.start + '–' + x.eind) + '</td><td>' + esc(x.soort) + '<div class="klein">' + (D.verlof.indexOf(x) >= 0 ? 'afwezig (Bouwmakers)' : 'notitie in de planning, telt niet als verlof') + '</div></td></tr>').join('') + '</table>';
    el.innerHTML = h;
  }

  function persoonHtml(p) {
    let h = '<button class="sluit" title="Sluiten">×</button><h2>' + esc(p.naam) + '</h2><div class="zacht">Week ' + weekNr(van) + '</div>';
    h += '<div class="cijfers"><div><b>' + getal(p.totaal) + '</b><span>uur geschreven</span></div><div><b>' + getal(p.verlofTot) + '</b><span>uur verlof</span></div><div><b>' +
      (p.contract && p.contract.week ? getal(p.contract.week) : '–') + '</b><span>contracturen</span></div><div><b>' + getal(Math.round(p.busTot * 4) / 4) + '</b><span>uur volgens bus</span></div></div>';
    const maanden = [...new Set([van.slice(0, 7), plus(van, 6).slice(0, 7)])];
    h += '<h3>Verlof per maand</h3><table class="lijst"><tr><th>Maand</th><th>Verlofkaart</th><th>Bouwmakers</th></tr>' + maanden.map((m) => {
      const kaart = p.contract ? p.contract.maand[Number(m.slice(5, 7))] : null;
      const bm = (W.verlofMaand || {})[m + '|' + p.bmId];
      return '<tr><td>' + MAANDEN[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4) + '</td><td>' + (kaart != null ? getal(kaart) + ' u' : '–') + '</td><td>' + (bm != null ? getal(bm) + ' u' : '–') + '</td></tr>';
    }).join('') + '</table><p class="klein">Verlofkaart = ingelezen Excel (Instellingen). Bouwmakers = verlof in de planning.</p>';
    if (p.contract && p.contract.recht) { const s = saldo(p.contract); h += '<p><b>Verlof nog over: ' + getal(s.over) + ' uur</b> <span class="klein">(recht ' + getal(p.contract.recht) + ', opgenomen ' + getal(s.opgenomen) + (p.contract.vakanties ? ', gepland ' + getal(p.contract.vakanties) : '') + ')</span></p>'; }
    if (p.thuis) h += '<p class="klein">Bus vertrekt meestal vanaf: ' + esc(p.thuis) + '</p>';
    const alle = W.dagen.map((d) => p.dagen[d]).filter((D) => D.meldingen.length);
    if (alle.length) h += '<h3>Punten deze week</h3><ul class="meldingen">' + alle.map((D) => D.meldingen.map((m) => '<li class="' + m.niveau + '"><b>' + DAGEN[W.dagen.indexOf(D.datum)] + '</b> ' + esc(m.tekst) + '</li>').join('')).join('') + '</ul>';
    return h;
  }
  $('detail').addEventListener('click', (e) => { if (e.target.closest('.sluit')) { $('detail').hidden = true; gekozen = null; document.querySelectorAll('td.cel.gekozen').forEach((x) => x.classList.remove('gekozen')); } });

  /* ---------- verlofkaart ---------- */
  // Jaar van de ingelezen kaart: zoals op de kaart. Latere jaren: de pagina maakt de kaart zelf.
  //   recht (vast te leggen per jaar, anders berekend) + over van vorig jaar
  //   - opgenomen: verlof uit de Bouwmakers-planning (geen ziek) + met de hand geboekt (bijv. tekort aan uren)
  //   - gepland: hetzelfde, maar na vandaag
  const TELT = (soort) => AFWEZIG.test(soort) && !/eventueel|ziek/i.test(soort) && !EIGEN.test(soort);
  let V = null, vJaar = 0, vGekozen = '';
  function saldo(c) {
    const opgenomen = Object.keys(c.maand || {}).reduce((s, k) => s + (Number(c.maand[k]) || 0), 0);
    return { opgenomen, over: (Number(c.recht) || 0) - opgenomen - (Number(c.vakanties) || 0) };
  }
  function berekendRecht(c) { // CAO: 4 weken wettelijk + 1 week bovenwettelijk; 38+2 geeft ADV 104 uur; plus ouderdom
    if (!c || !c.week) return 0;
    const basis = c.week === 40 ? 38 : c.week;
    return 5 * basis + (c.week === 40 ? 104 : 0) + (Number(c.ouderdom) || 0);
  }
  function kaartVan(jaar) {
    const kj = (V.contract.find((c) => c.jaar) || {}).jaar || 0;
    const per = {}, namen = [];
    // Geen verlofkaart voor de zzp'ers en voor Nathan (eigenaar), op verzoek van Nathan.
    const voeg = (naam) => { const sl = voornaam(naam); if (!sl || NIET_TONEN.test(sl) || sl === 'nathan') return null; if (!per[sl]) { per[sl] = { sl, naam: String(naam).trim(), maand: {}, regels: [] }; namen.push(per[sl]); } return per[sl]; };
    const bijBm = {};
    leerDubbel(V.medewerkers.map((m) => m.naam).concat(V.contract.map((c) => c.wie)));
    V.medewerkers.forEach((m) => { const p = voeg(m.naam); if (p && m.bmId) { bijBm[m.bmId] = p; p.bmId = m.bmId; } });
    (V.teams || []).forEach((t) => { if (t.team && t.team !== 'ZZP' && t.team !== 'Inhuur') { const p = voeg(t.wie); if (p && !p.bmId) { p.bmId = t.mwId; bijBm[t.mwId] = p; } } });
    V.contract.forEach((c) => { const p = voeg(c.wie); if (p) p.c = c; });
    namen.forEach((p) => { if (!p.c) p.c = null; });
    if (jaar <= kj) {
      namen.forEach((p) => {
        const c = p.c || {}; const s = saldo(c);
        Object.assign(p, { kaart: true, week: c.week || 0, vorig: c.vorig || 0, recht: (c.recht || 0) - (c.vorig || 0), opgenomen: s.opgenomen, gepland: c.vakanties || 0, over: s.over, maand: Object.assign({}, c.maand || {}) });
      });
      // Wat na het inlezen op de pagina is geboekt (bijv. tekort aan uren) komt er nog bij
      V.boekingen.forEach((b) => {
        if (String(b.datum).slice(0, 4) !== String(jaar)) return;
        const p = per[voornaam(b.wie)]; if (!p || !p.c) return;
        const m = Number(b.datum.slice(5, 7)); p.maand[m] = (p.maand[m] || 0) + b.uren; p.opgenomen += b.uren; p.over -= b.uren;
      });
      telAanvragen(jaar, per, false);
      return { jaar, kaartJaar: kj, rijen: namen.filter((p) => p.c) };
    }
    const vorige = kj && jaar - 1 >= kj ? kaartVan(jaar - 1) : { rijen: [] }, overVan = {}; // zonder kaart geen beginstand
    vorige.rijen.forEach((p) => { overVan[p.sl] = p.over; });
    namen.forEach((p) => {
      p.week = (p.c && p.c.week) || 0;
      const vast = V.recht.find((r) => r.jaar === jaar && voornaam(r.wie) === p.sl);
      p.rechtVast = !!vast; p.recht = vast ? vast.recht : berekendRecht(p.c);
      p.vorig = overVan[p.sl] || 0; p.opgenomen = 0; p.gepland = 0; p.regels = [];
    });
    const plek = (wie, mwId) => (mwId && bijBm[mwId]) || per[voornaam(wie)];
    V.verlof.forEach((v) => {
      if (String(v.datum).slice(0, 4) !== String(jaar) || !TELT(v.soort)) return;
      const p = plek(v.wie, v.mwId); if (p) p.regels.push({ datum: v.datum, uren: verlofUren(v), soort: v.soort, bron: 'planning' });
    });
    V.boekingen.forEach((b) => {
      if (String(b.datum).slice(0, 4) !== String(jaar)) return;
      const p = plek(b.wie); if (p) p.regels.push({ datum: b.datum, uren: b.uren, soort: b.soort, bron: 'boeking', id: b.id, opm: b.opm, door: b.door });
    });
    telAanvragen(jaar, per, true);
    namen.forEach((p) => {
      p.regels.sort((a, b) => a.datum.localeCompare(b.datum));
      p.regels.forEach((r) => { const m = Number(r.datum.slice(5, 7)); p.maand[m] = (p.maand[m] || 0) + r.uren; if (r.datum > V.vandaag) p.gepland += r.uren; else p.opgenomen += r.uren; });
      p.over = p.vorig + p.recht - p.opgenomen - p.gepland;
    });
    return { jaar, kaartJaar: kj, rijen: namen.filter((p) => p.c || p.regels.length) };
  }
  // Goedgekeurde verlofaanvragen uit de app die nog niet in de planning staan, tellen als gepland
  // (zelfde regel als verlofSaldo_ in Verlof.gs). Staat het in de planning, dan telt de planning.
  function telAanvragen(jaar, per, alsRegel) {
    (V.aanvragen || []).forEach((a) => {
      if (a.status !== 'goedgekeurd' || EIGEN.test(a.soort) || a.inPlanning || a.tot < V.vandaag || String(a.van).slice(0, 4) !== String(jaar)) return;
      const p = per[voornaam(a.wie)]; if (!p) return;
      if (alsRegel) p.regels.push({ datum: a.van, uren: a.uren, soort: a.soort + ' (aanvraag, nog niet in planning)', bron: 'aanvraag', opm: a.opm, door: a.door });
      else if (p.c) { p.gepland += a.uren; p.over -= a.uren; }
    });
  }
  function aanvraagHtml() {
    const lijst = V.aanvragen || [];
    const open = lijst.filter((a) => a.status === 'aangevraagd');
    const nogPlannen = lijst.filter((a) => a.status === 'goedgekeurd' && !a.inPlanning && a.tot >= V.vandaag);
    const periode = (a) => esc(kortDatum(a.van)) + (a.tot !== a.van ? ' t/m ' + esc(kortDatum(a.tot)) : '');
    const ziek = lijst.filter((a) => a.status === 'ziek');
    const nieuwZiek = ziek.filter((a) => !a.door).length;
    let h = '';
    // Ziek melden door kantoor (na een telefoontje) en beter melden. Telt als ziek, niet van het verlof af.
    const namen = [];
    const zie = {};
    V.medewerkers.concat(V.contract.map((c) => ({ naam: c.wie })), (V.teams || []).filter((t) => t.team && t.team !== 'ZZP' && t.team !== 'Inhuur').map((t) => ({ naam: t.wie }))).forEach((m) => {
      const sl = voornaam(m.naam); if (!sl || zie[sl] || NIET_TONEN.test(sl)) return; zie[sl] = 1; namen.push(String(m.naam).trim());
    });
    namen.sort((x, y) => x.localeCompare(y));
    h += '<div class="aanvragen ziek"><h3>Ziek gemeld' + (nieuwZiek ? ' <span class="teller">' + nieuwZiek + '</span>' : '') + '</h3>';
    h += ziek.length ? '<table class="lijst">' +
      ziek.map((a) => '<tr><td><b>' + esc(a.wie) + '</b></td><td>sinds ' + esc(kortDatum(a.van)) + '</td><td>' + esc(a.opm || '') + '</td>' +
        '<td class="klein">' + (a.door ? (a.reden === 'Gebeld naar kantoor' ? 'Gemeld door ' : 'Gezien door ') + esc(String(a.door).split(' ')[0]) : '<button class="hoofd" data-besluit="gezien" data-id="' + esc(a.id) + '">Gezien</button>') + '</td>' +
        '<td class="acties">Weer aan het werk op <input type="date" data-weer="' + esc(a.id) + '" value="' + esc(V.vandaag) + '"> <button data-beter="' + esc(a.id) + '">Beter melden</button> <button data-ziekweg="' + esc(a.id) + '" title="Per ongeluk ziek gemeld? Haalt de ziekmelding weg.">Terugdraaien</button></td></tr>').join('') + '</table>'
      : '<p class="zacht">Niemand ziek gemeld.</p>';
    h += '<div class="ziekform"><b>Ziek melden</b> <select id="zkWie"><option value="">Collega…</option>' + namen.map((n) => '<option>' + esc(n) + '</option>').join('') + '</select>' +
      ' eerste ziektedag <input type="date" id="zkVan" value="' + esc(V.vandaag) + '"> <input id="zkOpm" placeholder="Opmerking (mag leeg)"> <button class="hoofd" id="zkKnop">Ziek melden</button></div></div>';
    h += '<div class="aanvragen"><h3>Verlofaanvragen uit de app' + (open.length ? ' <span class="teller">' + open.length + '</span>' : '') + '</h3>';
    if (!open.length && !nogPlannen.length) return h + '<p class="zacht">Geen open aanvragen.</p></div>';
    h += '<table class="lijst">' + open.map((a) => '<tr><td><b>' + esc(a.wie) + '</b></td><td>' + periode(a) + '</td><td>' + getal(a.uren) + ' u</td><td>' + esc(a.soort) + (a.opm ? '<div class="klein">' + esc(a.opm) + '</div>' : '') + '</td>' +
      '<td class="acties"><input class="reden" data-reden="' + esc(a.id) + '" placeholder="Reden (mag leeg)"> <button class="hoofd" data-besluit="goedgekeurd" data-id="' + esc(a.id) + '">Goedkeuren</button> <button data-besluit="afgewezen" data-id="' + esc(a.id) + '">Afwijzen</button></td></tr>').join('') +
      nogPlannen.map((a) => '<tr class="gepland"><td><b>' + esc(a.wie) + '</b></td><td>' + periode(a) + '</td><td>' + getal(a.uren) + ' u</td><td>' + esc(a.soort) + '</td><td class="klein">Goedgekeurd door ' + esc(String(a.door).split(' ')[0]) + '. Nog in de Bouwmakers-planning zetten.</td></tr>').join('') + '</table></div>';
    return h;
  }
  async function laadVerlof() {
    if (W && W.afdeling) { // afdelingshoofd: alleen de ziekmeldingen van de eigen afdeling
      const z = await api({ actie: 'verlofControleLijst' });
      if (!z.ok) { toast(z.fout || 'Laden lukte niet'); return false; }
      V = { afdeling: W.afdeling, vandaag: W.vandaag, aanvragen: z.aanvragen || [], medewerkers: W.personen.map((p) => ({ naam: p.naam })), contract: [], teams: [] };
      return true;
    }
    const r = await api({ actie: 'controleVerlofAlles' });
    if (!r.ok) { toast(r.fout || 'Laden lukte niet'); return false; }
    V = r; return true;
  }
  $('knopZiek').onclick = async () => {
    if (!(await laadVerlof())) return;
    tekenVerlof(); scherm('Verlof');
  };
  $('knopVerlof').onclick = async () => {
    if (!V && !(await laadVerlof())) return;
    if (!vJaar) vJaar = Number(V.vandaag.slice(0, 4));
    tekenVerlof(); scherm('Verlof');
  };
  $('verlofTerug').onclick = () => { planOpen = false; if (W && !W.opnieuw) { scherm('Week'); tekenWeek(); } else laadWeek(van || maandag(new Date())); };
  $('schermVerlof').addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-jaar]')) { vJaar += Number(t.closest('[data-jaar]').dataset.jaar); vGekozen = ''; tekenVerlof(); return; }
    const rij = t.closest('tr[data-sl]');
    if (rij && !t.closest('input,button')) { vGekozen = vGekozen === rij.dataset.sl ? '' : rij.dataset.sl; tekenVerlof(); return; }
    if (t.dataset.besluit) {
      const inv = document.querySelector('[data-reden="' + t.dataset.id + '"]');
      const r = await api({ actie: 'verlofControleBesluit', id: t.dataset.id, besluit: t.dataset.besluit, reden: inv ? inv.value : '' });
      if (!r.ok) { toast(r.fout || 'Opslaan lukte niet'); return; }
      toast(t.dataset.besluit === 'goedgekeurd' ? 'Goedgekeurd. Zet het nog in de Bouwmakers-planning.' : t.dataset.besluit === 'gezien' ? 'Genoteerd als gezien' : 'Afgewezen');
      await laadVerlof(); tekenVerlof(); return;
    }
    if (t.id === 'zkKnop') {
      if (!$('zkWie').value) { toast('Kies een collega'); return; }
      const r = await api({ actie: 'verlofControleZiek', wie: $('zkWie').value, van: $('zkVan').value, opm: $('zkOpm').value });
      if (!r.ok) { toast(r.fout || 'Opslaan lukte niet'); return; }
      toast('Ziek gemeld'); if (W) W.opnieuw = true; await laadVerlof(); tekenVerlof(); return;
    }
    if (t.dataset.ziekweg) {
      const r = await api({ actie: 'verlofControleZiekWeg', id: t.dataset.ziekweg });
      if (!r.ok) { toast(r.fout || 'Terugdraaien lukte niet'); return; }
      toast('Ziekmelding teruggedraaid'); if (W) W.opnieuw = true; await laadVerlof(); tekenVerlof(); return;
    }
    if (t.dataset.beter) {
      const inv = document.querySelector('[data-weer="' + t.dataset.beter + '"]');
      const r = await api({ actie: 'verlofControleBeter', id: t.dataset.beter, weer: inv ? inv.value : '' });
      if (!r.ok) { toast(r.fout || 'Opslaan lukte niet'); return; }
      toast('Beter gemeld'); if (W) W.opnieuw = true; await laadVerlof(); tekenVerlof(); return;
    }
    if (t.id === 'vbBoek') {
      const r = await api({ actie: 'controleVerlofBoek', wie: t.dataset.wie, datum: $('vbDatum').value, uren: Number(String($('vbUren').value).replace(',', '.')), soort: $('vbSoort').value, opm: $('vbOpm').value });
      if (!r.ok) { toast(r.fout || 'Boeken lukte niet'); return; }
      toast('Geboekt'); await laadVerlof(); tekenVerlof(); return;
    }
    if (t.dataset.weg) {
      const r = await api({ actie: 'controleVerlofBoek', weg: t.dataset.weg });
      if (!r.ok) { toast(r.fout || 'Weghalen lukte niet'); return; }
      toast('Weggehaald'); await laadVerlof(); tekenVerlof(); return;
    }
    if (t.id === 'vbRecht') {
      const r = await api({ actie: 'controleRecht', jaar: vJaar, wie: t.dataset.wie, recht: Number(String($('vbRechtUren').value).replace(',', '.')) });
      if (!r.ok) { toast(r.fout || 'Bewaren lukte niet'); return; }
      toast('Recht bewaard'); await laadVerlof(); tekenVerlof();
    }
  });
  function tekenVerlof() {
    $('verlofKopTitel').textContent = V.afdeling ? 'Verlof en ziek · ' + V.afdeling : 'Verlof per collega';
    if (V.afdeling) { $('verlofLijst').innerHTML = aanvraagHtml(); return; }
    const k = kaartVan(vJaar), kaart = vJaar <= k.kaartJaar;
    const bijgewerkt = V.contract.reduce((m, c) => (c.bijgewerkt > m ? c.bijgewerkt : m), '');
    let h = aanvraagHtml() + '<div class="jaarnav"><button data-jaar="-1">‹</button><b>' + vJaar + '</b><button data-jaar="1">›</button></div>';
    if (!k.kaartJaar) h += '<p>Lees eerst één keer de verlofkaart in (Instellingen). Die is het beginpunt; daarna maakt de pagina de kaart zelf.</p>';
    else if (kaart) h += '<p class="zacht">' + (vJaar < k.kaartJaar ? 'Geen gegevens van ' + vJaar + '.' : 'Ingelezen verlofkaart ' + vJaar + (bijgewerkt ? ' (' + esc(bijgewerkt.slice(8, 10) + '-' + bijgewerkt.slice(5, 7)) + ')' : '') + '. Nog over = recht min opgenomen min geplande vakanties.') + '</p>';
    else h += '<p class="zacht">Deze kaart maakt de pagina zelf: verlof uit de Bouwmakers-planning (zonder ziek) en wat hier met de hand is geboekt. Klik op een naam voor de dagen, om iets bij te boeken of het recht aan te passen.</p>';
    tekenAfdKeus(V.teams);
    const rijen = vJaar < k.kaartJaar ? [] : k.rijen.filter((p) => afdTelt(afdelingVan(V.teams, p.sl, p.bmId))).sort((a, b) => a.naam.localeCompare(b.naam));
    if (rijen.length) {
      h += '<table class="verlof"><thead><tr><th>Collega</th><th>Uren/week</th><th>Over van ' + (vJaar - 1) + '</th><th>Recht ' + vJaar + '</th><th>Opgenomen</th><th>' + (kaart ? 'Vakanties gepland' : 'Gepland') + '</th><th>Nog over</th><th>In dagen</th>' +
        MAANDEN.map((m) => '<th class="mnd">' + m + '</th>').join('') + '</tr></thead><tbody>';
      rijen.forEach((p) => {
        const dag = p.week ? p.week / 5 : 8, klasse = p.over < 0 ? 'fout' : p.over < 2 * dag ? 'let' : '';
        h += '<tr data-sl="' + p.sl + '" class="' + (kaart ? '' : 'klik') + (vGekozen === p.sl ? ' open' : '') + '"><td class="nm">' + esc(p.naam) + '</td><td>' + (p.week ? getal(p.week) : '?') + '</td><td>' + getal(p.vorig) + '</td><td>' + getal(p.recht) + (!kaart && !p.rechtVast ? '<span class="klein"> ber.</span>' : '') + '</td><td>' + getal(p.opgenomen) + '</td><td>' + (p.gepland ? getal(p.gepland) : '') +
          '</td><td class="over ' + klasse + '"><b>' + getal(p.over) + ' u</b></td><td>' + getal(Math.round(p.over / dag * 10) / 10) + '</td>' +
          MAANDEN.map((m, i) => '<td class="mnd">' + (p.maand[i + 1] ? getal(p.maand[i + 1]) : '') + '</td>').join('') + '</tr>';
        if (!kaart && vGekozen === p.sl) h += '<tr class="uitklap"><td colspan="20">' + verlofDetail(p) + '</td></tr>';
      });
      h += '</tbody></table>';
    }
    $('verlofLijst').innerHTML = h;
  }
  function verlofDetail(p) {
    let h = '<div class="vdetail"><div><h3>Verlofdagen ' + vJaar + '</h3>';
    h += p.regels.length ? '<table class="lijst"><tr><th>Datum</th><th>Uren</th><th>Wat</th><th></th></tr>' + p.regels.map((r) => '<tr><td>' + esc(kortDatum(r.datum)) + (r.datum > V.vandaag ? ' <span class="klein">(gepland)</span>' : '') + '</td><td>' + getal(r.uren) + '</td><td>' + esc(r.soort) +
      '<div class="klein">' + (r.bron === 'planning' ? 'uit de planning' : r.bron === 'aanvraag' ? 'aanvraag uit de app, goedgekeurd door ' + esc(String(r.door).split(' ')[0]) : 'geboekt door ' + esc(String(r.door).split(' ')[0]) + (r.opm ? ': ' + esc(r.opm) : '')) + '</div></td><td>' + (r.id ? '<button data-weg="' + esc(r.id) + '">Weghalen</button>' : '') + '</td></tr>').join('') + '</table>' : '<p class="zacht">Nog geen verlof.</p>';
    h += '</div><div><h3>Verlof bijboeken</h3><p class="klein">Voor verlof dat niet in de planning staat. Min-uren mag ook, om iets terug te geven.</p>' +
      '<label>Datum <input id="vbDatum" type="date" value="' + esc(V.vandaag.slice(0, 4) === String(vJaar) ? V.vandaag : vJaar + '-01-01') + '"></label> <label>Uren <input id="vbUren" type="number" step="0.25" value="8"></label> ' +
      '<label>Soort <select id="vbSoort"><option>Vakantie</option><option>Vrij</option><option>ADV</option><option>Bijzonder verlof</option><option>Tekort uren</option><option>Correctie</option></select></label>' +
      '<label class="breed">Opmerking <input id="vbOpm"></label><button id="vbBoek" class="hoofd" data-wie="' + esc(p.naam) + '">Boeken</button>' +
      '<h3>Recht ' + vJaar + '</h3><p class="klein">Berekend volgens de CAO: ' + getal(berekendRecht(p.c)) + ' uur' + (p.c && p.c.ouderdom ? ' (met ' + getal(p.c.ouderdom) + ' u ouderdom)' : '') + '. Anders? Vul het hier in.</p>' +
      '<label>Uren <input id="vbRechtUren" type="number" step="0.25" value="' + esc(p.recht) + '"></label> <button id="vbRecht" data-wie="' + esc(p.naam) + '">Bewaar recht</button></div></div>';
    return h;
  }

  /* ---------- instellingen ---------- */
  $('knopInstel').onclick = () => {
    $('iMarge').value = IN.marge; $('iPauze').value = IN.pauze; $('iPauzeVanaf').value = IN.pauzeVanaf; $('iWoonwerk').checked = IN.woonwerk;
    $('kaartUitkomst').innerHTML = ''; $('iKaart').value = '';
    scherm('Instel');
  };
  $('iSluit').onclick = () => {
    IN.marge = Math.max(5, Number($('iMarge').value) || STD.marge);
    IN.pauze = Math.max(0, Number($('iPauze').value) || 0);
    IN.pauzeVanaf = Math.max(0, Number(String($('iPauzeVanaf').value).replace(',', '.')) || 0);
    IN.woonwerk = $('iWoonwerk').checked;
    bewaarIn();
    if (W && herlaad) { herlaad = false; laadWeek(van); } else if (W) { reken(); scherm('Week'); tekenWeek(); if (gekozen) toonDetail(gekozen.sl, gekozen.datum); } else laadWeek(maandag(new Date()));
  };

  let kaartRegels = null, herlaad = false;
  $('iKaart').onchange = async () => {
    const f = $('iKaart').files[0];
    if (!f) return;
    try {
      const bladen = await leesXlsx(await f.arrayBuffer());
      kaartRegels = verlofkaart(bladen, (W && W.medewerkers) || []);
      if (!kaartRegels.length) { $('kaartUitkomst').innerHTML = '<p class="fout">Geen verlofkaart gevonden in dit bestand (zocht een kolom "Naam" met de maanden jan t/m dec).</p>'; return; }
      $('kaartUitkomst').innerHTML = '<table class="kaartlijst"><tr><th>Naam</th><th>Uren/week</th><th>Recht</th><th>Opgenomen</th><th>Nog over</th></tr>' +
        kaartRegels.map((r) => { const s = saldo(r); return '<tr><td>' + esc(r.wie) + '</td><td>' + getal(r.week) + '</td><td>' + getal(r.recht) + '</td><td>' + getal(s.opgenomen) + '</td><td>' + getal(s.over) + '</td></tr>'; }).join('') +
        '</table><div class="knoppen"><button id="kaartBewaar" class="hoofd">Deze ' + kaartRegels.length + ' bewaren</button></div>';
      $('kaartBewaar').onclick = async () => {
        const r = await api({ actie: 'controleContract', regels: kaartRegels });
        if (!r.ok) { toast(r.fout || 'Bewaren lukte niet'); return; }
        toast(r.aantal + ' medewerkers bewaard'); $('kaartUitkomst').innerHTML = '<p>Bewaard. Klik op Klaar.</p>';
        herlaad = true; V = null;
      };
    } catch (e) { $('kaartUitkomst').innerHTML = '<p class="fout">Kon het bestand niet lezen: ' + esc(e.message) + '</p>'; }
  };

  // Zoekt in elk tabblad een rij met "Naam" en daaronder/ernaast de maanden. Kiest het tabblad met de meeste bekende medewerkers.
  function verlofkaart(bladen, medewerkers) {
    const bekend = new Set(medewerkers.map((m) => voornaam(m.naam)));
    const MND = { jan: 1, feb: 2, mrt: 3, maart: 3, apr: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7, aug: 8, sep: 9, sept: 9, okt: 10, nov: 11, dec: 12 };
    let beste = [], besteScore = -1;
    bladen.forEach((b) => {
      const g = b.rijen;
      for (let r = 0; r < Math.min(g.length, 15); r++) {
        if (norm((g[r] || [])[0]) !== 'naam') continue;
        const kol = {};
        [r, r + 1].forEach((rr) => (g[rr] || []).forEach((c, j) => { const m = MND[norm(c)]; if (m && !kol[m] && j > 1) kol[m] = j; }));
        if (Object.keys(kol).length < 10) continue;
        // Overige kolommen: vorig jaar (kop is een jaartal), recht ("totaal" voor de maanden), geplande vakanties
        let kVorig = -1, jaar = 0, kRecht = -1, kVak = -1, kOud = -1;
        (g[r] || []).forEach((c, j) => { if (kVorig < 0 && /^20\d\d$/.test(String(c).trim()) && j < kol[1]) { kVorig = j; jaar = Number(c) + 1; } });
        (g[r + 1] || []).forEach((c, j) => {
          const t = norm(c);
          if (kRecht < 0 && t === 'totaal' && j < kol[1]) kRecht = j;
          if (kOud < 0 && /^ouderdom/.test(t) && j < kol[1]) kOud = j;
          if (kVak < 0 && /^vakantie/.test(t) && j > kol[12]) kVak = j;
        });
        const num = (rij, j) => { if (j < 0) return 0; const v = Number(String(rij[j] == null ? '' : rij[j]).replace(',', '.')); return isFinite(v) ? v : 0; };
        const regels = [];
        for (let rr = r + 1; rr < g.length; rr++) {
          const naam = String((g[rr] || [])[0] || '').trim();
          if (!naam) { if (regels.length) break; continue; }
          const ct = String((g[rr] || [])[1] == null ? '' : g[rr][1]);
          const week = (ct.match(/\d+(?:[.,]\d+)?/g) || []).reduce((s, x) => s + Number(x.replace(',', '.')), 0);
          if (!week || /^\d/.test(naam)) continue;
          const maand = {};
          for (let m = 1; m <= 12; m++) { const v = Number(String((g[rr] || [])[kol[m]] == null ? '' : g[rr][kol[m]]).replace(',', '.')); maand[m] = isFinite(v) ? v : 0; }
          regels.push({ wie: naam, week: week, maand: maand, recht: num(g[rr], kRecht), vorig: num(g[rr], kVorig), vakanties: num(g[rr], kVak), jaar: jaar, ouderdom: num(g[rr], kOud) });
        }
        const score = regels.filter((x) => bekend.has(voornaam(x.wie))).length * 100 + regels.length;
        if (score > besteScore) { besteScore = score; beste = regels; }
      }
    });
    return beste;
  }

  /* ---------- klein xlsx-leesprogramma (zonder extra bibliotheek) ---------- */
  async function leesXlsx(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('geen Excel-bestand (.xlsx)');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const bestanden = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const methode = dv.getUint16(p + 10, true), grootte = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lok = dv.getUint32(p + 42, true);
      const naam = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      bestanden[naam] = { methode, grootte, lok };
      p += 46 + nl + xl + cl;
    }
    const lees = async (naam) => {
      const b = bestanden[naam];
      if (!b) return '';
      const start = b.lok + 30 + dv.getUint16(b.lok + 26, true) + dv.getUint16(b.lok + 28, true);
      const data = u8.subarray(start, start + b.grootte);
      if (b.methode === 0) return new TextDecoder().decode(data);
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(s).text();
    };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const strings = [];
    const ss = await lees('xl/sharedStrings.xml');
    if (ss) [...xml(ss).getElementsByTagName('si')].forEach((si) => strings.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join('')));
    const rels = {};
    [...xml(await lees('xl/_rels/workbook.xml.rels')).getElementsByTagName('Relationship')].forEach((r) => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const uit = [];
    for (const s of [...xml(await lees('xl/workbook.xml')).getElementsByTagName('sheet')]) {
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let doel = rels[rid] || '';
      doel = doel.replace(/^\/?xl\//, '').replace(/^\//, '');
      const blad = xml(await lees('xl/' + doel));
      const rijen = [];
      [...blad.getElementsByTagName('row')].forEach((row) => {
        const ri = Number(row.getAttribute('r')) - 1, rij = [];
        [...row.getElementsByTagName('c')].forEach((c) => {
          const ref = c.getAttribute('r') || '', letters = ref.replace(/\d+/g, '');
          let col = 0; for (const ch of letters) col = col * 26 + ch.charCodeAt(0) - 64;
          const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0];
          let w = v ? v.textContent : '';
          if (t === 's') w = strings[Number(w)] || '';
          else if (t === 'inlineStr') w = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
          else if (t !== 'str' && w !== '' && !isNaN(Number(w))) w = Number(w);
          rij[col - 1] = w;
        });
        rijen[ri] = rij;
      });
      uit.push({ naam: s.getAttribute('name'), rijen: Array.from(rijen, (r) => r || []) });
    }
    return uit;
  }

  /* ---------- planning maken ----------
   * Per collega per dag de klussen uit de Bouwmakers-planning, met wat hier nieuw gepland is erover heen.
   * Nieuw / wijzigen / weghalen komt in het tabblad "Planning maken" en gaat via de iMac-sync naar Bouwmakers. */
  let planOpen = false, WO = null, planKeus = null;
  const planSleutel = (x) => [x.datum, x.start, x.mwId, x.wo].join('|');
  async function laadWerkorders() {
    if (WO) return WO;
    const r = await api({ actie: 'controlePlanWerkorders' });
    WO = r.ok ? r.werkorders || [] : [];
    return WO;
  }
  const woTekst = (w) => [w.nr, w.klant, [w.adres, w.plaats].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  function planCel(p, d) {
    const bm = p.bmId ? String(p.bmId) : '';
    const vanMij = (x) => (bm && String(x.mwId) === bm) || voornaam(x.wie) === p.sl;
    const wacht = (W.planMaken || []).filter((x) => (x.status === 'nieuw' || x.status === 'fout') && vanMij(x));
    const geraakt = {};
    wacht.forEach((x) => { if (x.oud && x.soort !== 'nieuw') geraakt[planSleutel(x.oud)] = x; });
    let h = '';
    p.dagen[d].plan.slice().sort((a, b) => (min(a.start) || 0) - (min(b.start) || 0)).forEach((x) => {
      const g = geraakt[planSleutel(Object.assign({ mwId: x.mwId || bm }, x))];
      h += '<div class="pl' + (g ? ' geraakt' : '') + '" data-plbestaand="' + esc(JSON.stringify({ datum: d, start: x.start, eind: x.eind, mwId: x.mwId || bm, wo: x.wo || '', nr: x.nr, klant: x.klant })) + '">' +
        '<b>' + esc(x.start) + '–' + esc(x.eind) + '</b> ' + esc(x.nr || '') + '<div class="klein">' + esc(x.klant || x.oms || '') + '</div>' +
        (g ? '<div class="klein wacht">' + (g.soort === 'weg' ? 'wordt weggehaald' : 'wordt aangepast') + ' (wacht op sync)</div>' : '') + '</div>';
    });
    wacht.filter((x) => x.soort !== 'weg' && x.datum === d).forEach((x) => {
      h += '<div class="pl nieuw' + (x.status === 'fout' ? ' fout' : '') + '" data-plwacht="' + esc(x.id) + '"><b>' + esc(x.start) + '–' + esc(x.eind) + '</b> ' + esc(x.nr) +
        '<div class="klein">' + esc(x.klant) + '</div><div class="klein wacht">' + (x.status === 'fout' ? 'Lukte niet: ' + esc(x.melding) : 'nieuw, wacht op sync') + '</div></div>';
    });
    return h + '<button class="plplus" data-plnieuw="' + esc(p.sl) + '|' + d + '" title="Inplannen">+</button>';
  }
  function tekenPlan() {
    $('weekTitel').textContent = 'Week ' + weekNr(van) + ' · ' + kortDatum(van) + ' – ' + kortDatum(plus(van, 6));
    tekenAfdKeus(W.teams);
    const dagen = W.dagen.slice(0, 5);
    let h = '<thead><tr><th>Medewerker</th>' + dagen.map((d) => '<th class="dag' + (d === W.vandaag ? ' vandaag' : '') + '">' + DAGEN[W.dagen.indexOf(d)] + ' ' + kortDatum(d) + '</th>').join('') + '</tr></thead><tbody>';
    W.personen.forEach((p) => {
      if (!afdTelt(p.afd)) return;
      h += '<tr><td class="naam">' + esc(p.naam) + '<div class="klein">' + esc(p.afd || '') + (p.bmId ? '' : ' · geen Bouwmakers-nr') + '</div></td>' +
        dagen.map((d) => '<td class="plcel">' + planCel(p, d) + '</td>').join('') + '</tr>';
    });
    $('planTabel').innerHTML = h + '</tbody>';
    tekenPlanForm();
  }
  function tekenPlanForm() {
    const f = $('planForm');
    if (!planKeus) { f.hidden = true; return; }
    const k = planKeus, p = W.personen.find((x) => x.sl === k.sl);
    const lijst = (WO || []).map((w) => '<option value="' + esc(woTekst(w)) + '"></option>').join('');
    const huidig = k.wo ? (WO || []).find((w) => String(w.id) === String(k.wo)) : null;
    f.hidden = false;
    f.innerHTML = '<h3>' + (k.soort === 'nieuw' ? 'Inplannen' : k.soort === 'wacht' ? 'Nog niet in Bouwmakers' : 'Planning aanpassen') + ': ' + esc(p ? p.naam : '') + '</h3>' +
      (k.soort === 'wacht' ? '<p class="klein">' + esc(k.start + '–' + k.eind + ' ' + (k.nr || '') + ' ' + (k.klant || '')) + '</p><div class="knoppen"><button id="plIntrek">Intrekken</button><button id="plSluit">Sluiten</button></div>'
        : '<label>Dag <input type="date" id="plDatum" value="' + esc(k.datum) + '"></label>' +
        '<label>Van <input type="time" id="plStart" step="900" value="' + esc(k.start || '07:30') + '"></label>' +
        '<label>Tot <input type="time" id="plEind" step="900" value="' + esc(k.eind || '16:00') + '"></label>' +
        '<label class="breed">Werkorder <input id="plWo" list="plWoLijst" placeholder="Zoek op nummer, klant of adres" value="' + esc(huidig ? woTekst(huidig) : (k.nr ? k.nr + (k.klant ? ' · ' + k.klant : '') : '')) + '"><datalist id="plWoLijst">' + lijst + '</datalist></label>' +
        '<label class="breed">Opmerking <input id="plOpm" placeholder="Mag leeg"></label>' +
        '<div class="knoppen"><button class="hoofd" id="plBewaar">' + (k.soort === 'nieuw' ? 'Inplannen' : 'Aanpassen') + '</button>' + (k.soort === 'wijzig' ? '<button id="plWeg">Weghalen</button>' : '') + '<button id="plSluit">Annuleren</button></div>' +
        '<p class="klein zacht">Gaat bij de volgende sync van de iMac naar de Bouwmakers-planning.</p>');
  }
  $('knopPlan').onclick = async () => {
    planOpen = true; planKeus = null;
    if (!W) { await laadWeek(van || maandag(new Date())); return; }
    scherm('Plan'); tekenPlan();
    await laadWerkorders();
  };
  $('planTerug').onclick = () => { planOpen = false; planKeus = null; scherm('Week'); tekenWeek(); };
  $('schermPlan').addEventListener('click', async (e) => {
    const t = e.target;
    const plusKnop = t.closest('[data-plnieuw]'), best = t.closest('[data-plbestaand]'), wacht = t.closest('[data-plwacht]');
    if (plusKnop) { const [sl, d] = plusKnop.dataset.plnieuw.split('|'); planKeus = { soort: 'nieuw', sl, datum: d }; await laadWerkorders(); tekenPlanForm(); return; }
    if (best) {
      const x = JSON.parse(best.dataset.plbestaand), p = W.personen.find((q) => (q.bmId && String(q.bmId) === String(x.mwId)) || false) || W.personen.find((q) => q.dagen[x.datum] && q.dagen[x.datum].plan.some((y) => y.start === x.start && y.nr === x.nr));
      planKeus = Object.assign({ soort: 'wijzig', sl: p ? p.sl : '', oud: x }, x); await laadWerkorders(); tekenPlanForm(); return;
    }
    if (wacht) { const x = (W.planMaken || []).find((y) => y.id === wacht.dataset.plwacht); const p = W.personen.find((q) => (q.bmId && String(q.bmId) === String(x.mwId)) || voornaam(x.wie) === q.sl); planKeus = Object.assign({}, x, { soort: 'wacht', sl: p ? p.sl : '' }); tekenPlanForm(); return; }
    if (t.id === 'plSluit') { planKeus = null; tekenPlanForm(); return; }
    if (t.id === 'plIntrek') {
      const r = await api({ actie: 'controlePlanIntrekken', id: planKeus.id });
      if (!r.ok) { toast(r.fout || 'Intrekken lukte niet'); return; }
      toast('Ingetrokken'); planKeus = null; laadWeek(van); return;
    }
    if (t.id === 'plBewaar' || t.id === 'plWeg') {
      const k = planKeus, p = W.personen.find((x) => x.sl === k.sl);
      if (!p) { toast('Collega niet gevonden'); return; }
      let wo = null;
      if (t.id === 'plBewaar') {
        const tekst = $('plWo').value.trim();
        wo = (WO || []).find((w) => woTekst(w) === tekst) || (WO || []).find((w) => w.nr && tekst.indexOf(w.nr) === 0);
        if (!wo) { toast('Kies een werkorder uit de lijst'); return; }
      }
      const r = await api({ actie: 'controlePlanBewaar', soort: t.id === 'plWeg' ? 'weg' : k.soort, wie: p.naam, mwId: p.bmId || (k.oud && k.oud.mwId) || '',
        datum: t.id === 'plWeg' ? '' : $('plDatum').value, start: t.id === 'plWeg' ? '' : $('plStart').value, eind: t.id === 'plWeg' ? '' : $('plEind').value,
        wo: wo ? wo.id : '', nr: wo ? wo.nr : '', klant: wo ? wo.klant : '', oud: k.oud || null, opm: t.id === 'plWeg' ? '' : $('plOpm').value });
      if (!r.ok) { toast(r.fout || 'Bewaren lukte niet'); return; }
      toast(t.id === 'plWeg' ? 'Wordt weggehaald bij de volgende sync' : 'Bewaard, gaat bij de volgende sync naar Bouwmakers');
      planKeus = null; laadWeek(van); return;
    }
  });

  /* ---------- start ---------- */
  window.__controle = { leesXlsx, verlofkaart, reken: () => reken(), get W() { return W; } };
  if (DEMO) {
    const s = document.createElement('script'); s.src = 'controle-demo.js';
    s.onload = () => { zetSleutel('demo'); laadWeek(maandag(new Date())); };
    document.body.appendChild(s);
  } else if (sleutel) laadWeek(maandag(new Date()));
  else toonLogin();
})();
