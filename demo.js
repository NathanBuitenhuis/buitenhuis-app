/* Testversie zonder Google-koppeling: verzonnen werkorders en artikelen, alles blijft op de telefoon. */
(function () {
  'use strict';
  if ((window.BUITENHUIS_CONFIG || {}).endpoint) return;

  const MW = [
    { naam: 'Joas', pin: '1234', bus: 'Bus Joas', rol: 'monteur' },
    { naam: 'Nathan', pin: '9999', bus: '', rol: 'beheer' },
  ];
  const WO = [
    { id: '1', nr: 'W-09001', titel: 'Onderhoud cv-ketel', klant: 'Voorbeeldpark', adres: 'Kavel 12', plaats: 'Apeldoorn', mensen: 'Joas', start: '2026-12-04', status: '9' },
    { id: '2', nr: 'W-09002', titel: 'Lekkage waterleiding chalet', klant: 'Testcamping', adres: 'Plaats 48', plaats: 'Epe', mensen: 'Joas', start: '2026-12-04', status: '9' },
    { id: '3', nr: 'W-09003', titel: 'Gasaansluiting nieuwe stacaravan', klant: 'Voorbeeldpark', adres: 'Kavel 7', plaats: 'Apeldoorn', mensen: 'Bert', start: '2026-12-05', status: '9' },
  ];
  const ART = [
    ['101', 'WK-1001', 'Knelkoppeling recht 15 mm messing', 'st', 'knel'],
    ['102', 'WK-1002', 'Knelkoppeling recht 22 mm messing', 'st', 'knel'],
    ['103', 'WK-1003', 'Knelbocht 90 graden 15 mm', 'st', 'knie bocht'],
    ['104', 'WK-1004', 'Koperbuis 15 mm lengte 5 meter', 'st', 'koper buis'],
    ['105', 'WK-1005', 'Gasslang 1/2" 1 meter', 'st', 'slang gas'],
    ['106', 'WK-1006', 'Kogelkraan 1/2" binnen-buiten', 'st', 'kraan'],
    ['107', 'WK-1007', 'Teflontape 12 mm', 'rol', 'tape teflon'],
    ['108', 'VT025', 'Remeha Tzerra Ace matic serviceset A', 'st', 'service set'],
    ['109', 'WK-1009', 'Flexibele slang 3/8" 50 cm', 'st', 'flexslang'],
    ['110', 'WK-1010', 'Pakking 1/2" fiber', 'st', 'ring'],
  ].map((a) => ({ id: a[0], code: a[1], oms: a[2], eenheid: a[3], extra: a[4] }));
  const voorraad = [
    { locatie: 'Bus Joas', id: '101', aantal: 12, min: 6 },
    { locatie: 'Bus Joas', id: '103', aantal: 8, min: 4 },
    { locatie: 'Bus Joas', id: '104', aantal: 3, min: 2 },
    { locatie: 'Bus Joas', id: '107', aantal: 2, min: 2 },
    { locatie: 'Loods', id: '101', aantal: 80, min: 20 },
    { locatie: 'Loods', id: '104', aantal: 25, min: 10 },
  ];
  const boekingen = [];
  const werkbonnen = [];
  const opnames = [];
  const keuringen = [];
  const formulieren = [];
  const scans = [];
  const uren = [];
  const verlofAanvragen = [{ id: 'VA-demo0', wie: 'Piet', van: '2026-11-20', tot: '2026-11-20', uren: 8, soort: 'Vrije dag', opm: '', status: 'goedgekeurd', reden: '' }];
  let demoSync = '';
  let gasNr = 5346;
  const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  const PLAN = [
    { datum: iso(0), start: '08:00', eind: '10:00', mwId: '18', wie: 'Joas', wo: '1', nr: 'W-09001', klant: 'Voorbeeldpark', adres: 'Kavel 12, Apeldoorn', oms: 'Onderhoud cv-ketel, sleutel bij receptie' },
    { datum: iso(0), start: '11:00', eind: '13:00', mwId: '18', wie: 'Joas', wo: '2', nr: 'W-09002', klant: 'Testcamping', adres: 'Plaats 48, Epe', oms: 'Aanwezig tussen 11.00-13.00 uur afgesproken. Lekkage onder chalet.' },
    { datum: iso(0), start: '08:00', eind: '12:00', mwId: '21', wie: 'Bert', wo: '3', nr: 'W-09003', klant: 'Voorbeeldpark', adres: 'Kavel 7, Apeldoorn', oms: 'Gasaansluiting voorbereiden' },
    { datum: iso(0), start: '13:00', eind: '17:00', mwId: '21', wie: 'Bert', wo: '2', nr: 'W-09002', klant: 'Testcamping', adres: 'Plaats 48, Epe', oms: 'Waterleiding onder chalet vervangen' },
    { datum: iso(1), start: '08:00', eind: '17:00', mwId: '21', wie: 'Bert', wo: '3', nr: 'W-09003', klant: 'Voorbeeldpark', adres: 'Kavel 7, Apeldoorn', oms: 'Gasaansluiting nieuwe stacaravan' },
    { datum: iso(1), start: '08:00', eind: '17:00', mwId: '18', wie: 'Joas', wo: '3', nr: 'W-09003', klant: 'Voorbeeldpark', adres: 'Kavel 7, Apeldoorn', oms: 'Gasaansluiting nieuwe stacaravan' },
  ];
  const perId = {};
  ART.forEach((a) => { perId[a.id] = a; });

  const GET = { een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, paar: 2, half: 0.5 };
  const woorden = (s) => String(s).toLowerCase().replace(/(\d)\s*(mm|mil|millimeter)\b/g, '$1mm').replace(/[^a-z0-9à-ÿ\/"]+/g, ' ').split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  function zoekArt(deel, inBus) {
    const ww = woorden(deel);
    let best = null;
    ART.forEach((a) => {
      const doel = woorden(a.oms + ' ' + a.code + ' ' + a.extra);
      let hit = 0;
      ww.forEach((w) => { if (doel.indexOf(w) >= 0) hit += 1; else if (doel.some((d) => (w.length > 3 || /^\d/.test(w)) && (d.indexOf(w) === 0 || (d.length > 3 && w.indexOf(d) === 0)))) hit += 0.6; });
      let s = ww.length ? hit / ww.length : 0;
      if (inBus[a.id]) s += 0.15;
      if (s > 0.34 && (!best || s > best.s)) best = { a: a, s: s };
    });
    return best;
  }
  function wie(sleutel) { return MW.find((m) => m.naam === sleutel); }
  function vr(m) {
    return voorraad.filter((v) => !m || v.locatie === m.bus).map((v) => ({ locatie: v.locatie, id: v.id, code: perId[v.id].code, oms: perId[v.id].oms, aantal: v.aantal, min: v.min }));
  }
  function wijzig(loc, id, d) {
    let v = voorraad.find((x) => x.locatie === loc && x.id === id);
    if (!v) { v = { locatie: loc, id: id, aantal: 0, min: 0 }; voorraad.push(v); }
    v.aantal = Math.round((v.aantal + d) * 100) / 100;
    return v;
  }
  function data(m) {
    const kantoor = m.rol !== 'monteur';
    return {
      ok: true, naam: m.naam, bus: m.bus, rol: m.rol, kantoor: kantoor, sleutel: m.naam, ai: false, vandaag: iso(0),
      planning: PLAN.filter((p) => kantoor || p.wie === m.naam),
      werkbonnen: werkbonnen.filter((b) => kantoor || b.wie === m.naam).slice().reverse(),
      opnames: opnames.filter((o) => kantoor || o.wie === m.naam).slice().reverse(),
      mail: true,
      keuringen: keuringen.filter((k) => kantoor || k.wie === m.naam).slice().reverse(),
      werkorders: WO.map((w) => Object.assign({ mijn: w.mensen.toLowerCase().indexOf(m.naam.toLowerCase()) >= 0 }, w)),
      mijnBus: vr(m.bus ? m : { bus: '-' }),
      laag: vr(kantoor ? null : m).filter((v) => v.min > 0 && v.aantal < v.min),
      locaties: kantoor ? ['Loods', 'Bus Joas', 'Bus Bert'] : [],
      boekingen: boekingen.filter((b) => kantoor || b.wie === m.naam).slice().reverse(),
    };
  }
  const wacht = (ms) => new Promise((r) => setTimeout(r, ms));

  window.DEMO_API = async function (req) {
    await wacht(250);
    if (!req.sleutel) {
      const m = MW.find((x) => x.naam.toLowerCase() === String(req.naam || '').toLowerCase());
      return m && m.pin === req.pin ? data(m) : { ok: false, fout: 'Naam of pincode klopt niet.' };
    }
    const m = wie(req.sleutel);
    if (!m) return { ok: false, opnieuw: true, fout: 'Log opnieuw in.' };
    if (req.actie === 'interpreteer') {
      const inBus = {};
      voorraad.forEach((v) => { if (v.locatie === m.bus) inBus[v.id] = true; });
      const delen = String(req.tekst).toLowerCase().replace(/werkorder\s*\w*\d+/g, ' ').split(/,|\ben\b|\bplus\b|\./).map((s) => s.trim()).filter(Boolean);
      return { ok: true, bron: 'zoeken', regels: delen.map((deel) => {
        let aantal = 1;
        const x = deel.match(/^(\d+(?:[.,]\d+)?)\s*(x|keer|stuks?|meter|m)?\b/) || deel.match(/^(\S+)/);
        if (x) {
          const g = x[1].replace(',', '.');
          if (!isNaN(Number(g))) { aantal = Number(g); deel = deel.slice(x[0].length); } else if (GET[g] !== undefined) { aantal = GET[g]; deel = deel.slice(x[0].length); }
        }
        const b = zoekArt(deel, inBus);
        return b ? { id: b.a.id, code: b.a.code, oms: b.a.oms, eenheid: b.a.eenheid, aantal: aantal, zeker: b.s > 0.6 ? 'hoog' : 'laag', gezegd: deel.trim() }
          : { id: '', code: '', oms: '', eenheid: '', aantal: aantal, zeker: 'laag', gezegd: deel.trim() };
      }) };
    }
    if (req.actie === 'zoek') {
      const ww = woorden(req.q);
      return { ok: true, artikelen: ART.map((a) => ({ a: a, s: ww.filter((w) => (a.oms + ' ' + a.code + ' ' + a.extra).toLowerCase().indexOf(w) >= 0).length })).filter((x) => x.s).sort((p, q) => q.s - p.s).map((x) => x.a) };
    }
    if (req.actie === 'boek') {
      const w = WO.find((x) => x.id === req.werkorder);
      req.regels.forEach((r) => {
        boekingen.push({ id: String(Date.now()) + Math.random(), tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam, wo: w.nr, code: r.code, oms: r.oms, aantal: r.aantal, status: 'nieuw', bus: m.bus, mat: r.id });
        if (m.bus) wijzig(m.bus, r.id, -r.aantal);
      });
      return Object.assign(data(m), { melding: req.regels.length + (req.regels.length === 1 ? ' regel' : ' regels') + ' geboekt op ' + w.nr });
    }
    if (req.actie === 'netjes') {
      // Testversie: zonder AI alleen stopwoorden weg en hoofdletter/punt.
      let s = ' ' + String(req.tekst || '') + ' ';
      s = s.replace(/\s(eh+|ehm+|euh+|uhm+|zeg maar|nou ja|nou)(?=[\s,.!?])/gi, ' ').replace(/\s+/g, ' ').trim();
      s = s.charAt(0).toUpperCase() + s.slice(1);
      if (s && !/[.!?]$/.test(s)) s += '.';
      return { ok: true, bron: 'simpel', tekst: s };
    }
    if (req.actie === 'opnameUitwerken') {
      // Testversie: doet alsof de AI het uitwerkt (vaste uitkomst voor het voorbeeld).
      const t = String(req.tekst || '');
      const a = ART.find((x) => /knel/i.test(x.oms));
      return { ok: true, bron: 'ai', omschrijving: 'Boiler lekt aan de onderkant.\n- Oude boiler demonteren en afvoeren\n- Nieuwe boiler 80 liter plaatsen en aansluiten\n- Twee kogelkranen 1/2" vervangen',
        regels: [{ id: '', code: '', oms: '', eenheid: '', aantal: 1, zeker: 'laag', gezegd: 'Boiler 80 liter' }].concat(a ? [{ id: a.id, code: a.code, oms: a.oms, eenheid: a.eenheid, aantal: 2, zeker: 'hoog', gezegd: 'twee knelkoppelingen' }] : []),
        uren: /halve dag/i.test(t) ? 4 : 2, personen: /twee man/i.test(t) ? 2 : 1, vragen: ['Merk en type van de huidige boiler'] };
    }
    if (req.actie === 'opname') {
      if (!String(req.klant || req.adres || req.werkorder || '').trim()) return { ok: false, fout: 'Vul in voor welke klant of welk adres de opname is.' };
      const w = WO.find((x) => x.id === req.werkorder);
      opnames.push({ id: 'OP-' + opnames.length, tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam, nr: w ? w.nr : '', klant: w ? w.klant : req.klant || req.adres, uren: req.uren, pdf: '', status: 'nieuw' });
      return Object.assign(data(m), { melding: 'Opname ' + (w ? w.klant : req.klant || req.adres) + ' is naar kantoor gestuurd' });
    }
    if (req.actie === 'keuring') {
      if (!req.eindresultaat) return { ok: false, fout: 'Kies het eindresultaat.' };
      if (req.mailen && !req.kop.email) return { ok: false, fout: 'Vul het e-mailadres van de klant in om te mailen.' };
      keuringen.push({ email: req.kop.email || '', gemaild: req.mailen ? 'ja' : '', id: 'KR-' + keuringen.length, tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam, klant: req.kop.opdrachtgever || req.kop.park, plaats: req.kop.plaats, eind: req.eindresultaat, pdf: '' });
      window.LAATSTE_KEURING = req;
      return Object.assign(data(m), { melding: 'Keuring is opgeslagen' + (req.mailen ? ' en gemaild naar ' + req.kop.email : '') });
    }
    const kantoorFm = m.rol !== 'monteur';
    if (req.actie === 'formulieren') return { ok: true, formulieren: formulieren.filter((f) => kantoorFm || f.wie === m.naam).slice().reverse() };
    if (req.actie === 'formulierMail') {
      const f = formulieren.find((x) => x.id === req.id);
      if (!f) return { ok: false, fout: 'Niet gevonden' };
      f.gemaild = 'ja'; f.email = req.email;
      return { ok: true, melding: 'Gemaild naar ' + req.email, formulieren: formulieren.filter((x) => kantoorFm || x.wie === m.naam).slice().reverse() };
    }
    if (req.actie === 'formulier') {
      const v = req.velden || {};
      if (['ketel', 'gasdicht', 'fotos'].indexOf(req.soort) < 0) return { ok: false, fout: 'Onbekend formulier' };
      if (req.soort === 'gasdicht' && !req.handtekening) return { ok: false, fout: 'Paraaf / handtekening ontbreekt.' };
      if (req.mailen && !v.email) return { ok: false, fout: 'Vul het e-mailadres van de klant in om te mailen.' };
      const nummer = req.soort === 'gasdicht' ? String(++gasNr) : '';
      formulieren.push({ id: 'FM-' + formulieren.length, soort: req.soort, tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam,
        klant: v.klant || v.naam || '', locatie: [v.locatie, v.kavel].filter(Boolean).join(' '), nummer: nummer, titel: req.soort === 'ketel' ? v.soort : v.titel || '', fotos: (req.fotos || []).length, pdf: '' });
      if (req.mailen && !v.email) return { ok: false, fout: 'Vul het e-mailadres van de klant in om te mailen.' };
      formulieren[formulieren.length - 1].email = v.email || '';
      formulieren[formulieren.length - 1].gemaild = req.mailen ? 'ja' : '';
      window.LAATSTE_FORMULIER = req;
      return { ok: true, melding: req.soort === 'gasdicht' ? 'Gasdichtheidsverklaring nr. ' + nummer + ' is opgeslagen' : req.soort === 'ketel' ? 'Opleverrapportage is opgeslagen' : "Foto's zijn opgeslagen", formulieren: formulieren.filter((f) => kantoorFm || f.wie === m.naam).slice().reverse() };
    }
    if (req.actie === 'scans') return m.rol === 'monteur' ? { ok: false, fout: 'Scannen is alleen voor kantoor.' } : { ok: true, scans: scans.slice().reverse() };
    if (req.actie === 'scan') {
      if (m.rol === 'monteur') return { ok: false, fout: 'Scannen is alleen voor kantoor.' };
      if (req.deel < req.delen) return { ok: true, ontvangen: req.deel };
      await wacht(900);
      const w = WO.find((x) => x.id === req.werkorder) || WO[scans.length % WO.length];
      const s = { id: req.scanId, tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam,
        werkorderId: w.id, werkorderNr: w.nr, klant: w.klant, notitie: req.notitie || '', paginas: req.aantal || 1, pdf: '', status: 'nieuw', offerte: '', opmerking: '',
        uitgelezen: { werkorderNr: w.nr, klant: w.klant, adres: w.adres, omschrijving: 'Boiler vervangen door 80 liter, twee kogelkranen erbij.', materiaal: [{ oms: 'Boiler 80 liter', aantal: 1, eenheid: 'st' }, { oms: 'Kogelkraan 1/2"', aantal: 2, eenheid: 'st' }], uren: 4, personen: 2, km: null, navragen: ['Merk boiler onleesbaar'] } };
      scans.push(s);
      return { ok: true, melding: 'Scan ontvangen', scan: s };
    }
    if (req.actie === 'bouwtekeningFoto') {
      await wacht(900);
      return { ok: true, velden: { Lengte: '2980', Breedte: '2000', Hoogte: '2830', Chalet: 'achter', DeurWand: 'links', Dak: 'plat-epdm', Roosters: '2' }, navragen: ['Testversie: verzonnen maten'] };
    }
    if (req.actie === 'bouwtekening') {
      if (m.rol === 'monteur') return { ok: false, fout: 'Bouwtekeningen zijn alleen voor kantoor.' };
      await wacht(700); window.LAATSTE_TEKENING = req;
      return { ok: true, melding: 'Testversie: niet echt gemaild naar ' + req.email };
    }
    if (req.actie === 'navragenDoc') return { ok: false, fout: 'In de testversie is er geen Google Doc.' };
    if (req.actie === 'syncStatus') return { ok: true, sync: { online: false, gezien: '', laatste: '', gevraagd: demoSync } };
    if (req.actie === 'syncNu') { demoSync = new Date().toTimeString().slice(0, 5); return { ok: true, melding: 'Sync gevraagd (testversie: er gebeurt niets).', sync: { online: false, gevraagd: demoSync } }; }
    if (req.actie === 'scanVerwijderen' || req.actie === 'scanTerugzetten') {
      const s = scans.find((x) => x.id === req.id);
      if (!s) return { ok: false, fout: 'Scan niet gevonden' };
      const weg = req.actie === 'scanVerwijderen';
      if (s.status !== (weg ? 'nieuw' : 'verwijderd')) return { ok: false, fout: weg ? 'Deze scan staat al in Bouwmakers.' : 'Deze scan is niet verwijderd.' };
      s.status = weg ? 'verwijderd' : 'nieuw';
      return { ok: true, melding: weg ? 'Scan verwijderd, gaat niet naar Bouwmakers' : 'Scan teruggezet', scan: s };
    }
    if (req.actie === 'scanOpnieuwUitlezen') {
      const s = scans.find((x) => x.id === req.id);
      if (!s) return { ok: false, fout: 'Scan niet gevonden' };
      if (s.status !== 'nieuw') return { ok: false, fout: 'Deze scan staat al in Bouwmakers; opnieuw uitlezen kan niet meer.' };
      await wacht(1200);
      const w = WO[0];
      Object.assign(s, { werkorderId: s.werkorderId || w.id, werkorderNr: s.werkorderNr || w.nr, klant: s.klant || w.klant, opmerking: 'opnieuw uitgelezen door ' + m.naam,
        uitgelezen: { werkorderNr: w.nr, klant: w.klant, adres: w.adres, omschrijving: 'Vloer vervangen, 2,40" plaat (testversie).', materiaal: [{ oms: 'Underlayment 2,40 x 0,60', aantal: 6, eenheid: 'st' }], uren: 8, personen: 2, km: null, navragen: [] } });
      return { ok: true, melding: 'Opnieuw uitgelezen, werkorder ' + s.werkorderNr, scan: s };
    }
    if (req.actie === 'scanAanpassen') {
      const s = scans.find((x) => x.id === req.id);
      if (!s) return { ok: false, fout: 'Scan niet gevonden' };
      const w = WO.find((x) => x.nr.replace(/\D/g, '').replace(/^0+/, '') === String(req.werkorderNr || '').replace(/\D/g, '').replace(/^0+/, ''));
      Object.assign(s, { uitgelezen: Object.assign({}, s.uitgelezen, req.uitgelezen, { werkorderNr: req.werkorderNr }), werkorderId: w ? w.id : '', werkorderNr: w ? w.nr : req.werkorderNr, klant: w ? w.klant : '', opmerking: w ? '' : 'W-nummer niet gevonden, graag kiezen' });
      return { ok: true, melding: w ? 'Opgeslagen, gekoppeld aan ' + w.nr : 'Opgeslagen, maar het W-nummer is niet gevonden', scan: s };
    }
    if (req.actie === 'klanten') {
      const q = String(req.q || '').toLowerCase();
      return { ok: true, klanten: [['Buitenhuis', 'info@buitenhuisrecreatietechniek.nl', '', 'Wilmersdorf 14', '7327 AC Apeldoorn'], ['Jansen', 'jansen@example.nl', '06 12345678', 'Dorpsstraat 1', '1234 AB Ergens']].filter((k) => k[0].toLowerCase().indexOf(q) >= 0) };
    }
    if (req.actie === 'uren' || req.actie === 'urenOpslaan' || req.actie === 'urenWeg') {
      let melding = '';
      if (req.actie === 'urenOpslaan') {
        const x = req.regel;
        if (x.datum > iso(0)) return { ok: false, fout: 'Uren voor een dag die nog moet komen kan nog niet.' };
        const w = WO.find((y) => y.id === x.wo);
        if (x.soort === 'Klus' && !w) return { ok: false, fout: 'Kies de klus (werkorder).' };
        const r = { id: x.id || 'U-' + Date.now().toString(36), wie: m.naam, datum: x.datum, van: x.van, tot: x.tot, pauze: x.pauze, uren: x.uren, wo: w ? w.id : '', nr: w ? w.nr : '', klant: w ? w.klant : '', soort: x.soort, opm: x.opm, status: 'nieuw', melding: '' };
        const i = uren.findIndex((y) => y.id === r.id);
        if (i >= 0) uren[i] = r; else uren.push(r);
        melding = i >= 0 ? 'Aangepast' : String(r.uren).replace('.', ',') + ' uur opgeslagen';
      }
      if (req.actie === 'urenWeg') { const r = uren.find((y) => y.id === req.id); if (r) r.status = 'weg'; melding = 'Weggehaald'; }
      const van = req.van || (() => { const d = new Date(iso(0) + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
      const tot = new Date(van + 'T12:00:00'); tot.setDate(tot.getDate() + 6);
      const binnen = (d) => d >= van && d <= tot.toISOString().slice(0, 10);
      const ditWeek = (() => { const d = new Date(iso(0) + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
      return { ok: true, van: van, vandaag: iso(0), melding: melding, soorten: ['Klus', 'Werkplaats', 'Reistijd', 'Opleiding', 'Overig'], akkoord: van < ditWeek,
        regels: uren.filter((r) => r.wie === m.naam && r.status !== 'weg' && binnen(r.datum)),
        werkbonnen: werkbonnen.filter((b) => b.wie === m.naam && binnen(b.datum)).map((b) => ({ id: b.id, datum: b.datum, uren: b.uren, nr: b.nr, wo: b.wo, klant: b.klant, begin: b.begin })) };
    }
    if (['verlof', 'verlofAanvraag', 'verlofIntrekken', 'ziekMelden', 'beterMelden'].indexOf(req.actie) >= 0) {
      let melding = '';
      const perDag = 8;
      if (req.actie === 'verlofAanvraag') {
        const x = req.aanvraag || {};
        if (!x.van) return { ok: false, fout: 'Kies de dag(en).' };
        const tot = x.tot || x.van;
        let u = 0;
        if (x.heleDag !== false) { for (let d = new Date(x.van + 'T12:00:00'); d <= new Date(tot + 'T12:00:00'); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) u += perDag; }
        else u = Number(x.uren) || 0;
        if (!(u > 0)) return { ok: false, fout: 'In deze periode zitten geen werkdagen.' };
        if (!verlofAanvragen.some((a) => a.id === x.id)) verlofAanvragen.push({ id: x.id, wie: m.naam, van: x.van, tot: tot, uren: u, soort: x.soort, opm: x.opm || '', status: 'aangevraagd', reden: '' });
        melding = 'Verlof aangevraagd (' + String(u).replace('.', ',') + ' uur). Kantoor keurt het goed.';
      }
      if (req.actie === 'verlofIntrekken') {
        const a = verlofAanvragen.find((y) => y.id === req.id);
        if (!a || a.status !== 'aangevraagd') return { ok: false, fout: 'Deze aanvraag kan niet meer ingetrokken worden.' };
        a.status = 'ingetrokken'; melding = 'Aanvraag ingetrokken';
      }
      if (req.actie === 'ziekMelden') {
        if (!verlofAanvragen.some((a) => a.wie === m.naam && a.status === 'ziek')) verlofAanvragen.push({ id: req.id, wie: m.naam, van: iso(0), tot: '', uren: 0, soort: 'Ziek', opm: req.opm || '', status: 'ziek', reden: '' });
        melding = 'Ziekmelding is naar kantoor gestuurd. Beterschap!';
      }
      if (req.actie === 'beterMelden') {
        const a = verlofAanvragen.find((y) => y.wie === m.naam && y.status === 'ziek');
        if (a) { a.status = 'beter'; a.tot = iso(0); }
        melding = 'Fijn dat je weer beter bent. Kantoor weet het.';
      }
      const mijn = verlofAanvragen.filter((a) => a.wie === m.naam).sort((a, b) => (a.van < b.van ? 1 : -1));
      const aangevraagd = mijn.filter((a) => a.status === 'aangevraagd').reduce((t, a) => t + a.uren, 0);
      return { ok: true, vandaag: iso(0), melding: melding, urenPerDag: perDag, ziek: mijn.find((a) => a.status === 'ziek') || null, soorten: ['Vakantie', 'Vrije dag', 'Dokter / tandarts', 'Bijzonder verlof'], aanvragen: mijn,
        saldo: { jaar: Number(iso(0).slice(0, 4)), vorig: 12, recht: 216, opgenomen: 152, gepland: 16, over: 60, aangevraagd: aangevraagd, onbekend: false } };
    }
    if (req.actie === 'klantInfo') {
      if (String(req.naam || '').toLowerCase() !== 'jansen') return { ok: true, info: null };
      return { ok: true, info: { naam: 'Jansen', park: 'Het Lorkenbos', parkplaats: 'Otterlo', kavel: '17a', gassoort: 'Propaangas',
        cvMerk: 'Remeha Tzerra ACE 24 C', cvSerie: '173849', cvBouwjaar: '2022', geiserMerk: '', kachelMerk: 'Truma S 3004', kachelBouwjaar: '2015',
        chaletMerk: 'Atlas Chorus 5', chassis: '', onderdelen: [{ soort: 'geiser', oms: 'Cointra 6 liter', bouwjaar: '2019', serie: 'C6-12345', kavel: '17a' }] } };
    }
    if (req.actie === 'werkbon') {
      const w = WO.find((x) => x.id === req.werkorder);
      if (!String(req.werk || '').trim()) return { ok: false, fout: 'Vul in wat je gedaan hebt.' };
      (req.regels || []).forEach((r) => {
        boekingen.push({ id: String(Date.now()) + Math.random(), tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam, wo: w.nr, code: r.code, oms: r.oms, aantal: r.aantal, status: 'nieuw', bus: m.bus, mat: r.id });
        if (m.bus) wijzig(m.bus, r.id, -r.aantal);
      });
      werkbonnen.push({ id: 'WB-' + werkbonnen.length, tijd: new Date().toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), wie: m.naam, wo: w.id, nr: w.nr, klant: w.klant, uren: req.uren, klaar: req.klaar, pdf: '', status: 'nieuw', datum: req.datum || iso(0), begin: req.begin || '' });
      return Object.assign(data(m), { melding: 'Werkbon ' + w.nr + ' is naar kantoor gestuurd' });
    }
    if (req.actie === 'herstel') {
      const b = boekingen.find((x) => x.id === req.id);
      if (!b || b.status !== 'nieuw') return { ok: false, fout: 'Kan niet meer.' };
      b.status = 'geannuleerd';
      if (b.bus) wijzig(b.bus, b.mat, b.aantal);
      return Object.assign(data(m), { melding: 'Boeking geannuleerd' });
    }
    if (req.actie === 'overboeken') {
      if (req.van !== 'Inkoop') wijzig(req.van, req.id, -req.aantal);
      wijzig(req.naar, req.id, req.aantal);
      return Object.assign(data(m), { melding: req.aantal + 'x ' + perId[req.id].oms + ' naar ' + req.naar });
    }
    if (req.actie === 'tellen') {
      const v = wijzig(req.locatie, req.id, 0);
      v.aantal = req.aantal;
      if (req.minimum !== '') v.min = req.minimum;
      return Object.assign(data(m), { melding: perId[req.id].oms + ': ' + req.aantal + ' in ' + req.locatie });
    }
    return data(m);
  };
})();
