/* Beheer.gs – beheerdersscherm in de app (alleen voor beheerders).
 *
 * Zet dit als NIEUW scriptbestand "Beheer" naast Code.gs in het Apps Script-project.
 *
 * In Code.gs, in function verwerk_(req), als EERSTE regel (boven "if (req.sync)"):
 *   if (String(req.actie || '').indexOf('beheer') === 0) return beheerActie_(req);
 * Daarna: Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 *
 * Optioneel (Projectinstellingen > Scripteigenschappen):
 *   BEHEERDERS               = Nathan Buitenhuis,Erik-Jan   (wie in de Beheer-tab mag; standaard deze twee)
 *   BEHEER_BLAD_MEDEWERKERS  = naam van het tabblad met inlognamen/pincodes (anders zoekt hij zelf)
 *   BEHEER_BLAD_PLANNING     = naam van het tabblad met de planning (standaard "Planning")
 *   SHEET_ID                 = alleen nodig als dit script niet aan de Sheet vastzit
 *
 * Veiligheid: elke beheer-actie wordt hier op de server gecontroleerd. De beheerder logt
 * in de Beheer-tab opnieuw in met eigen naam + pincode; dat geeft een beheer-sleutel die
 * 2 uur geldig is (alleen in het geheugen van de app). Na 5 foute pogingen 15 min dicht.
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
  if (a === 'beheerPlanning') return beheerLeesBlad_(beheerPlanBlad_(), 'plan');
  if (a === 'beheerOpslaan') return beheerOpslaan_(req, wie);
  if (a === 'beheerToevoegen') return beheerToevoegen_(req, wie);
  if (a === 'beheerVerwijder') return beheerVerwijder_(req, wie);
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
  var cache = CacheService.getScriptCache(), slotKey = 'beheerslot_' + beheerNorm_(naam);
  var fouten = Number(cache.get(slotKey) || 0);
  if (fouten >= 5) return { ok: false, fout: 'Te vaak fout. Probeer het over 15 minuten opnieuw.' };
  var fout = function () { cache.put(slotKey, String(fouten + 1), 900); return { ok: false, fout: 'Naam of pincode klopt niet, of je bent geen beheerder.' }; };
  if (!naam || !pin || !beheerIsBeheerder_(naam)) return fout();
  var t = beheerTabel_(beheerMwBlad_());
  var ni = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM), pi = beheerKolom_(t.kop, BEHEER_PIN_KOLOM);
  if (ni < 0 || pi < 0) return { ok: false, fout: 'Kolom naam of pincode niet gevonden in tabblad "' + t.blad.getName() + '".' };
  var rij = t.rijen.filter(function (r) { return beheerNorm_(r[ni]) === beheerNorm_(naam); })[0];
  if (!rij) return fout();
  var opgeslagen = String(rij[pi]).trim();
  if (beheerLijktHash_(opgeslagen)) return { ok: false, fout: 'Pincodes zijn versleuteld opgeslagen; Beheer.gs moet daarop aangepast worden.' };
  if (opgeslagen !== pin && !(/^\d+$/.test(pin) && /^\d+$/.test(opgeslagen) && Number(opgeslagen) === Number(pin))) return fout();
  cache.remove(slotKey);
  var sleutel = Utilities.getUuid() + Utilities.getUuid();
  cache.put('beheer_' + sleutel, String(rij[ni]), 7200);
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
