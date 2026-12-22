/* Uren.gs – uren schrijven in de app (tab "Uren" onderin), zodat monteurs de Bouwmakers-app
 * niet meer nodig hebben voor hun urenstaat.
 *   - Monteur vult per dag in: klus (werkorder) of werkplaats/reistijd/overig, van-tot of aantal uren.
 *   - Regels komen op tabblad "Uren" met status 'nieuw'.
 *   - Uren van werkbonnen staan al op tabblad Werkbonnen en gaan via de werkbon-sync naar Bouwmakers.
 *     Die tonen we alleen (niet nog een keer boeken).
 *   - Het sync-script op de iMac (sync/bouwmakers-sync.js) haalt nieuwe regels op (nieuweUren),
 *     zet ze op de urenstaat van de monteur in Bouwmakers en meldt terug (urenGemarkeerd).
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Uren" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req):
 *      als EERSTE regel (boven de regel van scanSyncActie_):
 *        var us = urenSyncActie_(req); if (us) return us;
 *      en direct onder de regel van scanActie_:
 *        var ua = urenActie_(req, wie); if (ua) return ua;
 * 3. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 */

var UREN_TAB = 'Uren';
var UREN_KOP = ['ID', 'Tijd', 'Medewerker', 'Datum', 'Van', 'Tot', 'Pauze (min)', 'Uren', 'Werkorder ID', 'Werkorder', 'Klant', 'Soort', 'Opmerking', 'Status', 'Bouwmakers', 'Melding'];
var UR = { id: 0, tijd: 1, wie: 2, datum: 3, van: 4, tot: 5, pauze: 6, uren: 7, woId: 8, wo: 9, klant: 10, soort: 11, opm: 12, status: 13, bm: 14, melding: 15 };
var UREN_SOORTEN = ['Klus', 'Werkplaats', 'Reistijd', 'Opleiding', 'Overig'];
var UREN_WACHT_MIN = 15;     // zo lang na opslaan mag de monteur nog wijzigen voordat de sync hem oppakt
var UREN_TERUG_DAGEN = 21;   // zo ver terug mag je nog uren schrijven

/* ---------- app (monteur) ---------- */
function urenActie_(req, wie) {
  if (!req || ['uren', 'urenOpslaan', 'urenWeg'].indexOf(req.actie) < 0) return null;
  if (wie && typeof wie === 'object') wie = wie.naam || wie.name || '';
  wie = String(wie || '');
  if (!wie) return { ok: false, fout: 'Log opnieuw in.', opnieuw: true };
  var lock = LockService.getScriptLock();
  try {
    if (req.actie !== 'uren') lock.waitLock(20000);
    var melding = '';
    if (req.actie === 'urenOpslaan') { var o = urenOpslaan_(req.regel || {}, wie); if (o.fout) return { ok: false, fout: o.fout }; melding = o.melding; }
    if (req.actie === 'urenWeg') { var w = urenWeg_(String(req.id || ''), wie); if (w.fout) return { ok: false, fout: w.fout }; melding = w.melding; }
    var r = urenWeek_(wie, String(req.van || ''));
    r.melding = melding;
    return r;
  } catch (e) {
    console.error('Uren fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Uren opslaan lukte niet: ' + (e && e.message || e) };
  } finally { try { lock.releaseLock(); } catch (x) { /* niets */ } }
}

// Alle uren-regels en werkbon-uren van één medewerker in de week die op maandag 'van' begint.
function urenWeek_(wie, van) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(van)) van = urenMaandag_(urenVandaag_());
  var dagen = [];
  for (var i = 0; i < 7; i++) dagen.push(urenPlusDagen_(van, i));
  var sh = urenTab_(), n = sh.getLastRow(), regels = [];
  if (n > 1) {
    sh.getRange(2, 1, n - 1, UREN_KOP.length).getValues().forEach(function (r) {
      var d = urenIso_(r[UR.datum]);
      if (!r[UR.id] || r[UR.status] === 'weg' || dagen.indexOf(d) < 0 || !urenZelfde_(r[UR.wie], wie)) return;
      regels.push(urenAlsObject_(r));
    });
  }
  return { ok: true, van: van, vandaag: urenVandaag_(), regels: regels, werkbonnen: urenWerkbonnen_(wie, dagen), soorten: UREN_SOORTEN,
    akkoord: urenWeekAkkoord_(urenAkkoorden_(), van, wie) };
}

// Werkbon-uren (alleen tonen). Kolomnamen zoeken we op, zodat dit niet stuk gaat als Code.gs iets verschuift.
function urenWerkbonnen_(wie, dagen) {
  var t = urenTabel_('Werkbonnen');
  if (!t) return [];
  var k = {
    id: urenKol_(t.kop, ['id', 'werkbon', 'werkbon id']),
    datum: urenKol_(t.kop, ['datum', 'werkdatum', 'dag']),
    wie: urenKol_(t.kop, ['medewerker', 'monteur', 'wie', 'naam']),
    uren: urenKol_(t.kop, ['uren', 'aantal uren']),
    nr: urenKol_(t.kop, ['werkorder', 'werkorder nr', 'nr', 'nummer']),
    woId: urenKol_(t.kop, ['werkorder id', 'werkorderid', 'wo']),
    klant: urenKol_(t.kop, ['klant', 'relatie']),
    begin: urenKol_(t.kop, ['begin', 'start', 'begonnen']),
    status: urenKol_(t.kop, ['status']),
  };
  if (k.datum < 0 || k.wie < 0 || k.uren < 0) return [];
  var uit = [];
  t.rijen.forEach(function (r) {
    var d = urenIso_(r[k.datum]);
    if (dagen.indexOf(d) < 0 || !urenZelfde_(r[k.wie], wie)) return;
    if (k.status >= 0 && /geannuleerd|verwijderd|weg/i.test(String(r[k.status]))) return;
    uit.push({
      id: k.id >= 0 ? String(r[k.id]) : '', datum: d, uren: Number(String(r[k.uren]).replace(',', '.')) || 0,
      nr: k.nr >= 0 ? String(r[k.nr]) : '', wo: k.woId >= 0 ? String(r[k.woId]) : '', klant: k.klant >= 0 ? String(r[k.klant]) : '',
      begin: k.begin >= 0 ? urenTijd_(r[k.begin]) : '',
    });
  });
  return uit;
}

function urenOpslaan_(x, wie) {
  var datum = String(x.datum || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return { fout: 'Kies een dag.' };
  var vandaag = urenVandaag_();
  if (datum > vandaag) return { fout: 'Uren voor een dag die nog moet komen kan nog niet.' };
  if (datum < urenPlusDagen_(vandaag, -UREN_TERUG_DAGEN)) return { fout: 'Zo ver terug kan niet meer. Vraag het aan kantoor.' };
  var akk = urenAkkoorden_();
  if (urenWeekAkkoord_(akk, datum, wie)) return { fout: 'Kantoor heeft deze week al goedgekeurd. Vraag kantoor om het aan te passen.' };
  var van = urenTijd_(x.van), tot = urenTijd_(x.tot), pauze = Math.max(0, Math.min(240, Number(x.pauze) || 0));
  var uren = Number(x.uren) || 0;
  if (van && tot) {
    var min = urenMin_(tot) - urenMin_(van);
    if (min <= 0) return { fout: 'De eindtijd moet na de begintijd liggen.' };
    uren = (min - pauze) / 60;
  } else { van = ''; tot = ''; pauze = 0; }
  uren = Math.round(uren * 4) / 4;
  if (!(uren > 0)) return { fout: 'Vul in hoe lang je gewerkt hebt.' };
  if (uren > 16) return { fout: 'Meer dan 16 uur op één regel kan niet.' };
  var soort = UREN_SOORTEN.indexOf(String(x.soort)) >= 0 ? String(x.soort) : 'Klus';
  var wo = null;
  if (soort === 'Klus') {
    wo = urenZoekWo_(String(x.wo || ''));
    if (!wo) return { fout: 'Kies de klus (werkorder).' };
  }
  var opm = String(x.opm || '').slice(0, 300);
  var sh = urenTab_();
  var nu = new Date();
  // De app maakt zelf het id bij een nieuwe regel (x.nieuw). Komt dezelfde regel twee keer binnen
  // (slecht bereik, app probeert opnieuw), dan wordt hij bijgewerkt in plaats van dubbel gezet.
  var eigenId = x.nieuw && /^U-[a-z0-9]{6,20}$/.test(String(x.id || '')) ? String(x.id) : '';
  var gev = x.id ? urenRij_(sh, String(x.id)) : null;
  var rij = [x.id || '', nu, wie, datum, van, tot, pauze, uren, wo ? wo.id : '', wo ? wo.nr : '', wo ? wo.klant : '', soort, opm, 'nieuw', '', ''];
  if (eigenId && gev && urenZelfde_(gev.waarden[UR.wie], wie) && gev.waarden[UR.status] !== 'nieuw') return { melding: 'Opgeslagen' }; // was al binnen en is verder
  if (x.id && (!eigenId || gev)) {
    if (!gev || !urenZelfde_(gev.waarden[UR.wie], wie) || gev.waarden[UR.status] === 'weg') return { fout: 'Deze regel bestaat niet meer.' };
    if (gev.waarden[UR.status] === 'bezig') return { fout: 'Deze uren worden nu naar Bouwmakers gestuurd. Probeer het over een minuut nog eens.' };
    if (gev.waarden[UR.status] === 'in Bouwmakers') return { fout: 'Deze uren staan al in Bouwmakers. Vraag kantoor om het aan te passen.' };
    if (urenWeekAkkoord_(akk, urenIso_(gev.waarden[UR.datum]), wie)) return { fout: 'Kantoor heeft die week al goedgekeurd. Vraag kantoor om het aan te passen.' };
    sh.getRange(gev.rij, UR.datum + 1, 1, 3).setNumberFormat('@');
    sh.getRange(gev.rij, 1, 1, UREN_KOP.length).setValues([rij]);
    return { melding: 'Aangepast' };
  }
  rij[UR.id] = eigenId || 'U-' + nu.getTime().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  // Datum/van/tot als tekst, anders maakt Sheets er een datum/tijd van (met rare tijdzone-minuten).
  var nieuw = sh.getLastRow() + 1;
  sh.getRange(nieuw, UR.datum + 1, 1, 3).setNumberFormat('@');
  sh.getRange(nieuw, 1, 1, UREN_KOP.length).setValues([rij]);
  return { melding: urenUurTekst_(uren) + ' opgeslagen' };
}

function urenWeg_(id, wie) {
  var sh = urenTab_(), gev = urenRij_(sh, id);
  if (!gev || !urenZelfde_(gev.waarden[UR.wie], wie)) return { fout: 'Deze regel bestaat niet meer.' };
  var st = gev.waarden[UR.status];
  if (st === 'bezig') return { fout: 'Deze uren worden nu naar Bouwmakers gestuurd. Probeer het over een minuut nog eens.' };
  if (st === 'in Bouwmakers') return { fout: 'Deze uren staan al in Bouwmakers. Vraag kantoor om ze weg te halen.' };
  if (urenWeekAkkoord_(urenAkkoorden_(), urenIso_(gev.waarden[UR.datum]), wie)) return { fout: 'Kantoor heeft deze week al goedgekeurd. Vraag kantoor om het aan te passen.' };
  sh.getRange(gev.rij, UR.status + 1).setValue('weg');
  sh.getRange(gev.rij, UR.melding + 1).setValue('weggehaald door ' + wie + ' ' + Utilities.formatDate(new Date(), urenTz_(), 'dd-MM HH:mm'));
  return { melding: 'Weggehaald' };
}

/* ---------- sync (iMac) ---------- */
function urenSyncActie_(req) {
  if (!req || !req.sync || ['nieuweUren', 'urenGemarkeerd'].indexOf(req.actie) < 0) return null;
  var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
  if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    if (req.actie === 'nieuweUren') return { ok: true, uren: urenVoorSync_(!!req.proef, Number(req.max) || 40) };
    return urenMarkeer_(req.resultaten || []);
  } catch (e) {
    console.error('Uren-sync fout: ' + (e && e.stack || e));
    return { ok: false, fout: String(e && e.message || e) };
  } finally { try { lock.releaseLock(); } catch (x) { /* niets */ } }
}

// Regels met status 'nieuw' die al even rusten EN waarvan kantoor de week op Akkoord heeft gezet. Niet-proef: status wordt 'bezig' tot urenGemarkeerd.
// Een regel die langer dan 30 min 'bezig' staat (sync viel uit) gaat opnieuw mee; het sync-script
// ziet aan de notitie "App-uren U-..." op de urenstaat of hij er al staat, dus er komt niets dubbel.
function urenVoorSync_(proef, max) {
  var sh = urenTab_(), n = sh.getLastRow();
  if (n < 2) return [];
  var w = sh.getRange(2, 1, n - 1, UREN_KOP.length).getValues();
  var grens = Date.now() - UREN_WACHT_MIN * 60000, oudBezig = Date.now() - 30 * 60000;
  var mw = urenMedewerkers_(), proj = urenProjecten_(), akk = urenAkkoorden_();
  var uit = [];
  for (var i = 0; i < w.length && uit.length < Math.min(max, 60); i++) {
    var r = w[i], t = r[UR.tijd] instanceof Date ? r[UR.tijd].getTime() : 0;
    var klaar = (r[UR.status] === 'nieuw' && t && t < grens) || (r[UR.status] === 'bezig' && t && t < oudBezig);
    if (!r[UR.id] || !klaar) continue;
    if (!urenWeekAkkoord_(akk, urenIso_(r[UR.datum]), r[UR.wie])) continue; // nog geen akkoord van kantoor
    var o = urenAlsObject_(r);
    o.bmId = mw[String(r[UR.wie]).trim().toLowerCase()] || '';
    o.project = proj[String(r[UR.woId])] || '';
    uit.push(o);
    if (!proef) {
      sh.getRange(i + 2, UR.status + 1).setValue('bezig');
      sh.getRange(i + 2, UR.tijd + 1).setValue(new Date());
    }
  }
  return uit;
}

function urenMarkeer_(resultaten) {
  var sh = urenTab_(), n = 0;
  resultaten.forEach(function (x) {
    var gev = urenRij_(sh, String(x.id || ''));
    if (!gev) return;
    sh.getRange(gev.rij, UR.status + 1).setValue(x.ok ? 'in Bouwmakers' : 'fout');
    sh.getRange(gev.rij, UR.bm + 1).setValue(Utilities.formatDate(new Date(), urenTz_(), 'dd-MM-yyyy HH:mm'));
    sh.getRange(gev.rij, UR.melding + 1).setValue(String(x.melding || '').slice(0, 500));
    n++;
  });
  return { ok: true, gemarkeerd: n };
}

/* ---------- hulpjes ---------- */
function urenAlsObject_(r) {
  return {
    id: String(r[UR.id]), wie: String(r[UR.wie]), datum: urenIso_(r[UR.datum]), van: urenTijd_(r[UR.van]), tot: urenTijd_(r[UR.tot]),
    pauze: Number(r[UR.pauze]) || 0, uren: Number(r[UR.uren]) || 0, wo: String(r[UR.woId] || ''), nr: String(r[UR.wo] || ''),
    klant: String(r[UR.klant] || ''), soort: String(r[UR.soort] || 'Klus'), opm: String(r[UR.opm] || ''),
    status: String(r[UR.status] || ''), melding: String(r[UR.melding] || ''),
  };
}
function urenZoekWo_(id) {
  if (!id) return null;
  var t = urenTabel_('Werkorders');
  if (!t) return null;
  var ii = urenKol_(t.kop, ['id', 'werkorder id', 'werkorderid']);
  var ni = urenKol_(t.kop, ['nummer', 'nr', 'werkordernummer', 'werkorder nr', 'werkorder', 'code']);
  var ki = urenKol_(t.kop, ['klant', 'relatie', 'klantnaam']);
  for (var r = 0; r < t.rijen.length; r++) {
    if (ii >= 0 && String(t.rijen[r][ii]) === id) return { id: id, nr: ni >= 0 ? String(t.rijen[r][ni]) : '', klant: ki >= 0 ? String(t.rijen[r][ki]) : '' };
  }
  return null;
}
function urenProjecten_() {
  var t = urenTabel_('Werkorders'), uit = {};
  if (!t) return uit;
  var ii = urenKol_(t.kop, ['id', 'werkorder id', 'werkorderid']), pi = urenKol_(t.kop, ['project', 'project id', 'projectid']);
  if (ii >= 0 && pi >= 0) t.rijen.forEach(function (r) { uit[String(r[ii])] = String(r[pi] || ''); });
  return uit;
}
function urenMedewerkers_() {
  var t = urenTabel_('Medewerkers'), uit = {};
  if (!t) return uit;
  var ni = urenKol_(t.kop, ['naam']), bi = urenKol_(t.kop, ['bouwmakers id', 'bouwmakersid', 'bm id']);
  if (ni >= 0 && bi >= 0) t.rijen.forEach(function (r) { uit[String(r[ni]).trim().toLowerCase()] = String(r[bi] || '').trim(); });
  return uit;
}
// Akkoord uit de urencontrole (tabblad Urencontrole, per week per medewerker). Uren gaan pas naar
// Bouwmakers als kantoor die week voor die medewerker op Akkoord heeft gezet (keuze Nathan 15-12).
function urenVoornaam_(s) {
  return String(s || '').trim().split(/\s+/)[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}
function urenAkkoorden_() {
  var set = {};
  var t = urenTabel_('Urencontrole');
  if (!t) return set;
  var kw = urenKol_(t.kop, ['week']), km = urenKol_(t.kop, ['medewerker']), ks = urenKol_(t.kop, ['status']);
  if (kw < 0 || km < 0 || ks < 0) return set;
  t.rijen.forEach(function (r) {
    if (String(r[ks]).trim().toLowerCase() !== 'akkoord') return;
    set[urenIso_(r[kw]) + '|' + urenVoornaam_(r[km])] = true;
    set[urenIso_(r[kw]) + '|' + urenHeleNaam_(r[km])] = true; // "Erik Jan" en "Erik-Jan" zijn dezelfde
  });
  return set;
}
function urenHeleNaam_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }
function urenWeekAkkoord_(set, datum, wie) {
  var w = urenMaandag_(datum);
  return !!(set[w + '|' + urenHeleNaam_(wie)] || set[w + '|' + urenVoornaam_(wie)]);
}

function urenZelfde_(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
function urenUurTekst_(u) { return String(u).replace('.', ',') + ' uur'; }
function urenTz_() { return Session.getScriptTimeZone() || 'Europe/Amsterdam'; }
function urenVandaag_() { return Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd'); }
function urenIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, urenTz_(), 'yyyy-MM-dd');
  var s = String(v || '').trim(), m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s.slice(0, 10);
}
function urenTijd_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, urenTz_(), 'HH:mm');
  var m = String(v || '').match(/^(\d{1,2})[:.](\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
function urenMin_(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); }
function urenPlusDagen_(iso, n) {
  var d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + n, 12);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function urenMaandag_(iso) {
  var d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12);
  return urenPlusDagen_(iso, -((d.getDay() + 6) % 7));
}
function urenSs_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) { var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID'); if (id) ss = SpreadsheetApp.openById(id); }
  return ss;
}
function urenTab_() {
  var ss = urenSs_(), sh = ss.getSheetByName(UREN_TAB);
  if (!sh) {
    sh = ss.insertSheet(UREN_TAB);
    sh.appendRow(UREN_KOP);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, UREN_KOP.length).setFontWeight('bold');
    sh.getRange('D:F').setNumberFormat('@');
  }
  return sh;
}
function urenRij_(sh, id) {
  if (!id) return null;
  var n = sh.getLastRow();
  if (n < 2) return null;
  var ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === id) return { rij: i + 2, waarden: sh.getRange(i + 2, 1, 1, UREN_KOP.length).getValues()[0] };
  }
  return null;
}
function urenTabel_(naam) {
  var ss = urenSs_(), sh = ss && ss.getSheetByName(naam);
  if (!sh || sh.getLastRow() < 1) return null;
  var w = sh.getDataRange().getValues();
  return { kop: w[0].map(function (k) { return String(k).trim().toLowerCase(); }), rijen: w.slice(1) };
}
function urenKol_(kop, namen) {
  for (var i = 0; i < namen.length; i++) { var j = kop.indexOf(namen[i]); if (j >= 0) return j; }
  return -1;
}

/* Proef vanuit de editor: laat zien welke kolommen gevonden worden, zonder iets op te slaan. */
function testUren() {
  var wb = urenTabel_('Werkbonnen'), wo = urenTabel_('Werkorders'), mw = urenTabel_('Medewerkers');
  console.log('Werkbonnen-kolommen: ' + (wb ? wb.kop.join(', ') : 'tabblad niet gevonden'));
  console.log('Werkorders-kolommen: ' + (wo ? wo.kop.join(', ') : 'tabblad niet gevonden'));
  console.log('Medewerkers met Bouwmakers ID: ' + Object.keys(urenMedewerkers_()).filter(function (k) { return urenMedewerkers_()[k]; }).length);
  console.log('Week nu (eerste medewerker): ' + JSON.stringify(mw && mw.rijen[0] ? urenWeek_(String(mw.rijen[0][urenKol_(mw.kop, ['naam'])]), '') : {}).slice(0, 800));
}
