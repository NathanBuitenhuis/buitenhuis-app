/* Beheer.gs – beheerdersscherm in de app (alleen voor beheerders).
 *
 * Zet dit als NIEUW scriptbestand "Beheer" naast Code.gs in het Apps Script-project.
 *
 * In Code.gs, in function verwerk_(req), als EERSTE regel (boven "if (req.sync)"):
 *   if (String(req.actie || '').indexOf('beheer') === 0) return beheerActie_(req);
 * Daarna: Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 *
 * Planning: de sync uit Bouwmakers vervangt het tabblad Planning steeds helemaal. Wijzigingen uit
 * de Beheer-tab gaan daarom naar het tabblad "Planning aanpassingen" (maakt hij zelf aan) en worden
 * over de Bouwmakers-planning heen gelegd. Daarvoor in Code.gs bij data_ en bij de werkbon
 * rijen_('Planning') vervangen door planningRijen_()  (NIET bij vervang_('Planning', ...) van de sync).
 *
 * Optioneel (Projectinstellingen > Scripteigenschappen):
 *   BEHEERDERS               = Nathan Buitenhuis,Erik-Jan   (wie in de Beheer-tab mag; standaard deze twee)
 *   BEHEER_BLAD_MEDEWERKERS  = naam van het tabblad met inlognamen/pincodes (anders zoekt hij zelf)
 *   BEHEER_BLAD_PLANNING     = naam van het tabblad met de planning (standaard "Planning")
 *   SHEET_ID                 = alleen nodig als dit script niet aan de Sheet vastzit
 *
 * Veiligheid: elke beheer-actie wordt hier op de server gecontroleerd. De beheerder logt
 * in de Beheer-tab opnieuw in met eigen naam + pincode; dat geeft een beheer-sleutel die
 * 2 uur geldig is (alleen in het geheugen van de app). Na 5 foute pogingen 15 min dicht,
 * na 10 binnen 6 uur 6 uur dicht, en na 20 foute beheer-pogingen (alle namen samen) 10 min dicht.
 */

var BEHEER_STANDAARD = ['Nathan Buitenhuis', 'Erik-Jan'];
var BEHEER_MW_BLADEN = ['Medewerkers', 'Monteurs', 'Gebruikers', 'Personeel', 'Inlog', 'Logins'];
var BEHEER_NAAM_KOLOM = ['naam', 'inlognaam', 'gebruikersnaam', 'gebruiker', 'voornaam', 'medewerker'];
var BEHEER_PIN_KOLOM = ['pin', 'pincode', 'wachtwoord', 'code', 'password'];

function beheerDoPost_(req) {
  var uit;
  try { uit = beheerActie_(req); } catch (err) {
    console.error('Beheer fout: ' + (err && err.stack || err));
    uit = { ok: false, fout: 'Fout op de server: ' + (err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(uit)).setMimeType(ContentService.MimeType.JSON);
}

function beheerActie_(req) {
  var a = req.actie;
  if (a === 'beheerCheck') return { ok: true, beheerder: beheerIsBeheerder_(req.naam) };
  if (a === 'beheerLogin') return beheerLogin_(req);
  var wie = beheerWie_(req.beheerSleutel);
  if (!wie) return { ok: false, beheerOpnieuw: true, fout: 'Log opnieuw in bij Beheer.' };
  if (a === 'beheerMedewerkers') return beheerLeesBlad_(beheerMwBlad_(), 'mw');
  if (a === 'beheerPlanning') return planLees_();
  if (req.soort === 'plan') {
    if (a === 'beheerOpslaan') return planOpslaan_(req, wie);
    if (a === 'beheerToevoegen') return planNieuw_(req, wie);
    if (a === 'beheerVerwijder') return planWeg_(req, wie);
    if (a === 'beheerTerugzetten') return planTerug_(req, wie);
  }
  if (a === 'beheerOpslaan') return beheerOpslaan_(req, wie);
  if (a === 'beheerToevoegen') return beheerToevoegen_(req, wie);
  return { ok: false, fout: 'Onbekende beheer-actie' };
}

/* ---------- wie is beheerder ---------- */
function beheerNorm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9à-ÿ]/g, ''); }
function beheerLijst_() {
  var p = PropertiesService.getScriptProperties().getProperty('BEHEERDERS');
  return p ? p.split(',').map(function (x) { return x.trim(); }).filter(String) : BEHEER_STANDAARD;
}
function beheerIsBeheerder_(naam) {
  var n = beheerNorm_(naam);
  if (!n) return false;
  return beheerLijst_().some(function (b) { return beheerNorm_(b) === n || beheerNorm_(b.split(' ')[0]) === n; });
}

function beheerLogin_(req) {
  var naam = String(req.naam || '').trim(), pin = String(req.pin || '').trim();
  var cache = CacheService.getScriptCache();
  // Teller op de echte naam uit de lijst, zodat "Nathan" en "Nathan Buitenhuis" niet elk eigen pogingen krijgen.
  var vast = beheerLijst_().filter(function (b) { var n = beheerNorm_(naam); return n && (beheerNorm_(b) === n || beheerNorm_(b.split(' ')[0]) === n); })[0];
  var k = beheerNorm_(vast || naam).slice(0, 40);
  var kortKey = 'beheerslot_' + k, dagKey = 'beheerdag_' + k, globKey = 'beheerslot_globaal';
  var kort = Number(cache.get(kortKey) || 0), dag = Number(cache.get(dagKey) || 0), glob = Number(cache.get(globKey) || 0);
  if (glob >= 20) return { ok: false, fout: 'Beheer-inloggen is even geblokkeerd. Probeer het over 10 minuten opnieuw.' };
  if (dag >= 10) return { ok: false, fout: 'Te vaak fout. Beheer is voor deze naam 6 uur dicht.' };
  if (kort >= 5) return { ok: false, fout: 'Te vaak fout. Probeer het over 15 minuten opnieuw.' };
  var fout = function () {
    cache.put(kortKey, String(kort + 1), 900);
    cache.put(dagKey, String(dag + 1), 21600);
    cache.put(globKey, String(glob + 1), 600);
    Utilities.sleep(800);
    return { ok: false, fout: 'Naam of pincode klopt niet, of je bent geen beheerder.' };
  };
  if (!naam || !pin || !vast) return fout();
  var t = beheerTabel_(beheerMwBlad_());
  var ni = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM), pi = beheerKolom_(t.kop, BEHEER_PIN_KOLOM);
  if (ni < 0 || pi < 0) return { ok: false, fout: 'Kolom naam of pincode niet gevonden in tabblad "' + t.blad.getName() + '".' };
  var rij = t.rijen.filter(function (r) { var n = beheerNorm_(r[ni]); return n === beheerNorm_(naam) || n === beheerNorm_(vast); })[0];
  if (!rij) return fout();
  var opgeslagen = String(rij[pi]).trim();
  if (beheerLijktHash_(opgeslagen)) return { ok: false, fout: 'Pincodes zijn versleuteld opgeslagen; Beheer.gs moet daarop aangepast worden.' };
  if (!opgeslagen || (opgeslagen !== pin && !(/^\d+$/.test(pin) && /^\d+$/.test(opgeslagen) && Number(opgeslagen) === Number(pin)))) return fout();
  cache.remove(kortKey); cache.remove(dagKey);
  var sleutel = Utilities.getUuid() + Utilities.getUuid();
  cache.put('beheer_' + sleutel, String(rij[ni]), 7200);
  console.log('Beheer: ' + String(rij[ni]) + ' ingelogd');
  return { ok: true, beheerSleutel: sleutel, naam: String(rij[ni]) };
}
function beheerWie_(sleutel) {
  if (!sleutel || String(sleutel).length < 40) return null;
  return CacheService.getScriptCache().get('beheer_' + sleutel);
}
function beheerLijktHash_(s) { return /^[a-f0-9]{32,}$/i.test(s) || (/^[A-Za-z0-9+\/=_-]{24,}$/.test(s) && !/^\d+$/.test(s)); }

/* ---------- bladen ---------- */
function beheerBoek_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
function beheerZoekBlad_(namen) {
  var boek = beheerBoek_(), bladen = boek.getSheets();
  for (var i = 0; i < namen.length; i++) {
    for (var j = 0; j < bladen.length; j++) if (beheerNorm_(bladen[j].getName()) === beheerNorm_(namen[i])) return bladen[j];
  }
  return null;
}
function beheerMwBlad_() {
  var eigen = PropertiesService.getScriptProperties().getProperty('BEHEER_BLAD_MEDEWERKERS');
  var b = beheerZoekBlad_(eigen ? [eigen] : BEHEER_MW_BLADEN);
  if (!b) throw new Error('Tabblad met medewerkers niet gevonden. Zet scripteigenschap BEHEER_BLAD_MEDEWERKERS.');
  return b;
}
function beheerPlanBlad_() {
  var eigen = PropertiesService.getScriptProperties().getProperty('BEHEER_BLAD_PLANNING');
  var b = beheerZoekBlad_([eigen || 'Planning']);
  if (!b) throw new Error('Tabblad planning niet gevonden. Zet scripteigenschap BEHEER_BLAD_PLANNING.');
  return b;
}
function beheerTabel_(blad) {
  var w = blad.getDataRange().getValues();
  return { blad: blad, kop: (w[0] || []).map(String), rijen: w.slice(1) };
}
function beheerKolom_(kop, namen) {
  for (var i = 0; i < namen.length; i++) {
    for (var j = 0; j < kop.length; j++) if (beheerNorm_(kop[j]) === beheerNorm_(namen[i])) return j;
  }
  return -1;
}

/* Datum/tijd netjes als tekst naar de app; terug als echte datum. */
function beheerTekst_(v) {
  if (v instanceof Date) {
    var tz = Session.getScriptTimeZone();
    if (v.getFullYear() < 1901) return Utilities.formatDate(v, tz, 'HH:mm');
    var tijd = Utilities.formatDate(v, tz, 'HH:mm');
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd') + (tijd !== '00:00' ? ' ' + tijd : '');
  }
  return v == null ? '' : String(v);
}
function beheerWaarde_(tekst, oud) {
  tekst = String(tekst == null ? '' : tekst).trim();
  if (oud instanceof Date && tekst) {
    var m = tekst.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0));
    var t = tekst.match(/^(\d{1,2})[:.](\d{2})$/);
    if (t) return new Date(1899, 11, 30, Number(t[1]), Number(t[2]));
  }
  // Code.gs bewaart datum/tijd/pincode als tekst: zo laten, anders maakt Sheets er een datum of getal van
  if (typeof oud === 'string' && /^[\d\s:\/.,-]+$/.test(tekst)) return "'" + tekst;
  if (typeof oud === 'number' && tekst !== '' && !isNaN(Number(tekst.replace(',', '.'))) && !/^0\d/.test(tekst)) return Number(tekst.replace(',', '.'));
  // tekst die met = begint niet als formule laten uitvoeren
  return /^[=+@-]/.test(tekst) && !/^-?\d/.test(tekst) ? "'" + tekst : tekst;
}

/* ---------- lezen ---------- */
function beheerLeesBlad_(blad, soort) {
  var t = beheerTabel_(blad);
  var rijen = t.rijen.map(function (r, i) { return { rij: i + 2, w: r.map(beheerTekst_) }; })
    .filter(function (r) { return r.w.some(function (x) { return x !== ''; }); });
  var uit = { ok: true, blad: blad.getName(), kop: t.kop };
  if (soort === 'mw') {
    var pi = beheerKolom_(t.kop, BEHEER_PIN_KOLOM);
    uit.naamKolom = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM);
    uit.pinKolom = pi;
    uit.versleuteld = pi >= 0 && rijen.some(function (r) { return beheerLijktHash_(String(r.w[pi])); });
  } else {
    // planning: vanaf 14 dagen terug, op datum gesorteerd
    var di = -1;
    t.kop.forEach(function (k, j) { if (di < 0 && /datum|dag/.test(beheerNorm_(k))) di = j; });
    uit.datumKolom = di;
    if (di >= 0) {
      var grens = Utilities.formatDate(new Date(Date.now() - 14 * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      rijen = rijen.filter(function (r) { return !/^\d{4}-/.test(r.w[di]) || r.w[di] >= grens; });
      rijen.sort(function (a, b) { return a.w[di] < b.w[di] ? -1 : a.w[di] > b.w[di] ? 1 : 0; });
    }
    if (rijen.length > 400) rijen = rijen.slice(0, 400);
  }
  uit.rijen = rijen;
  return uit;
}

/* ---------- schrijven ---------- */
function beheerDoelBlad_(soort) { return soort === 'mw' ? beheerMwBlad_() : soort === 'plan' ? beheerPlanBlad_() : null; }

function beheerOpslaan_(req, wie) {
  var blad = beheerDoelBlad_(req.soort);
  if (!blad) return { ok: false, fout: 'Onbekend blad' };
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var t = beheerTabel_(blad), rij = Number(req.rij);
    if (!(rij >= 2) || rij > t.rijen.length + 1) return { ok: false, fout: 'Regel bestaat niet meer. Laad opnieuw.' };
    var nu = t.rijen[rij - 2];
    if (JSON.stringify(nu.map(beheerTekst_)) !== JSON.stringify(req.was || [])) return { ok: false, fout: 'Deze regel is intussen veranderd. Laad opnieuw en probeer het nog eens.' };
    if (req.soort === 'mw') {
      var pi = beheerKolom_(t.kop, BEHEER_PIN_KOLOM);
      if (pi >= 0 && beheerLijktHash_(String(nu[pi]))) return { ok: false, fout: 'Pincodes zijn versleuteld; aanpassen kan zo nog niet.' };
      if (pi >= 0 && req.waarden[pi] !== undefined && !/^\d{4,6}$/.test(String(req.waarden[pi]).trim())) return { ok: false, fout: 'Pincode moet 4 tot 6 cijfers zijn.' };
    }
    var nieuw = nu.map(function (oud, j) { return req.waarden[j] === undefined ? oud : beheerWaarde_(req.waarden[j], oud); });
    blad.getRange(rij, 1, 1, nieuw.length).setValues([nieuw]);
    // Pincode als tekst bewaren zodat een 0 vooraan blijft
    if (req.soort === 'mw') { var p = beheerKolom_(t.kop, BEHEER_PIN_KOLOM); if (p >= 0) blad.getRange(rij, p + 1).setNumberFormat('@').setValue(String(req.waarden[p] !== undefined ? req.waarden[p] : nu[p]).trim()); }
    console.log('Beheer: ' + wie + ' wijzigde ' + blad.getName() + ' regel ' + rij);
    return { ok: true, melding: 'Opgeslagen' };
  } finally { slot.releaseLock(); }
}

function beheerToevoegen_(req, wie) {
  var blad = beheerDoelBlad_(req.soort);
  if (!blad) return { ok: false, fout: 'Onbekend blad' };
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var t = beheerTabel_(blad), voorbeeld = t.rijen[t.rijen.length - 1] || [];
    var pi = req.soort === 'mw' ? beheerKolom_(t.kop, BEHEER_PIN_KOLOM) : -1;
    if (pi >= 0 && !/^\d{4,6}$/.test(String(req.waarden[pi] || '').trim())) return { ok: false, fout: 'Pincode moet 4 tot 6 cijfers zijn.' };
    var nieuw = t.kop.map(function (k, j) { return beheerWaarde_(req.waarden[j], voorbeeld[j]); });
    blad.appendRow(nieuw);
    if (pi >= 0) blad.getRange(blad.getLastRow(), pi + 1).setNumberFormat('@').setValue(String(req.waarden[pi]).trim());
    console.log('Beheer: ' + wie + ' voegde regel toe aan ' + blad.getName());
    return { ok: true, melding: 'Toegevoegd' };
  } finally { slot.releaseLock(); }
}

function beheerVerwijder_(req, wie) {
  if (req.soort !== 'plan') return { ok: false, fout: 'Alleen planningsregels kunnen hier weg.' };
  var blad = beheerPlanBlad_();
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var t = beheerTabel_(blad), rij = Number(req.rij);
    if (!(rij >= 2) || rij > t.rijen.length + 1) return { ok: false, fout: 'Regel bestaat niet meer. Laad opnieuw.' };
    if (JSON.stringify(t.rijen[rij - 2].map(beheerTekst_)) !== JSON.stringify(req.was || [])) return { ok: false, fout: 'Deze regel is intussen veranderd. Laad opnieuw.' };
    blad.deleteRow(rij);
    console.log('Beheer: ' + wie + ' verwijderde planningsregel ' + rij + ': ' + JSON.stringify(req.was));
    return { ok: true, melding: 'Verwijderd' };
  } finally { slot.releaseLock(); }
}

/* ---------- planning met aanpassingen ----------
 * Tabblad "Planning aanpassingen": per regel een Sleutel (welke Bouwmakers-regel), Soort
 * (wijzig / weg / nieuw), de planningvelden, wie en wanneer. De sync raakt dit tabblad niet aan.
 */
var PLAN_AANP = 'Planning aanpassingen';
var PLAN_VELDEN = ['Datum', 'Start', 'Eind', 'Medewerker ID', 'Medewerker', 'Werkorder ID', 'Werkorder', 'Klant', 'Adres', 'Omschrijving'];
var PLAN_AANP_KOP = ['Sleutel', 'Soort'].concat(PLAN_VELDEN, ['Door', 'Tijd']);

function planAanpBlad_() {
  var boek = beheerBoek_(), b = boek.getSheetByName(PLAN_AANP);
  if (!b) {
    b = boek.insertSheet(PLAN_AANP);
    b.getRange(1, 1, 1, PLAN_AANP_KOP.length).setValues([PLAN_AANP_KOP]).setFontWeight('bold');
    b.setFrozenRows(1);
    b.getRange('A:L').setNumberFormat('@');
  }
  return b;
}
function planSleutel_(p) {
  return [beheerTekst_(p.Datum), beheerTekst_(p.Start), String(p['Medewerker ID'] == null ? '' : p['Medewerker ID']), String(p['Werkorder ID'] == null ? '' : p['Werkorder ID'])].join('|');
}
function planObjecten_(blad) {
  var w = blad.getDataRange().getValues(), kop = (w.shift() || []).map(String);
  return w.map(function (r, i) {
    var o = { _rij: i + 2 };
    kop.forEach(function (k, j) { o[k] = r[j]; });
    return o;
  }).filter(function (o) { return kop.some(function (k) { return o[k] !== '' && o[k] != null; }); });
}
function planAanpassingen_() {
  var lijst = planObjecten_(planAanpBlad_()), per = {};
  lijst.forEach(function (a) { per[String(a.Sleutel)] = a; });
  return { lijst: lijst, per: per };
}

/* Gebruik in Code.gs in plaats van rijen_('Planning'): zelfde soort objecten, met de aanpassingen erin. */
function planningRijen_() {
  try { return planSamen_().map(function (x) { return x.o; }); } catch (err) {
    // Gaat er iets mis met de aanpassingen, dan in elk geval de gewone planning laten zien
    console.error('Planning aanpassingen fout: ' + (err && err.stack || err));
    return planObjecten_(beheerPlanBlad_()).map(function (o) { delete o._rij; return o; });
  }
}

function planSamen_(metWeg) {
  var basis = planObjecten_(beheerPlanBlad_()), aanp = planAanpassingen_(), uit = [];
  basis.forEach(function (o) {
    var sl = planSleutel_(o), a = aanp.per[sl];
    if (a && String(a.Soort) === 'weg' && !metWeg) return;
    var n = {};
    Object.keys(o).forEach(function (k) { if (k !== '_rij') n[k] = o[k]; });
    if (a && String(a.Soort) === 'wijzig') PLAN_VELDEN.forEach(function (k) { n[k] = a[k]; });
    uit.push({ sleutel: sl, status: a ? (String(a.Soort) === 'weg' ? 'weg' : 'aangepast') : 'bouwmakers', o: n });
  });
  var ids = null;
  aanp.lijst.forEach(function (a) {
    if (String(a.Soort) !== 'nieuw') return;
    var n = {};
    PLAN_VELDEN.forEach(function (k) { n[k] = a[k]; });
    // Medewerker ID leeg? Dan opzoeken op naam (de app koppelt monteurs op dat ID)
    if (!String(n['Medewerker ID'] || '').trim() && String(n.Medewerker || '').trim()) {
      if (!ids) { ids = {}; planObjecten_(beheerMwBlad_()).forEach(function (m) { ids[beheerNorm_(m.Naam)] = String(m['Bouwmakers ID'] || ''); }); }
      n['Medewerker ID'] = ids[beheerNorm_(n.Medewerker)] || '';
    }
    uit.push({ sleutel: String(a.Sleutel), status: 'nieuw', o: n });
  });
  return uit;
}

function planLees_() {
  var grens = Utilities.formatDate(new Date(Date.now() - 14 * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var rijen = planSamen_(true).map(function (x) {
    return { rij: x.sleutel, status: x.status, w: PLAN_VELDEN.map(function (k) { return beheerTekst_(x.o[k]); }) };
  }).filter(function (r) { return !/^\d{4}-/.test(r.w[0]) || r.w[0] >= grens; });
  rijen.sort(function (a, b) { var x = a.w[0] + a.w[1] + a.w[4], y = b.w[0] + b.w[1] + b.w[4]; return x < y ? -1 : x > y ? 1 : 0; });
  return { ok: true, blad: 'Planning', kop: PLAN_VELDEN, datumKolom: 0, rijen: rijen.slice(0, 400), aanpassingen: true };
}

function planHuidig_(sleutel) {
  return planSamen_(true).filter(function (x) { return x.sleutel === String(sleutel); })[0] || null;
}
function planTekstRij_(waarden, oud) {
  return PLAN_VELDEN.map(function (k, j) {
    var v = waarden[j] !== undefined ? waarden[j] : (oud ? beheerTekst_(oud[k]) : '');
    return "'" + String(v == null ? '' : v).trim();
  });
}
function planSchrijf_(sleutel, soort, velden, wie) {
  var blad = planAanpBlad_(), aanp = planAanpassingen_(), a = aanp.per[String(sleutel)];
  var rij = [String(sleutel), soort].concat(velden, [wie, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')]);
  if (a) blad.getRange(a._rij, 1, 1, rij.length).setValues([rij]);
  else blad.appendRow(rij);
}
function planControle_(req) {
  var x = planHuidig_(req.rij);
  if (!x) return { fout: { ok: false, fout: 'Regel bestaat niet meer. Laad opnieuw.' } };
  var nu = PLAN_VELDEN.map(function (k) { return beheerTekst_(x.o[k]); });
  if (JSON.stringify(nu) !== JSON.stringify(req.was || [])) return { fout: { ok: false, fout: 'Deze regel is intussen veranderd. Laad opnieuw en probeer het nog eens.' } };
  return { x: x };
}
function planDatumOk_(waarden) {
  var d = waarden[0];
  if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(d).trim())) return 'Datum moet zo: 2026-12-31';
  var tijd = [waarden[1], waarden[2]].filter(function (t) { return t !== undefined && String(t).trim() !== ''; });
  if (tijd.some(function (t) { return !/^\d{2}:\d{2}$/.test(String(t).trim()); })) return 'Tijd moet zo: 08:00';
  return '';
}

function planOpslaan_(req, wie) {
  var f = planDatumOk_(req.waarden || {}); if (f) return { ok: false, fout: f };
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var c = planControle_(req); if (c.fout) return c.fout;
    planSchrijf_(c.x.sleutel, c.x.status === 'nieuw' ? 'nieuw' : 'wijzig', planTekstRij_(req.waarden || {}, c.x.o), wie);
    return { ok: true, melding: 'Opgeslagen (blijft staan na de sync)' };
  } finally { slot.releaseLock(); }
}
function planNieuw_(req, wie) {
  var w = req.waarden || {};
  if (!w[0]) return { ok: false, fout: 'Vul in elk geval een datum in.' };
  var f = planDatumOk_(w); if (f) return { ok: false, fout: f };
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    planSchrijf_('nieuw-' + Utilities.getUuid().slice(0, 8), 'nieuw', planTekstRij_(w, null), wie);
    return { ok: true, melding: 'Toegevoegd' };
  } finally { slot.releaseLock(); }
}
function planWeg_(req, wie) {
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var c = planControle_(req); if (c.fout) return c.fout;
    if (c.x.status === 'nieuw') {
      planAanpBlad_().deleteRow(planAanpassingen_().per[c.x.sleutel]._rij);
    } else {
      planSchrijf_(c.x.sleutel, 'weg', planTekstRij_({}, c.x.o), wie);
    }
    return { ok: true, melding: 'Verwijderd uit de app-planning' };
  } finally { slot.releaseLock(); }
}
function planTerug_(req, wie) {
  var slot = LockService.getScriptLock(); slot.waitLock(20000);
  try {
    var a = planAanpassingen_().per[String(req.rij)];
    if (!a || String(a.Soort) === 'nieuw') return { ok: false, fout: 'Niets om terug te zetten.' };
    planAanpBlad_().deleteRow(a._rij);
    console.log('Beheer: ' + wie + ' zette planning terug naar Bouwmakers: ' + req.rij);
    return { ok: true, melding: 'Terug naar Bouwmakers' };
  } finally { slot.releaseLock(); }
}
