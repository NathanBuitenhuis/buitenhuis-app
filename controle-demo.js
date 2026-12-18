/* Verzonnen gegevens voor controle.html?demo=1 (geen echte medewerkers, adressen of klanten). */
window.CONTROLE_DEMO = (function () {
  'use strict';
  const MW = [
    { naam: 'Jan', bmId: '1', rol: 'monteur' }, { naam: 'Piet', bmId: '2', rol: 'monteur' }, { naam: 'Kees', bmId: '3', rol: 'monteur' },
    { naam: 'Henk', bmId: '4', rol: 'monteur' }, { naam: 'Sanne', bmId: '5', rol: 'monteur' }, { naam: 'Tom', bmId: '6', rol: 'monteur' },
  ];
  const TEAMS = MW.map((m, i) => ({ mwId: m.bmId, wie: m.naam, team: ['VT', 'VT', 'RT', 'RT', 'IT', ''][i] })).concat([{ mwId: '7', wie: 'Anna', team: 'RT' }, { mwId: '8', wie: 'Bas', team: 'ZZP' }]);
  const THUIS = { Jan: 'Dorpsstraat 1, 7300 AA Apeldoorn', Piet: 'Kerkweg 12, 8160 AB Epe', Kees: 'Molenlaan 3, 6800 AC Arnhem', Henk: 'Beukenlaan 9, 7390 AD Twello', Sanne: 'Lindelaan 4, 7400 AE Deventer', Tom: 'Eikenweg 2, 3880 AF Putten' };
  const KLUS = [
    { nr: 'W-10001', klant: 'Vakantiepark De Zandheuvel', adres: 'Zandweg 10, 8160 ZZ Epe', plek: 'Vakantiepark De Zandheuvel' },
    { nr: 'W-10002', klant: 'Camping Het Bosmeer', adres: 'Meerweg 5, 6730 BB Otterlo', plek: 'Meerweg 5, 6730 BB Otterlo' },
    { nr: 'W-10003', klant: 'Recreatiepark Heidezicht', adres: 'Heideweg 22, 7360 CC Beekbergen', plek: 'Recreatiepark Heidezicht' },
    { nr: 'W-10004', klant: 'Fam. de Vries', adres: 'Hoofdstraat 80, 8170 DD Vaassen', plek: 'Hoofdstraat 80, 8170 DD Vaassen' },
    { nr: 'W-10005', klant: 'Bungalowpark De Veluwerand', adres: 'Randweg 1, 3850 EE Ermelo', plek: 'Bungalowpark De Veluwerand' },
  ];
  const ZAAK = 'Buitenhuis Recreatie Techniek BV';
  const p2 = (n) => String(n).padStart(2, '0');
  const t = (m) => p2(Math.floor(m / 60)) + ':' + p2(m % 60);
  const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const nu = new Date(), over = (n) => { const d = new Date(nu); d.setDate(d.getDate() + n); return iso(d); };
  const aanvragen = [
    { id: 'VA-demo1', tijd: iso(nu) + ' 08:10', wie: 'Piet', van: over(20), tot: over(24), uren: 40, soort: 'Vakantie', opm: 'Weekje weg', status: 'aangevraagd', door: '', reden: '', inPlanning: false },
    { id: 'VA-demo2', tijd: iso(nu) + ' 07:55', wie: 'Kees', van: over(3), tot: over(3), uren: 2, soort: 'Dokter / tandarts', opm: '', status: 'aangevraagd', door: '', reden: '', inPlanning: false },
    { id: 'ZK-demo3', tijd: iso(nu) + ' 07:05', wie: 'Jan', van: iso(nu), tot: '', uren: 0, soort: 'Ziek', opm: 'Griep', status: 'ziek', door: '', reden: '', inPlanning: false },
  ];
  let planMaken = [];
  let akkoord = [], boekingen = [], recht = [], contract = [
    { wie: 'Jan', week: 40, maand: { 12: 16 } }, { wie: 'Piet', week: 40, maand: { 12: 8 } }, { wie: 'Kees', week: 32, maand: {} },
    { wie: 'Henk', week: 40, maand: { 12: 24 } }, { wie: 'Sanne', week: 36, maand: {} }, { wie: 'Tom', week: 40, maand: {} },
  ];

  function week(van) {
    const d0 = new Date(Number(van.slice(0, 4)), Number(van.slice(5, 7)) - 1, Number(van.slice(8, 10)), 12);
    const dagen = [...Array(7)].map((_, i) => { const d = new Date(d0); d.setDate(d.getDate() + i); return iso(d); });
    const vandaag = iso(new Date());
    const uren = [], werkbonnen = [], planning = [], verlof = [], ritten = [];
    MW.forEach((m, mi) => {
      dagen.slice(0, 5).forEach((d, di) => {
        if (d > vandaag) { const k = KLUS[(mi + di) % KLUS.length]; planning.push({ datum: d, start: '08:00', eind: '16:30', wie: m.naam, mwId: m.bmId, wo: k.nr.slice(2), nr: k.nr, klant: k.klant, adres: k.adres }); return; }
        const zaad = (mi * 7 + di * 3) % 11;
        const k = KLUS[(mi + di - (m.naam === 'Tom' && di === 2 ? 1 : 0)) % KLUS.length]; // Tom rijdt woensdag mee met de collega voor hem
        if (m.naam === 'Henk' && di === 1) { verlof.push({ datum: d, mwId: m.bmId, wie: m.naam, soort: 'Vakantie', start: '08:00', eind: '17:00' }); return; }
        if (m.naam === 'Kees' && di === 4) return; // vrije dag (32 uur)
        planning.push({ datum: d, start: '08:00', eind: '16:30', wie: m.naam, mwId: m.bmId, wo: k.nr.slice(2), nr: k.nr, klant: k.klant, adres: k.adres });
        // bus: thuis -> zaak -> klus -> zaak -> thuis
        const vertrek = 7 * 60 + 10 + zaad * 3, terug = 16 * 60 + 35 + zaad * 4;
        const bus = (m.naam !== 'Tom' || di !== 2);
        if (bus) {
          const r = (a, b, v, n, km) => ritten.push({ datum: d, voertuig: m.naam + ' V-0' + mi + '-XX', wie: m.naam, kenteken: 'V-0' + mi + '-XX', start: t(a), eind: t(b), van: v, naar: n, km: km, rijtijd: '00:' + p2(Math.min(59, b - a)) + ':00', stil: '' });
          r(vertrek, vertrek + 20, THUIS[m.naam], ZAAK, 14);
          const naarKlant = (m.naam === 'Piet' && di === 3) ? 'Industrieweg 7, 7300 XX Apeldoorn' : k.plek;
          r(vertrek + 35, vertrek + 75, ZAAK, naarKlant, 31);
          if (m.naam === 'Jan' && di === 2) r(12 * 60 + 5, 12 * 60 + 20, naarKlant, 'Tankstation A1, 7390 ZZ Twello', 8), r(12 * 60 + 40, 12 * 60 + 55, 'Tankstation A1, 7390 ZZ Twello', naarKlant, 8);
          r(terug - 60, terug - 20, naarKlant, ZAAK, 31);
          r(terug, terug + 22, ZAAK, THUIS[m.naam], 14);
        }
        let u = (terug - (vertrek + 20)) / 60 - 1; // wat de bus zegt (zaak tot zaak, min pauze)
        u = Math.round(u * 4) / 4;
        if (m.naam === 'Sanne' && di === 0) u = u + 1.5;   // te veel geschreven
        if (m.naam === 'Jan' && di === 3) u = 0;           // vergeten
        if (!u) return;
        if (di % 2 === 0) werkbonnen.push({ id: 'WB-' + mi + di, wie: m.naam, datum: d, begin: t(vertrek + 75), eind: t(terug - 60), pauze: 60, uren: Math.max(0, u - 1.5), nr: k.nr, klant: k.klant, adres: k.adres });
        if (di % 2 === 0) uren.push({ id: 'U-' + mi + di, wie: m.naam, datum: d, van: '', tot: '', pauze: 0, uren: 1.5, nr: '', klant: '', soort: 'Werkplaats', opm: 'Bus inladen', status: 'nieuw' });
        else uren.push({ id: 'U-' + mi + di, wie: m.naam, datum: d, van: t(vertrek + 35), tot: t(terug - 20), pauze: 60, uren: u, nr: k.nr, klant: k.klant, soort: 'Klus', opm: '', status: 'nieuw' });
      });
    });
    const maand = van.slice(0, 7), vm = {};
    verlof.forEach((v) => { vm[maand + '|' + v.mwId] = (vm[maand + '|' + v.mwId] || 0) + 8; });
    return { ok: true, van, dagen, vandaag, medewerkers: MW, uren, werkbonnen, planning, verlof, verlofMaand: vm, ritten,
      rittenBijgewerkt: vandaag + ' 09:05', akkoord: akkoord.filter((a) => a.week === van), contract,
      boekingen: boekingen.filter((b) => dagen.indexOf(b.datum) >= 0), teams: TEAMS,
      ziek: aanvragen.filter((x) => (x.status === 'ziek' || x.status === 'beter') && x.van <= dagen[6] && (!x.tot || x.tot >= dagen[0])), planMaken: planMaken.slice() };
  }

  return async function (req) {
    await new Promise((r) => setTimeout(r, 150));
    if (req.actie === 'controleLogin') return req.pin ? { ok: true, controleSleutel: 'demo' } : { ok: false, fout: 'Naam of pincode klopt niet.' };
    if (req.actie === 'controlePlanWerkorders') return { ok: true, werkorders: KLUS.map((k) => ({ id: k.nr.slice(2), nr: k.nr, klant: k.klant, adres: k.adres, plaats: '' })) };
    if (req.actie === 'controlePlanBewaar') {
      if (req.soort !== 'weg' && (!req.wo || !req.start || !req.eind)) return { ok: false, fout: 'Kies een werkorder.' };
      const id = 'PL-' + Date.now().toString(36);
      planMaken.push({ id, soort: req.soort, datum: req.soort === 'weg' ? req.oud.datum : req.datum, start: req.soort === 'weg' ? req.oud.start : req.start, eind: req.soort === 'weg' ? req.oud.eind : req.eind,
        mwId: req.mwId, wie: req.wie, wo: req.wo || (req.oud && req.oud.wo) || '', nr: req.nr, klant: req.klant, oud: req.oud || null, status: 'nieuw', melding: '' });
      return { ok: true, id };
    }
    if (req.actie === 'controlePlanIntrekken') { const x = planMaken.find((y) => y.id === req.id); if (x) x.status = 'ingetrokken'; return { ok: true }; }
    if (req.actie === 'controleWeek') {
      const w = week(req.van), afd = (location.search.match(/[?&]afd=(\w+)/) || [])[1]; // ?afd=VT: zoals een afdelingshoofd het ziet
      if (!afd) return w;
      const in_ = (x) => TEAMS.some((t) => t.team === afd && (t.wie === (x.wie || x.naam) || t.mwId === x.mwId || t.mwId === x.bmId));
      ['medewerkers', 'uren', 'werkbonnen', 'planning', 'verlof', 'ritten', 'akkoord', 'contract', 'boekingen', 'ziek', 'planMaken'].forEach((k) => { w[k] = (w[k] || []).filter(in_); });
      w.teams = TEAMS.filter((t) => t.team === afd); w.afdeling = afd; return w;
    }
    if (req.actie === 'controleAkkoord') {
      akkoord = akkoord.filter((a) => !(a.week === req.week && a.wie === req.wie));
      if (req.status) akkoord.push({ week: req.week, wie: req.wie, status: req.status, opm: req.opm || '', door: 'Demo', tijd: iso(new Date()) + ' 10:00' });
      return { ok: true };
    }
    if (req.actie === 'controleContract') { contract = req.regels.map((r) => Object.assign({ bijgewerkt: iso(new Date()) + ' 10:00' }, r)); return { ok: true, aantal: req.regels.length }; }
    if (req.actie === 'controleVerlofBoek') {
      if (req.weg) { boekingen = boekingen.filter((b) => b.id !== req.weg); return { ok: true }; }
      boekingen.push({ id: 'VB-' + Date.now(), datum: req.datum, wie: req.wie, uren: req.uren, soort: req.soort, opm: req.opm || '', door: 'Demo', tijd: '' }); return { ok: true };
    }
    if (req.actie === 'controleRecht') { recht = recht.filter((r) => !(r.jaar === req.jaar && r.wie === req.wie)); recht.push({ jaar: req.jaar, wie: req.wie, recht: req.recht }); return { ok: true }; }
    if (req.actie === 'verlofControleLijst') {
      const afd = (location.search.match(/[?&]afd=(\w+)/) || [])[1];
      return { ok: true, afdeling: afd || '', aanvragen: aanvragen.filter((x) => !afd || TEAMS.some((t) => t.team === afd && t.wie === x.wie)) };
    }
    if (req.actie === 'verlofControleZiek') {
      if (aanvragen.some((x) => x.status === 'ziek' && x.wie === req.wie)) return { ok: false, fout: req.wie + ' staat al ziek gemeld.' };
      aanvragen.push({ id: 'ZK-' + Date.now().toString(36), wie: req.wie, van: req.van, tot: '', uren: 0, soort: 'Ziek', opm: req.opm || '', status: 'ziek', door: 'Demo', reden: 'Gebeld naar kantoor' });
      return { ok: true, aanvragen };
    }
    if (req.actie === 'verlofControleZiekWeg') { const a = aanvragen.find((x) => x.id === req.id && x.status === 'ziek'); if (!a) return { ok: false, fout: 'Ziekmelding niet gevonden.' }; a.status = 'ingetrokken'; return { ok: true, aanvragen }; }
    if (req.actie === 'verlofControleBeter') {
      const a = aanvragen.find((x) => x.id === req.id); if (!a) return { ok: false, fout: 'Ziekmelding niet gevonden.' };
      const d = new Date(req.weer); d.setDate(d.getDate() - 1); a.tot = iso(d) < a.van ? a.van : iso(d); a.status = 'beter'; return { ok: true, aanvragen };
    }
    if (req.actie === 'verlofControleBesluit') {
      const a = aanvragen.find((x) => x.id === req.id); if (!a) return { ok: false, fout: 'Aanvraag niet gevonden.' };
      if (req.besluit === 'gezien') a.door = 'Demo'; else Object.assign(a, { status: req.besluit, door: 'Demo', reden: req.reden || '' }); return { ok: true, aanvragen };
    }
    if (req.actie === 'controleVerlofAlles') {
      const j = Number(iso(new Date()).slice(0, 4)) + 1;
      const verlof = [];
      MW.forEach((m, i) => { for (let d = 0; d < 5; d++) verlof.push({ datum: j + '-0' + (3 + i % 5) + '-1' + d, mwId: m.bmId, wie: m.naam, soort: d === 4 ? 'Ziek' : 'Vakantie', start: '08:00', eind: '17:00' }); });
      verlof.push({ datum: iso(new Date()).slice(0, 4) + '-12-28', mwId: '1', wie: 'Jan', soort: 'Vakantie', start: '08:00', eind: '17:00' });
      return { ok: true, vandaag: iso(new Date()), medewerkers: MW, verlof, boekingen, recht, contract, aanvragen, teams: TEAMS };
    }
    return { ok: false, fout: 'Onbekend' };
  };
})();
