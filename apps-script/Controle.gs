/* Controle.gs – urencontrole op de pc (kantoorpagina controle.html).
 *
 * Legt per week per medewerker naast elkaar:
 *   - geschreven uren: tabblad Uren (tab Uren in de app) + tabblad Werkbonnen
 *   - planning: tabblad Planning (met aanpassingen uit Beheer, via planningRijen_)
 *   - verlof: tabblad Verlof (komt uit de Bouwmakers-planning via sync/bouwmakers-sync.js)
 *   - ritten van de bussen: tabblad Ritten (komt uit TraxGo via sync/traxgo-sync.js)
 *   - contracturen en verlofkaart: tabblad Contracturen (inlezen op de pagina)
 *   - akkoord per medewerker per week: tabblad Urencontrole
 * De controles zelf rekent de pagina uit, zodat de regels makkelijk aan te passen zijn.
 *
 * Alleen voor controleurs (scripteigenschap CONTROLEURS, standaard Nathan, Erik-Jan, Marie-Claire).
 * Zij loggen in met hun eigen naam + pincode uit het tabblad Medewerkers.
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Controle" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req), als EERSTE regels:
 *      var cs = controleSyncActie_(req); if (cs) return cs;
 *      if (String(req.actie || '').indexOf('controle') === 0) return controleActie_(req);
 * 3. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 * Gebruikt hulpfuncties uit Beheer.gs (beheerTabel_, beheerMwBlad_, ...) en Uren.gs (urenIso_, urenTijd_, ...).
 */

var CONTROLE_STANDAARD = ['Nathan Buitenhuis', 'Erik-Jan', 'Marie-Claire'];
// Afdelingshoofden (Nathan 15-12): zien en keuren alleen de uren van hun eigen afdeling (afdeling uit Bouwmakers, tab Afdelingen).
// Scripteigenschap CONTROLE_AFDELING (JSON, bijv. {"Lisanne":"VT"}) gaat voor.
var CONTROLE_AFDELING_STANDAARD = { Lisanne: 'VT', Sabine: 'RT', Michelle: 'IT' };
var CT = {
  ritten: { naam: 'Ritten', kop: ['Datum', 'Voertuig', 'Medewerker', 'Kenteken', 'Start', 'Eind', 'Van', 'Naar', 'Km', 'Rijtijd', 'Stilstaan', 'Bijgewerkt'] },
  verlof: { naam: 'Verlof', kop: ['Datum', 'Medewerker ID', 'Medewerker', 'Soort', 'Start', 'Eind', 'Bijgewerkt'] },
  akkoord: { naam: 'Urencontrole', kop: ['Week', 'Medewerker', 'Status', 'Opmerking', 'Door', 'Tijd'] },
  contract: { naam: 'Contracturen', kop: ['Medewerker', 'Uren per week', 'jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec', 'Bijgewerkt', 'Recht', 'Vorig jaar', 'Vakanties gepland', 'Jaar', 'Ouderdom'] },
  boek: { naam: 'Verlofboekingen', kop: ['ID', 'Datum', 'Medewerker', 'Uren', 'Soort', 'Opmerking', 'Door', 'Tijd'] },
  teams: { naam: 'Afdelingen', kop: ['Medewerker ID', 'Medewerker', 'Afdeling', 'Bijgewerkt'] },
  plan: { naam: 'Planning maken', kop: ['ID', 'Tijd', 'Door', 'Soort', 'Datum', 'Start', 'Eind', 'Medewerker ID', 'Medewerker', 'Werkorder ID', 'Werkorder', 'Klant', 'Oud', 'Opmerking', 'Status', 'Melding'] },
  recht: { naam: 'Verlofrecht', kop: ['Jaar', 'Medewerker', 'Recht', 'Opmerking', 'Door', 'Tijd'] },
};

/* ---------- sync (iMac) ---------- */
function controleSyncActie_(req) {
  if (!req || !req.sync || ['controleVerlof', 'controleRitten', 'controleTeams', 'controlePlanNieuw', 'controlePlanGemarkeerd'].indexOf(req.actie) < 0) return null;
  var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
  if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    if (req.actie === 'controleTeams') return controleTeamsBewaar_(req.rijen || []);
    if (req.actie === 'controlePlanNieuw') return { ok: true, rijen: controlePlanLees_().filter(function (x) { return x.status === 'nieuw'; }) };
    if (req.actie === 'controlePlanGemarkeerd') return controlePlanMarkeer_(req.resultaten || []);
    var van = String(req.van || ''), tot = String(req.tot || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(van) || !/^\d{4}-\d{2}-\d{2}$/.test(tot)) return { ok: false, fout: 'van/tot ontbreekt' };
    var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
    if (req.actie === 'controleVerlof') {
      var v = (req.rijen || []).map(function (r) { return [r.datum, r.mwId, r.wie, r.soort, r.start, r.eind, nu]; });
      return controleVervang_(CT.verlof, van, tot, null, v);
    }
    // Ritten: alleen de voertuigen die meegestuurd zijn vervangen (een voertuig dat even niet lukte blijft staan)
    var voertuigen = {};
    (req.voertuigen || []).forEach(function (x) { voertuigen[String(x)] = true; });
    var r = (req.rijen || []).map(function (x) {
      return [x.datum, x.voertuig, x.wie, x.kenteken, x.start, x.eind, x.van, x.naar, x.km, x.rijtijd, x.stil, nu];
    });
    return controleVervang_(CT.ritten, van, tot, voertuigen, r);
  } catch (e) {
    console.error('Controle-sync fout: ' + (e && e.stack || e));
    return { ok: false, fout: String(e && e.message || e) };
  } finally { try { lock.releaseLock(); } catch (x) { /* niets */ } }
}

// Haalt alle rijen met datum van..tot weg (bij ritten: alleen van de meegestuurde voertuigen) en zet de nieuwe erin.
function controleVervang_(def, van, tot, voertuigen, nieuw) {
  var sh = controleTab_(def), n = sh.getLastRow(), oud = [];
  if (n > 1) oud = sh.getRange(2, 1, n - 1, def.kop.length).getDisplayValues();
  var houd = oud.filter(function (r) {
    var d = String(r[0]);
    if (d < van || d > tot) return true;
    return voertuigen ? !voertuigen[String(r[1])] : false;
  });
  var alles = houd.concat(nieuw.map(function (r) { return r.map(function (x) { return controleVeilig_(x == null ? '' : String(x)); }); }));
  alles.sort(function (a, b) { return (a[0] + a[4]) < (b[0] + b[4]) ? -1 : 1; });
  if (n > 1) sh.getRange(2, 1, n - 1, def.kop.length).clearContent();
  if (alles.length) {
    var rng = sh.getRange(2, 1, alles.length, def.kop.length);
    rng.setNumberFormat('@');
    rng.setValues(alles);
  }
  return { ok: true, aantal: nieuw.length };
}

/* ---------- pagina (controleurs) ---------- */
function controleActie_(req) {
  var a = String(req && req.actie || '');
  try {
    if (a === 'controleLogin') return controleLogin_(req);
    var wie = controleWie_(req.controleSleutel);
    if (!wie) return { ok: false, controleOpnieuw: true, fout: 'Log opnieuw in.' };
    var afd = controleAfdelingVan_(wie);
    if (afd) { // afdelingshoofd: alleen de week bekijken en akkoord geven voor de eigen afdeling
      if (a === 'controleWeek') return controleAlleenAfdeling_(controleWeek_(String(req.van || '')), afd, wie);
      if (a === 'controleAkkoord') {
        if (!controleInAfdeling_(req.wie, afd, wie)) return { ok: false, fout: 'Je kunt alleen uren van je eigen afdeling goedkeuren.' };
        return controleAkkoord_(req, wie);
      }
      if (a === 'controlePlanWerkorders') return controlePlanWerkorders_();
      if (a === 'controlePlanBewaar') {
        if (!controleInAfdeling_(req.wie, afd, wie)) return { ok: false, fout: 'Je kunt alleen je eigen afdeling plannen.' };
        return controlePlanBewaar_(req, wie);
      }
      if (a === 'controlePlanIntrekken') {
        var pr = controlePlanLees_().filter(function (x) { return x.id === String(req.id || ''); })[0];
        if (!pr || !controleInAfdeling_(pr.wie, afd, wie)) return { ok: false, fout: 'Je kunt alleen je eigen afdeling plannen.' };
        return controlePlanIntrekken_(req, wie);
      }
      return { ok: false, fout: 'Dit kan alleen kantoor (Nathan, Erik-Jan, Marie-Claire).' };
    }
    if (a === 'controleWeek') return controleWeek_(String(req.van || ''));
    if (a === 'controleAkkoord') return controleAkkoord_(req, wie);
    if (a === 'controleContract') return controleContract_(req.regels || []);
    if (a === 'controleVerlofAlles') return controleVerlofAlles_();
    if (a === 'controleVerlofBoek') return controleVerlofBoek_(req, wie);
    if (a === 'controleRecht') return controleRecht_(req, wie);
    if (a === 'controlePlanWerkorders') return controlePlanWerkorders_();
    if (a === 'controlePlanBewaar') return controlePlanBewaar_(req, wie);
    if (a === 'controlePlanIntrekken') return controlePlanIntrekken_(req, wie);
    return { ok: false, fout: 'Onbekende actie' };
  } catch (e) {
    console.error('Controle fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Fout op de server: ' + (e && e.message || e) };
  }
}

function controleLijst_() {
  var p = PropertiesService.getScriptProperties().getProperty('CONTROLEURS');
  return p ? p.split(',').map(function (x) { return x.trim(); }).filter(String) : CONTROLE_STANDAARD;
}
function controleMag_(naam) {
  return controleAlles_(naam) || !!controleAfdelingVan_(naam);
}
function controleAlles_(naam) {
  var n = beheerNorm_(naam);
  return !!n && controleLijst_().some(function (b) { return beheerNorm_(b) === n || beheerNorm_(b.split(' ')[0]) === n; });
}
// Afdeling van een afdelingshoofd, of '' (controleurs met alles gaan altijd voor).
function controleAfdelingVan_(naam) {
  if (!naam || controleAlles_(naam)) return '';
  var lijst = CONTROLE_AFDELING_STANDAARD;
  try { var p = PropertiesService.getScriptProperties().getProperty('CONTROLE_AFDELING'); if (p) lijst = JSON.parse(p); } catch (e) { /* standaard */ }
  var n = beheerNorm_(naam), v = beheerNorm_(String(naam).trim().split(/\s+/)[0]), uit = '';
  Object.keys(lijst).forEach(function (k) { if (beheerNorm_(k) === n || beheerNorm_(k) === v) uit = String(lijst[k]); });
  return uit;
}
// Namen (genormaliseerd) en Bouwmakers-ids van de afdeling, zonder het afdelingshoofd zelf en zonder Nathan/Erik-Jan/Marie-Claire.
function controleAfdelingLeden_(afd, zelf) {
  var namen = {}, ids = {}, z = beheerNorm_(String(zelf || '').trim().split(/\s+/)[0]);
  controleTeams_().forEach(function (t) {
    if (t.team !== afd) return;
    var delen = String(t.wie).trim().split(/\s+/), vol = beheerNorm_(t.wie), eerste = beheerNorm_(delen[0]);
    if (eerste === z || vol === z || controleAlles_(t.wie)) return; // niet zichzelf en niet de eigenaren
    namen[vol] = true; namen[eerste] = true; if (t.mwId) ids[String(t.mwId)] = true;
  });
  return { namen: namen, ids: ids };
}
function controleNaamIn_(wie, leden) {
  var delen = String(wie || '').trim().split(/\s+/);
  return !!(leden.namen[beheerNorm_(delen[0])] || (delen.length > 1 && leden.namen[beheerNorm_(delen[0] + delen[1])]));
}
function controleInAfdeling_(wie, afd, zelf) { return controleNaamIn_(wie, controleAfdelingLeden_(afd, zelf)); }
// Weekgegevens terugbrengen tot de eigen afdeling (de server filtert, niet de pagina).
function controleAlleenAfdeling_(w, afd, zelf) {
  if (!w || !w.ok) return w;
  var leden = controleAfdelingLeden_(afd, zelf);
  var mag = function (x) { return (x.mwId && leden.ids[String(x.mwId)]) || (x.bmId && leden.ids[String(x.bmId)]) || controleNaamIn_(x.wie || x.naam, leden); };
  ['medewerkers', 'uren', 'werkbonnen', 'planning', 'verlof', 'ritten', 'akkoord', 'contract', 'boekingen', 'ziek', 'planMaken'].forEach(function (k) { w[k] = (w[k] || []).filter(mag); });
  w.teams = (w.teams || []).filter(function (t) { return t.team === afd && mag(t); });
  var vm = {}; Object.keys(w.verlofMaand || {}).forEach(function (k) { if (leden.ids[k.split('|')[1]]) vm[k] = w.verlofMaand[k]; });
  w.verlofMaand = vm;
  w.afdeling = afd;
  return w;
}

function controleLogin_(req) {
  var naam = String(req.naam || '').trim(), pin = String(req.pin || '').trim();
  // Zelfde bescherming als de beheer-login (Beheer.gs): het zijn dezelfde pincodes. Teller op de naam uit de
  // lijst, zodat "Nathan" en "Nathan Buitenhuis" niet elk eigen pogingen krijgen.
  var vast = controleLijst_().filter(function (b) { var n = beheerNorm_(naam); return n && (beheerNorm_(b) === n || beheerNorm_(b.split(' ')[0]) === n); })[0];
  var cache = CacheService.getScriptCache(), k = beheerNorm_((vast || naam).split(/\s+/)[0]).slice(0, 40);
  var kortKey = 'controleslot_' + k, dagKey = 'controledag_' + k, globKey = 'controleslot_globaal';
  var kort = Number(cache.get(kortKey) || 0), dag = Number(cache.get(dagKey) || 0), glob = Number(cache.get(globKey) || 0);
  if (glob >= 20) return { ok: false, fout: 'Inloggen is even geblokkeerd. Probeer het over 10 minuten opnieuw.' };
  if (dag >= 10) return { ok: false, fout: 'Te vaak fout. De urencontrole is voor deze naam 6 uur dicht.' };
  if (kort >= 5) return { ok: false, fout: 'Te vaak fout. Probeer het over 15 minuten opnieuw.' };
  var fout = function () {
    cache.put(kortKey, String(kort + 1), 900);
    cache.put(dagKey, String(dag + 1), 21600);
    cache.put(globKey, String(glob + 1), 600);
    Utilities.sleep(800);
    return { ok: false, fout: 'Naam of pincode klopt niet, of je mag de urencontrole niet zien.' };
  };
  if (!naam || !pin || !controleMag_(naam)) return fout();
  var t = beheerTabel_(beheerMwBlad_());
  var ni = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM), pi = beheerKolom_(t.kop, BEHEER_PIN_KOLOM);
  if (ni < 0 || pi < 0) return { ok: false, fout: 'Kolom naam of pincode niet gevonden.' };
  var rij = t.rijen.filter(function (r) { return beheerNorm_(r[ni]) === beheerNorm_(naam) || beheerNorm_(String(r[ni]).split(' ')[0]) === beheerNorm_(naam); })[0];
  if (!rij) return fout();
  var opgeslagen = String(rij[pi]).trim();
  if (!opgeslagen || (opgeslagen !== pin && !(/^\d+$/.test(pin) && /^\d+$/.test(opgeslagen) && Number(opgeslagen) === Number(pin)))) return fout();
  cache.remove(kortKey); cache.remove(dagKey);
  var sleutel = Utilities.getUuid() + Utilities.getUuid();
  cache.put('controle_' + sleutel, String(rij[ni]), 21600); // 6 uur
  return { ok: true, controleSleutel: sleutel, naam: String(rij[ni]), afdeling: controleAfdelingVan_(String(rij[ni])) };
}
function controleWie_(sleutel) {
  if (!sleutel || String(sleutel).length < 40) return null;
  return CacheService.getScriptCache().get('controle_' + sleutel);
}

// Alles van één week (maandag 'van' t/m zondag) voor alle medewerkers.
function controleWeek_(van) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(van)) van = urenMaandag_(urenVandaag_());
  var dagen = [];
  for (var i = 0; i < 7; i++) dagen.push(urenPlusDagen_(van, i));
  var inWeek = function (d) { return dagen.indexOf(d) >= 0; };

  var mwT = beheerTabel_(beheerMwBlad_());
  var mk = function (n) { return beheerKolom_(mwT.kop, n); };
  var mni = mk(BEHEER_NAAM_KOLOM), mbi = mk(['bus']), mri = mk(['rol']), mii = mk(['bouwmakers id']);
  var medewerkers = mwT.rijen.filter(function (r) { return String(r[mni]).trim(); }).map(function (r) {
    return { naam: String(r[mni]).trim(), bus: mbi >= 0 ? String(r[mbi]) : '', rol: mri >= 0 ? String(r[mri]) : '', bmId: mii >= 0 ? String(r[mii]) : '' };
  });

  // Uren-tab
  var uren = [], ush = urenTab_(), un = ush.getLastRow();
  if (un > 1) ush.getRange(2, 1, un - 1, UREN_KOP.length).getValues().forEach(function (r) {
    var d = urenIso_(r[UR.datum]);
    if (!r[UR.id] || r[UR.status] === 'weg' || !inWeek(d)) return;
    uren.push({ id: String(r[UR.id]), wie: String(r[UR.wie]), datum: d, van: urenTijd_(r[UR.van]), tot: urenTijd_(r[UR.tot]), pauze: Number(r[UR.pauze]) || 0,
      uren: Number(r[UR.uren]) || 0, nr: String(r[UR.wo]), klant: String(r[UR.klant]), soort: String(r[UR.soort]), opm: String(r[UR.opm]), status: String(r[UR.status]) });
  });

  // Werkbonnen
  var werkbonnen = [], wb = urenTabel_('Werkbonnen');
  if (wb) {
    var k = function (n) { return urenKol_(wb.kop, n); };
    var w = { id: k(['werkbon', 'id']), wie: k(['medewerker']), datum: k(['datum']), begin: k(['begin']), eind: k(['eind']), pauze: k(['pauze (min)', 'pauze']),
      uren: k(['uren']), nr: k(['werkorder']), klant: k(['klant']), adres: k(['adres']), status: k(['status']) };
    wb.rijen.forEach(function (r) {
      var d = urenIso_(r[w.datum]);
      if (!inWeek(d)) return;
      if (w.status >= 0 && /geannuleerd|verwijderd|weg/i.test(String(r[w.status]))) return;
      werkbonnen.push({ id: String(r[w.id]), wie: String(r[w.wie]), datum: d, begin: w.begin >= 0 ? urenTijd_(r[w.begin]) : '', eind: w.eind >= 0 ? urenTijd_(r[w.eind]) : '',
        pauze: w.pauze >= 0 ? Number(r[w.pauze]) || 0 : 0, uren: Number(String(r[w.uren]).replace(',', '.')) || 0,
        nr: w.nr >= 0 ? String(r[w.nr]) : '', klant: w.klant >= 0 ? String(r[w.klant]) : '', adres: w.adres >= 0 ? String(r[w.adres]) : '' });
    });
  }

  // Planning (met Beheer-aanpassingen)
  var planning = [];
  (typeof planningRijen_ === 'function' ? planningRijen_() : []).forEach(function (o) {
    var d = urenIso_(o.Datum);
    if (!inWeek(d)) return;
    planning.push({ datum: d, start: urenTijd_(o.Start), eind: urenTijd_(o.Eind), wie: String(o.Medewerker || ''), mwId: String(o['Medewerker ID'] || ''), wo: String(o['Werkorder ID'] || ''),
      nr: String(o.Werkorder || ''), klant: String(o.Klant || ''), adres: String(o.Adres || ''), oms: String(o.Omschrijving || '').slice(0, 160) });
  });

  var maand = van.slice(0, 7);
  var verlofMaand = {};
  var verlof = controleLees_(CT.verlof).filter(function (r) {
    var afwezig = /vakantie|verlof|vrij|ziek|adv|atv|feestdag|snipper|dokter|tandarts|bijzonder|zorg/i.test(r.Soort) && !/eventueel/i.test(r.Soort);
    if (afwezig && (String(r.Datum).slice(0, 7) === maand || String(r.Datum).slice(0, 7) === dagen[6].slice(0, 7))) {
      var sl = String(r.Datum).slice(0, 7) + '|' + String(r['Medewerker ID']);
      verlofMaand[sl] = (verlofMaand[sl] || 0) + controleVerlofUren_(r.Start, r.Eind);
    }
    return inWeek(String(r.Datum));
  }).map(function (r) { return { datum: String(r.Datum), mwId: String(r['Medewerker ID']), wie: String(r.Medewerker), soort: String(r.Soort), start: String(r.Start), eind: String(r.Eind) }; });

  var rittenAlle = controleLees_(CT.ritten);
  var rittenTot = rittenAlle.reduce(function (m, r) { return String(r.Bijgewerkt) > m ? String(r.Bijgewerkt) : m; }, '');
  var ritten = rittenAlle.filter(function (r) { return inWeek(String(r.Datum)); }).map(function (r) {
    return { datum: String(r.Datum), voertuig: String(r.Voertuig), wie: String(r.Medewerker), kenteken: String(r.Kenteken), start: String(r.Start), eind: String(r.Eind),
      van: String(r.Van), naar: String(r.Naar), km: Number(r.Km) || 0, rijtijd: String(r.Rijtijd), stil: String(r.Stilstaan) };
  });

  var akkoord = controleLees_(CT.akkoord).filter(function (r) { return String(r.Week) === van; })
    .map(function (r) { return { wie: String(r.Medewerker), status: String(r.Status), opm: String(r.Opmerking), door: String(r.Door), tijd: String(r.Tijd) }; });

  var contract = controleContractLees_();

  var boekingen = controleBoekingen_().filter(function (b) { return inWeek(b.datum); });

  return { ok: true, van: van, dagen: dagen, vandaag: urenVandaag_(), medewerkers: medewerkers, boekingen: boekingen, uren: uren, werkbonnen: werkbonnen, planning: planning,
    verlof: verlof, verlofMaand: verlofMaand, ritten: ritten, rittenBijgewerkt: rittenTot, akkoord: akkoord, contract: contract, teams: controleTeams_(),
    planMaken: controlePlanLees_().filter(function (x) { return inWeek(x.datum) || (x.oud && inWeek(x.oud.datum)); }),
    ziek: typeof verlofAanvragen_ === 'function' ? verlofAanvragen_().filter(function (a) {
      return (a.status === 'ziek' || a.status === 'beter') && a.van <= dagen[6] && (!a.tot || a.tot >= dagen[0]);
    }).map(function (a) { return { wie: a.wie, van: a.van, tot: a.tot, status: a.status }; }) : [] };
}

function controleVerlofUren_(start, eind) {
  var a = String(start || '').match(/(\d{1,2}):(\d{2})/), b = String(eind || '').match(/(\d{1,2}):(\d{2})/);
  if (!a || !b) return 8;
  var min = (Number(b[1]) * 60 + Number(b[2])) - (Number(a[1]) * 60 + Number(a[2]));
  if (min >= 6 * 60) min -= 60; // pauze
  return Math.max(0, Math.round(min / 15) / 4);
}

function controleAkkoord_(req, door) {
  var week = String(req.week || ''), wie = String(req.wie || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || !wie) return { ok: false, fout: 'Week of medewerker ontbreekt.' };
  var status = ['akkoord', 'vraag', ''].indexOf(String(req.status)) >= 0 ? String(req.status) : '';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = controleTab_(CT.akkoord), n = sh.getLastRow();
    var w = n > 1 ? sh.getRange(2, 1, n - 1, CT.akkoord.kop.length).getDisplayValues() : [];
    var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
    var rij = [week, wie, status, controleVeilig_(String(req.opm || '').slice(0, 500)), door, nu];
    var plek = n + 1;
    for (var i = 0; i < w.length; i++) {
      if (w[i][0] === week && beheerNorm_(w[i][1]) === beheerNorm_(wie)) { plek = i + 2; break; }
    }
    var rng = sh.getRange(plek, 1, 1, rij.length);
    rng.setNumberFormat('@'); // als tekst: geen formules, geen datums
    rng.setValues([rij]);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

// Contracturen en verlof per maand (uit de verlofkaart, ingelezen op de pagina).
function controleContract_(regels) {
  var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var sh = controleTab_(CT.contract), n = sh.getLastRow();
  var rijen = regels.filter(function (r) { return r && String(r.wie || '').trim(); }).map(function (r) {
    var m = r.maand || {};
    return [controleVeilig_(String(r.wie).trim()), Number(r.week) || 0].concat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (i) { return Number(m[i]) || 0; }))
      .concat([nu, Number(r.recht) || 0, Number(r.vorig) || 0, Number(r.vakanties) || 0, Number(r.jaar) || '', Number(r.ouderdom) || 0]);
  });
  if (!rijen.length) return { ok: false, fout: 'Geen regels gevonden.' };
  sh.getRange(1, 1, 1, CT.contract.kop.length).setValues([CT.contract.kop]).setFontWeight('bold');
  if (n > 1) sh.getRange(2, 1, n - 1, Math.max(CT.contract.kop.length, sh.getLastColumn())).clearContent();
  sh.getRange(2, 1, rijen.length, CT.contract.kop.length).setValues(rijen);
  return { ok: true, aantal: rijen.length };
}


/* ---------- verlofkaart (automatisch) ---------- */
function controleContractLees_() {
  return controleLees_(CT.contract).map(function (r) {
    var m = {};
    ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'].forEach(function (x, i) { m[i + 1] = Number(String(r[x]).replace(',', '.')) || 0; });
    var g = function (k) { return Number(String(r[k] == null ? '' : r[k]).replace(',', '.')) || 0; };
    return { wie: String(r.Medewerker), week: g('Uren per week'), maand: m, bijgewerkt: String(r.Bijgewerkt),
      recht: g('Recht'), vorig: g('Vorig jaar'), vakanties: g('Vakanties gepland'), jaar: g('Jaar'), ouderdom: g('Ouderdom') };
  });
}

function controleBoekingen_() {
  return controleLees_(CT.boek).filter(function (r) { return r.ID && r.Soort !== 'weg'; }).map(function (r) {
    return { id: String(r.ID), datum: String(r.Datum), wie: String(r.Medewerker), uren: Number(String(r.Uren).replace(',', '.')) || 0, soort: String(r.Soort), opm: String(r.Opmerking), door: String(r.Door), tijd: String(r.Tijd) };
  });
}
// Afdelingen (VT/RT/IT...) uit Bouwmakers: hele tabblad vervangen.
function controleTeamsBewaar_(rijen) {
  var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var w = rijen.map(function (r) { return [controleVeilig_(r.mwId), controleVeilig_(r.wie), controleVeilig_(r.team), nu]; });
  if (!w.length) return { ok: true, aantal: 0 };
  var sh = controleTab_(CT.teams), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, CT.teams.kop.length).clearContent();
  sh.getRange(2, 1, w.length, CT.teams.kop.length).setValues(w);
  return { ok: true, aantal: w.length };
}
function controleTeams_() {
  return controleLees_(CT.teams).filter(function (r) { return r['Medewerker ID']; }).map(function (r) { return { mwId: String(r['Medewerker ID']), wie: String(r.Medewerker), team: String(r.Afdeling) }; });
}

// Alles wat de pagina nodig heeft om de verlofkaart van elk jaar zelf uit te rekenen.
function controleVerlofAlles_() {
  var mwT = beheerTabel_(beheerMwBlad_()), ni = beheerKolom_(mwT.kop, BEHEER_NAAM_KOLOM), ii = beheerKolom_(mwT.kop, ['bouwmakers id']);
  return {
    ok: true, vandaag: urenVandaag_(),
    medewerkers: mwT.rijen.filter(function (r) { return String(r[ni]).trim(); }).map(function (r) { return { naam: String(r[ni]).trim(), bmId: ii >= 0 ? String(r[ii]) : '' }; }),
    verlof: controleLees_(CT.verlof).map(function (r) { return { datum: String(r.Datum), mwId: String(r['Medewerker ID']), wie: String(r.Medewerker), soort: String(r.Soort), start: String(r.Start), eind: String(r.Eind) }; }),
    boekingen: controleBoekingen_(),
    recht: controleLees_(CT.recht).map(function (r) { return { jaar: Number(r.Jaar) || 0, wie: String(r.Medewerker), recht: Number(String(r.Recht).replace(',', '.')) || 0, opm: String(r.Opmerking), door: String(r.Door) }; }),
    contract: controleContractLees_(),
    teams: controleTeams_(),
    aanvragen: typeof verlofAanvragenMetPlanning_ === 'function' ? verlofAanvragenMetPlanning_() : [], // Verlof.gs
  };
}
// Verlof met de hand bijboeken (bijv. tekort aan uren) of weer weghalen (zacht: Soort = 'weg').
function controleVerlofBoek_(req, door) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = controleTab_(CT.boek), n = sh.getLastRow();
    var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
    if (req.weg) {
      var ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getDisplayValues() : [];
      for (var i = 0; i < ids.length; i++) if (ids[i][0] === String(req.weg)) { var c = sh.getRange(i + 2, 5, 1, 4); c.setNumberFormat('@'); c.setValues([['weg', '', door, nu]]); return { ok: true }; }
      return { ok: false, fout: 'Boeking niet gevonden.' };
    }
    var datum = String(req.datum || ''), wie = String(req.wie || '').trim(), uren = Number(String(req.uren).replace(',', '.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || !wie || !isFinite(uren) || !uren || Math.abs(uren) > 400) return { ok: false, fout: 'Datum, collega of uren klopt niet.' };
    var rij = ['VB-' + Date.now().toString(36), datum, controleVeilig_(wie), String(uren), controleVeilig_(String(req.soort || 'Verlof').slice(0, 40)), controleVeilig_(String(req.opm || '').slice(0, 200)), door, nu];
    var rng = sh.getRange(n + 1, 1, 1, rij.length); rng.setNumberFormat('@'); rng.setValues([rij]);
    return { ok: true, id: rij[0] };
  } finally { lock.releaseLock(); }
}
// Jaarrecht per collega vastleggen (overschrijft de berekening).
function controleRecht_(req, door) {
  var jaar = Number(req.jaar), wie = String(req.wie || '').trim(), recht = Number(String(req.recht).replace(',', '.'));
  if (!(jaar > 2000) || !wie || !isFinite(recht)) return { ok: false, fout: 'Jaar, collega of recht klopt niet.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = controleTab_(CT.recht), n = sh.getLastRow(), w = n > 1 ? sh.getRange(2, 1, n - 1, 2).getDisplayValues() : [];
    var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm'), plek = n + 1;
    for (var i = 0; i < w.length; i++) if (Number(w[i][0]) === jaar && beheerNorm_(w[i][1]) === beheerNorm_(wie)) { plek = i + 2; break; }
    var rij = [String(jaar), controleVeilig_(wie), String(recht), controleVeilig_(String(req.opm || '').slice(0, 200)), door, nu];
    var rng = sh.getRange(plek, 1, 1, rij.length); rng.setNumberFormat('@'); rng.setValues([rij]);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- planning maken (gaat via de iMac-sync naar de Bouwmakers-planning) ----------
 * Soort: nieuw (nieuwe regel), wijzig (bestaande regel andere tijd/werkorder), weg (bestaande regel weghalen).
 * Oud = de regel zoals hij nu in Bouwmakers staat (datum, start, eind, mwId, wo); daarmee zoekt de sync hem op.
 * Status: nieuw -> in Bouwmakers / fout (gezet door de sync), of ingetrokken (op de pagina). */
function controlePlanLees_() {
  return controleLees_(CT.plan).filter(function (r) { return r.ID; }).map(function (r) {
    var oud = null; try { oud = r.Oud ? JSON.parse(r.Oud) : null; } catch (e) { oud = null; }
    return { id: String(r.ID), tijd: String(r.Tijd), door: String(r.Door), soort: String(r.Soort), datum: String(r.Datum), start: String(r.Start), eind: String(r.Eind),
      mwId: String(r['Medewerker ID']), wie: String(r.Medewerker), wo: String(r['Werkorder ID']), nr: String(r.Werkorder), klant: String(r.Klant), oud: oud,
      opm: String(r.Opmerking), status: String(r.Status), melding: String(r.Melding) };
  });
}
function controlePlanWerkorders_() {
  var t = urenTabel_('Werkorders');
  if (!t) return { ok: true, werkorders: [] };
  var k = function (n) { return urenKol_(t.kop, n); };
  var ii = k(['id', 'werkorder id', 'werkorderid']), ni = k(['nummer', 'nr', 'werkordernummer', 'werkorder nr', 'werkorder', 'code']),
    ki = k(['klant', 'relatie', 'klantnaam']), ai = k(['adres']), pi = k(['plaats']), ti = k(['titel', 'omschrijving']);
  var g = function (r, i) { return i >= 0 ? String(r[i] || '') : ''; };
  return { ok: true, werkorders: t.rijen.filter(function (r) { return g(r, ii); }).map(function (r) {
    return { id: g(r, ii), nr: g(r, ni), klant: g(r, ki), adres: g(r, ai), plaats: g(r, pi), titel: g(r, ti).slice(0, 80) };
  }) };
}
function controlePlanBewaar_(req, door) {
  var soort = ['nieuw', 'wijzig', 'weg'].indexOf(String(req.soort)) >= 0 ? String(req.soort) : '';
  var datum = String(req.datum || ''), start = String(req.start || ''), eind = String(req.eind || '');
  var tijd = /^\d{1,2}:\d{2}$/;
  if (!soort) return { ok: false, fout: 'Onbekende soort.' };
  if (!req.mwId) return { ok: false, fout: 'Deze collega heeft geen Bouwmakers-nummer.' };
  if (soort !== 'weg') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || !tijd.test(start) || !tijd.test(eind) || eind <= start) return { ok: false, fout: 'Datum of tijden kloppen niet.' };
    if (!req.wo) return { ok: false, fout: 'Kies een werkorder.' };
  }
  var oud = req.oud && typeof req.oud === 'object' ? { datum: String(req.oud.datum || ''), start: String(req.oud.start || ''), eind: String(req.oud.eind || ''), mwId: String(req.oud.mwId || ''), wo: String(req.oud.wo || '') } : null;
  if (soort !== 'nieuw' && !oud) return { ok: false, fout: 'Oude regel ontbreekt.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
    var id = 'PL-' + Date.now().toString(36);
    var rij = [id, nu, controleVeilig_(door), soort, soort === 'weg' ? oud.datum : datum, soort === 'weg' ? oud.start : start, soort === 'weg' ? oud.eind : eind,
      String(req.mwId), controleVeilig_(String(req.wie || '')), String(req.wo || (oud && oud.wo) || ''), controleVeilig_(String(req.nr || '')), controleVeilig_(String(req.klant || '').slice(0, 120)),
      oud ? JSON.stringify(oud) : '', controleVeilig_(String(req.opm || '').slice(0, 300)), 'nieuw', ''];
    var sh = controleTab_(CT.plan), rng = sh.getRange(sh.getLastRow() + 1, 1, 1, rij.length);
    rng.setNumberFormat('@'); rng.setValues([rij]);
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}
// Nog niet gesynct? Dan kan de regel weer ingetrokken worden.
function controlePlanIntrekken_(req, door) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = controleTab_(CT.plan), n = sh.getLastRow();
    if (n < 2) return { ok: false, fout: 'Niet gevonden.' };
    var w = sh.getRange(2, 1, n - 1, CT.plan.kop.length).getDisplayValues();
    for (var i = 0; i < w.length; i++) {
      if (w[i][0] !== String(req.id || '')) continue;
      if (w[i][14] !== 'nieuw' && w[i][14] !== 'fout') return { ok: false, fout: 'Staat al in Bouwmakers. Pas het daar aan, of plan het opnieuw.' };
      sh.getRange(i + 2, 15, 1, 2).setNumberFormat('@').setValues([['ingetrokken', 'Ingetrokken door ' + door]]);
      return { ok: true };
    }
    return { ok: false, fout: 'Niet gevonden.' };
  } finally { lock.releaseLock(); }
}
function controlePlanMarkeer_(resultaten) {
  var sh = controleTab_(CT.plan), n = sh.getLastRow();
  if (n < 2) return { ok: true, aantal: 0 };
  var ids = sh.getRange(2, 1, n - 1, 1).getDisplayValues().map(function (r) { return r[0]; }), tel = 0;
  resultaten.forEach(function (x) {
    var i = ids.indexOf(String(x.id || ''));
    if (i < 0) return;
    sh.getRange(i + 2, 15, 1, 2).setNumberFormat('@').setValues([[x.ok ? 'in Bouwmakers' : 'fout', controleVeilig_(String(x.melding || '').slice(0, 300))]]);
    tel++;
  });
  return { ok: true, aantal: tel };
}

/* ---------- hulp ---------- */
// Tekst die met = + @ begint nooit als formule laten uitvoeren.
function controleVeilig_(s) { return String(s).replace(/^[=+@]+/, ''); }
function controleTab_(def) {
  var ss = urenSs_(), sh = ss.getSheetByName(def.naam);
  if (!sh) {
    sh = ss.insertSheet(def.naam);
    sh.appendRow(def.kop);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, def.kop.length).setFontWeight('bold');
  }
  return sh;
}
function controleLees_(def) {
  var ss = urenSs_(), sh = ss.getSheetByName(def.naam);
  if (!sh || sh.getLastRow() < 2) return [];
  var w = sh.getDataRange().getDisplayValues(), kop = w[0];
  return w.slice(1).map(function (r) { var o = {}; kop.forEach(function (k, i) { o[k] = r[i]; }); return o; });
}

/* Proef vanuit de editor: logt hoeveel er van deze week gevonden wordt. */
function testControle() {
  var r = controleWeek_('');
  console.log('Week ' + r.van + ': ' + r.medewerkers.length + ' medewerkers, ' + r.uren.length + ' urenregels, ' + r.werkbonnen.length + ' werkbonnen, ' +
    r.planning.length + ' planning, ' + r.verlof.length + ' verlof, ' + r.ritten.length + ' ritten, ' + r.contract.length + ' contracten');
  console.log('Controleurs: ' + controleLijst_().join(', '));
}
