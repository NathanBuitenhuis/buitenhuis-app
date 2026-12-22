/* Techniek.gs – technische gegevens per klant uit Bouwmakers, om keuringsformulieren automatisch in te vullen.
 *
 * Bron (Bouwmakers):
 *   - relatie, tabblad Techniek: park + kavel, gassoort, cv-ketel / kachel / geiser (merk/type, serienummer, bouwjaar),
 *     chalet (merk/type, chassisnummer, bouwjaar, uitvoering)
 *   - contract service onderdelen (onderhoudscontracten): omschrijving (merk/type), bouwjaar, serienummer, kavel
 * Het sync-script (sync/bouwmakers-sync.js, actie 'techniek') zet dit op het tabblad "Techniek".
 * De app vraagt per gekozen klant de gegevens op (actie 'klantInfo'). Sleutelkluiscodes gaan NIET mee.
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Techniek" > deze hele tekst erin plakken.
 * 2. In Code.gs, function verwerk_(req):
 *      - direct onder  var ss = scanSyncActie_(req); if (ss) return ss;
 *          var ts = techniekSyncActie_(req); if (ts) return ts;
 *      - direct onder  var sa = scanActie_(req, wie); if (sa) return sa;
 *          var ta = techniekActie_(req, wie); if (ta) return ta;
 * 3. Opslaan > Implementeren > Implementaties beheren > potloodje > Nieuwe versie > Implementeren.
 */

var TECH_TAB = 'Techniek';
var TECH_KOP = ['ID', 'Naam', 'Adres', 'Postcode', 'Plaats', 'Park', 'Parkplaats', 'Parkadres', 'Kavel', 'Gassoort',
  'CV merk/type', 'CV serienummer', 'CV bouwjaar', 'Kachel merk/type', 'Kachel serienummer', 'Kachel bouwjaar',
  'Geiser merk/type', 'Geiser serienummer', 'Geiser bouwjaar', 'Chalet merk/type', 'Chassisnummer', 'Chalet bouwjaar',
  'Uitvoering', 'Onderdelen'];
var TECH_VELD = ['id', 'naam', 'adres', 'postcode', 'plaats', 'park', 'parkplaats', 'parkadres', 'kavel', 'gassoort',
  'cvMerk', 'cvSerie', 'cvBouwjaar', 'kachelMerk', 'kachelSerie', 'kachelBouwjaar',
  'geiserMerk', 'geiserSerie', 'geiserBouwjaar', 'chaletMerk', 'chassis', 'chaletBouwjaar', 'uitvoering', 'onderdelen'];

/* ---------- sync (alleen met de sync-sleutel) ---------- */
function techniekSyncActie_(req) {
  if (!req || !req.sync || req.actie !== 'techniek') return null;
  var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
  if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
  var slot = LockService.getScriptLock();
  slot.waitLock(30000);
  try {
    var rijen = (req.rijen || []).map(function (k) {
      return TECH_VELD.map(function (v) {
        var w = k[v];
        if (v === 'onderdelen') return JSON.stringify(w || []).slice(0, 45000);
        w = w == null ? '' : String(w).trim();
        return w;
      });
    });
    var sh = techSheet_();
    sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), TECH_KOP.length).clearContent();
    if (rijen.length) {
      if (sh.getMaxRows() < rijen.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rijen.length + 1 - sh.getMaxRows());
      sh.getRange(2, 1, rijen.length, TECH_KOP.length).setNumberFormat('@').setValues(rijen); // serienummers als tekst
    }
    CacheService.getScriptCache().remove('techniek');
    return { ok: true, aantal: rijen.length };
  } finally {
    slot.releaseLock();
  }
}

function techSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TECH_TAB);
  if (!sh) sh = ss.insertSheet(TECH_TAB);
  if (sh.getMaxColumns() < TECH_KOP.length) sh.insertColumnsAfter(sh.getMaxColumns(), TECH_KOP.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, TECH_KOP.length).setValues([TECH_KOP]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/* ---------- app: gegevens van één klant ---------- */
function techniekActie_(req, wie) {
  if (!req || req.actie !== 'klantInfo') return null;
  try {
    return { ok: true, info: techZoek_(String(req.naam || ''), String(req.adres || ''), String(req.kavel || '')) };
  } catch (e) {
    console.error('Techniek fout: ' + (e && e.stack || e));
    return { ok: true, info: null };
  }
}

function techNorm_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

function techZoek_(naam, adres, kavel) {
  var n = techNorm_(naam);
  if (n.length < 2) return null;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TECH_TAB);
  if (!sh || sh.getLastRow() < 2) return null;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, TECH_KOP.length).getValues();
  var treffers = v.filter(function (r) { return techNorm_(r[1]) === n; });
  if (!treffers.length) return null;
  var a = techNorm_(adres), kv = techNorm_(kavel);
  if (treffers.length > 1 && a) {
    var opAdres = treffers.filter(function (r) { var ra = techNorm_(r[2]); return ra && (ra === a || a.indexOf(ra) >= 0 || ra.indexOf(a) >= 0); });
    if (opAdres.length) treffers = opAdres;
  }
  if (treffers.length > 1 && kv) {
    var opKavel = treffers.filter(function (r) { return techNorm_(r[8]) === kv; });
    if (opKavel.length) treffers = opKavel;
  }
  // Meerdere klanten met dezelfde naam en niets om te kiezen: liever niets invullen dan het verkeerde.
  if (treffers.length > 1) return { dubbel: treffers.length };
  var r = treffers[0], info = {};
  TECH_VELD.forEach(function (k, i) {
    if (k === 'onderdelen') { try { info[k] = JSON.parse(r[i] || '[]'); } catch (e) { info[k] = []; } }
    else info[k] = String(r[i] == null ? '' : r[i]).trim();
  });
  return info;
}
