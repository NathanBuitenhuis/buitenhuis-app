/* Scan.gs – papieren opnames scannen (alleen kantoor/beheer).
 * Tussenoplossing: kantoor scant de ingeleverde papieren opnames in de app. Hier:
 *   - pagina's (JPEG) of een pdf in Drive, map "Buitenhuis scans" (één submap per scan);
 *   - één pdf van alle pagina's;
 *   - Claude leest het papier uit (W-nummer, klant, materiaal, uren, man, km, navragen);
 *   - het W-nummer wordt opgezocht in tabblad Werkorders;
 *   - een regel op tabblad "Scans" met status 'nieuw'.
 * Later (stap 3) haalt het sync-script de scans op (nieuweScans / scanGemarkeerd).
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Scan" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req): direct onder de regel van Formulieren
 *      var fa = formulierActie_(req, wie); if (fa) return fa;
 *    deze regel toevoegen:
 *      var sa = scanActie_(req, wie); if (sa) return sa;
 *    En (voor de sync, stap 3) als EERSTE regel in verwerk_(req), boven "if (req.sync)":
 *      var ss = scanSyncActie_(req); if (ss) return ss;
 * 3. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 *    Bij de vraag om toegang: toestaan (Drive, Spreadsheet, externe verbinding).
 *
 * Scripteigenschappen:
 *   ANTHROPIC_API_KEY  = de Claude-sleutel (staat er al voor "Uitwerken")
 *   SCAN_MAP           = map-id van "Buitenhuis scans" (maakt hij zelf aan en onthoudt hij)
 *   SCAN_MODEL         = optioneel ander Claude-model (standaard AI_MODEL uit Code.gs)
 *   SCAN_KANTOOR       = optioneel extra namen die mogen scannen, met komma's
 */

var SCAN_TAB = 'Scans';
var SCAN_MAPNAAM = 'Buitenhuis scans';
var SCAN_MODEL_STANDAARD = 'claude-opus-5-5';
var SCAN_KOP = ['Scan', 'Tijd', 'Medewerker', 'Werkorder ID', 'Werkorder', 'Klant', 'Notitie', "Pagina's", 'Uitgelezen', 'PDF', 'Status', 'Bouwmakers', 'Offerte', 'Opmerking', 'Map', 'Navragen'];
var SC = { id: 0, tijd: 1, wie: 2, woId: 3, wo: 4, klant: 5, notitie: 6, pag: 7, uit: 8, pdf: 9, status: 10, bm: 11, offerte: 12, opm: 13, map: 14, nav: 15 };

function scanActie_(req, wie) {
  if (!req) return null;
  var a = req.actie;
  if (['scan', 'scans', 'scanAanpassen', 'scanVerwijderen', 'scanTerugzetten', 'syncNu', 'syncStatus', 'navragenDoc', 'scanOpnieuwUitlezen'].indexOf(a) < 0 && !(a === 'pdf' && req.soort === 'scan')) return null;
  if (wie && typeof wie === 'object') wie = wie.naam || wie.name || '';
  wie = String(wie || '');
  if (!scanIsKantoor_(wie)) return { ok: false, fout: 'Scannen is alleen voor kantoor.' };
  try {
    if (a === 'scan') return scanOntvang_(req, wie);
    if (a === 'scans') return { ok: true, scans: scanLijst_() };
    if (a === 'scanAanpassen') return scanAanpassen_(req, wie);
    if (a === 'scanVerwijderen') return scanVerwijder_(req, wie, true);
    if (a === 'scanTerugzetten') return scanVerwijder_(req, wie, false);
    if (a === 'scanOpnieuwUitlezen') return scanOpnieuwUitlezen_(req, wie);
    if (a === 'syncNu') return syncNuVragen_(wie);
    if (a === 'syncStatus') return { ok: true, sync: syncStatus_() };
    if (a === 'navragenDoc') return { ok: true, url: navragenDoc_() };
    return scanPdf_(req);
  } catch (e) {
    console.error('Scan fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Scan verwerken lukte niet: ' + (e && e.message || e) };
  }
}

/* ---------- wie mag het ---------- */
function scanIsKantoor_(wie) {
  if (!wie) return false;
  var n = wie.toLowerCase();
  var extra = String(PropertiesService.getScriptProperties().getProperty('SCAN_KANTOOR') || '').toLowerCase().split(',').map(function (x) { return x.trim(); });
  if (extra.indexOf(n) >= 0) return true;
  var t = scanTabel_('Medewerkers');
  if (!t) return false;
  var ni = scanKol_(t.kop, ['naam']), ri = scanKol_(t.kop, ['rol']);
  if (ni < 0 || ri < 0) return false;
  return t.rijen.some(function (r) { return String(r[ni]).trim().toLowerCase() === n && /kantoor|beheer/i.test(String(r[ri])); });
}

/* ---------- ontvangen (in delen van max ~4 pagina's) ---------- */
function scanOntvang_(req, wie) {
  var id = String(req.scanId || '');
  if (!/^SC-[\w-]{4,40}$/.test(id)) return { ok: false, fout: 'Ongeldig scan-id' };
  var map = scanSubmap_(id);
  var start = Number(req.start) || 0;
  (req.paginas || []).forEach(function (p, i) {
    var nr = ('00' + (start + i + 1)).slice(-3);
    var m = String(p.jpg || p.pdf || '').match(/^data:([\w\/.+-]+);base64,(.*)$/);
    if (!m) return;
    var isPdf = !!p.pdf || m[1] === 'application/pdf';
    var naam = 'pagina ' + nr + (isPdf ? '.pdf' : '.jpg');
    var oud = map.getFilesByName(naam);
    while (oud.hasNext()) oud.next().setTrashed(true); // opnieuw verstuurd deel: oude versie weg
    map.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), isPdf ? 'application/pdf' : 'image/jpeg', naam));
  });
  if (Number(req.deel) < Number(req.delen)) return { ok: true, ontvangen: Number(req.deel) };
  return scanAfronden_(id, map, req, wie);
}

function scanAfronden_(id, map, req, wie) {
  var sh = scanTab_();
  if (scanRij_(sh, id)) return { ok: true, scan: scanAlsObject_(scanRij_(sh, id).waarden) }; // al verwerkt (dubbel verstuurd)
  var bestanden = [], it = map.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/^pagina \d+\.(jpg|pdf)$/.test(f.getName())) bestanden.push(f); }
  bestanden.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  if (!bestanden.length) return { ok: false, fout: "Geen pagina's ontvangen. Probeer opnieuw." };
  var fotos = bestanden.filter(function (f) { return /\.jpg$/.test(f.getName()); });
  var pdfs = bestanden.filter(function (f) { return /\.pdf$/.test(f.getName()); });

  // 1. AI leest het papier
  var uit = {}, opm = [];
  try { uit = scanUitlezen_(fotos, pdfs) || {}; } catch (e) { opm.push('Uitlezen lukte niet: ' + (e && e.message || e)); }

  // 2. Werkorder: gekozen in de app, anders het gelezen W-nummer
  var wo = req.werkorder ? scanZoekWo_({ id: req.werkorder }) : null;
  if (!wo && uit.werkorderNr) wo = scanZoekWo_({ nr: uit.werkorderNr });
  if (!wo) opm.push(uit.werkorderNr ? 'W-nummer ' + uit.werkorderNr + ' niet gevonden, graag kiezen' : 'Geen W-nummer gelezen, graag kiezen');
  var klant = wo ? wo.klant : (uit.klant || '');

  // 3. Eén pdf
  var titel = ['Opname', wo ? wo.nr : (uit.werkorderNr || ''), klant, Utilities.formatDate(new Date(), scanTz_(), 'dd-MM-yyyy')].filter(String).join(' - ').replace(/[\\\/:*?"<>|]/g, '');
  var pdf;
  if (fotos.length) {
    var html = '<html><head><meta charset="utf-8"><style>@page{size:A4;margin:8mm}body{margin:0}div{page-break-after:always;text-align:center}div:last-child{page-break-after:auto}img{max-width:100%;max-height:275mm}</style></head><body>' +
      fotos.map(function (f) { return '<div><img src="data:image/jpeg;base64,' + Utilities.base64Encode(f.getBlob().getBytes()) + '"></div>'; }).join('') + '</body></html>';
    pdf = map.createFile(Utilities.newBlob(html, 'text/html', titel + '.html').getAs('application/pdf').setName(titel + '.pdf'));
    if (pdfs.length) opm.push('Let op: er zit ook een losse pdf bij (zie map)');
  } else {
    pdf = pdfs[0].makeCopy(titel + '.pdf', map);
  }
  try { map.setName(id + ' - ' + titel); } catch (e) { /* niets */ }

  var rij = [id, new Date(), wie, wo ? wo.id : '', wo ? wo.nr : (uit.werkorderNr || ''), klant, String(req.notitie || '').slice(0, 500),
    Number(req.aantal) || bestanden.length, JSON.stringify(uit).slice(0, 45000), pdf.getId(), 'nieuw', '', '', opm.join('; '), map.getId()];
  sh.appendRow(rij);
  navragenDocStil_();
  return { ok: true, melding: 'Scan ontvangen', scan: scanAlsObject_(rij) };
}

/* ---------- Claude leest het papier uit ----------
 * Claude antwoordt in een vast JSON-schema (structured outputs, output_config.format). De API
 * zorgt dan zelf voor geldige JSON, dus een aanhalingsteken in een maat (2,40") kan de uitkomst
 * niet meer breken. Alle pagina's gaan mee. Lukt het niet, dan één keer opnieuw.
 * (Geforceerd tool use met tool_choice kan niet op claude-opus-5-5: dat geeft een 400.)
 */
var SCAN_MAX_FOTOS = 40;
var SCAN_GETAL_OF_LEEG = { anyOf: [{ type: 'number' }, { type: 'null' }] };
var SCAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    werkorderNr: { type: 'string', description: 'W- plus de cijfers zoals geprint, bijv. W-03529. Leeg als je het niet ziet.' },
    klant: { type: 'string' },
    adres: { type: 'string' },
    omschrijving: { type: 'string', description: 'De werkzaamheden in korte, nette Nederlandse zinnen voor een offerte.' },
    materiaal: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { oms: { type: 'string' }, aantal: SCAN_GETAL_OF_LEEG, eenheid: { type: 'string', description: 'st, m, m2, set, ...' } },
        required: ['oms', 'aantal', 'eenheid']
      }
    },
    uren: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Totaal aantal uren (halve dag = 4, dag = 8).' },
    personen: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Aantal man.' },
    km: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Alleen als het er staat.' },
    navragen: { type: 'array', items: { type: 'string' }, description: 'Wat onleesbaar, onduidelijk of ontbrekend is, kort per punt.' }
  },
  required: ['werkorderNr', 'klant', 'adres', 'omschrijving', 'materiaal', 'uren', 'personen', 'km', 'navragen']
};
function scanUitlezen_(fotos, pdfs) {
  var p = PropertiesService.getScriptProperties();
  var sleutel = p.getProperty('ANTHROPIC_API_KEY');
  if (!sleutel) throw new Error('ANTHROPIC_API_KEY ontbreekt in Scripteigenschappen');
  var inhoud = [], n = fotos.length;
  fotos.slice(0, SCAN_MAX_FOTOS).forEach(function (f, i) {
    if (n > 1) inhoud.push({ type: 'text', text: 'Pagina ' + (i + 1) + ' van ' + n + ':' });
    inhoud.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Utilities.base64Encode(f.getBlob().getBytes()) } });
  });
  pdfs.slice(0, 2).forEach(function (f) {
    inhoud.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Utilities.base64Encode(f.getBlob().getBytes()) } });
  });
  inhoud.push({ type: 'text', text:
    'Dit is een gescande papieren opname van Buitenhuis Recreatie Techniek (installatiebedrijf voor stacaravans, chalets en recreatieparken). ' +
    'Het is een geprinte werkorder met W-nummer, klant en adres. De monteur heeft er met de hand op geschreven wat er moet gebeuren, welk materiaal nodig is en hoeveel uur het kost. ' +
    (n > 1 ? 'Alle ' + n + ' pagina\'s horen bij dezelfde opname: neem alles van alle pagina\'s mee in één antwoord. ' : '') + '\n' +
    'Lees alles zorgvuldig, ook het handschrift. werkorderNr altijd als W- plus de cijfers zoals geprint. ' +
    'materiaal = elk artikel apart met aantal en eenheid. uren = totaal als getal. Verzin niets: wat je niet kunt lezen zet je bij navragen.' });
  var body = JSON.stringify({
    model: p.getProperty('SCAN_MODEL') || (typeof AI_MODEL !== 'undefined' ? AI_MODEL : SCAN_MODEL_STANDAARD),
    max_tokens: 16000,
    output_config: { format: { type: 'json_schema', schema: SCAN_SCHEMA } },
    messages: [{ role: 'user', content: inhoud }]
  });
  var fout = null;
  for (var poging = 1; poging <= 2; poging++) {
    try { return scanNetjes_(scanVraagAi_(sleutel, body)); } catch (e) { fout = e; console.warn('Uitlezen poging ' + poging + ': ' + (e && e.message || e)); }
    if (/AI gaf fout 4(00|01|03|04|13)/.test(String(fout && fout.message))) break; // opnieuw helpt niet
    Utilities.sleep(2000);
  }
  throw fout;
}
function scanVraagAi_(sleutel, body) {
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': sleutel, 'anthropic-version': '2023-06-01' }, payload: body
  });
  var code = res.getResponseCode(), tekst = res.getContentText();
  if (code !== 200) throw new Error('AI gaf fout ' + code + ': ' + tekst.slice(0, 300));
  var antw = JSON.parse(tekst);
  if (antw.stop_reason === 'max_tokens') throw new Error('antwoord van de AI was te lang en is afgebroken');
  if (antw.stop_reason === 'refusal') throw new Error('AI weigerde deze scan te lezen');
  var t = (antw.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
  var m = t.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI gaf geen gegevens terug');
  return JSON.parse(m[0]);
}
function scanNetjes_(u) {
  u = u || {};
  var getal = function (x) { if (x === null || x === undefined || x === '') return null; var n = Number(String(x).replace(',', '.')); return isNaN(n) ? null : n; };
  var nr = String(u.werkorderNr || '').toUpperCase().replace(/\s/g, '');
  var cijfers = nr.replace(/\D/g, '');
  return {
    werkorderNr: cijfers ? 'W-' + ('00000' + cijfers).slice(-Math.max(5, cijfers.length)) : '',
    klant: String(u.klant || ''), adres: String(u.adres || ''), omschrijving: String(u.omschrijving || ''),
    materiaal: (u.materiaal || []).map(function (m) { return { oms: String(m.oms || ''), aantal: getal(m.aantal), eenheid: String(m.eenheid || '') }; }).filter(function (m) { return m.oms; }),
    uren: getal(u.uren), personen: getal(u.personen), km: getal(u.km),
    navragen: (u.navragen || []).map(String).filter(String)
  };
}

/* ---------- werkorder opzoeken (tabblad Werkorders) ---------- */
function scanZoekWo_(z) {
  var t = scanTabel_('Werkorders');
  if (!t) return null;
  var ii = scanKol_(t.kop, ['id', 'werkorder id', 'werkorderid']);
  var ni = scanKol_(t.kop, ['nummer', 'nr', 'werkordernummer', 'werkorder nr', 'werkorder', 'code']);
  var ki = scanKol_(t.kop, ['klant', 'relatie', 'klantnaam']);
  var kaal = function (s) { return String(s || '').replace(/\D/g, '').replace(/^0+/, ''); };
  for (var r = 0; r < t.rijen.length; r++) {
    var rij = t.rijen[r];
    var hit = z.id ? (ii >= 0 && String(rij[ii]) === String(z.id)) : (ni >= 0 && kaal(z.nr) && kaal(rij[ni]) === kaal(z.nr));
    if (hit) return { id: ii >= 0 ? String(rij[ii]) : '', nr: ni >= 0 ? String(rij[ni]) : '', klant: ki >= 0 ? String(rij[ki]) : '' };
  }
  return null;
}

/* ---------- aanpassen door kantoor ---------- */
function scanAanpassen_(req, wie) {
  var sh = scanTab_(), gev = scanRij_(sh, req.id);
  if (!gev) return { ok: false, fout: 'Scan niet gevonden' };
  var w = gev.waarden;
  if (w[SC.status] !== 'nieuw') return { ok: false, fout: 'Deze scan staat al in Bouwmakers; aanpassen kan niet meer.' };
  var oud = {}; try { oud = JSON.parse(w[SC.uit] || '{}'); } catch (e) { oud = {}; }
  var uit = scanNetjes_(Object.assign({}, oud, req.uitgelezen || {}, { werkorderNr: req.werkorderNr || (req.uitgelezen || {}).werkorderNr || oud.werkorderNr }));
  var opm = String(w[SC.opm] || '').split('; ').filter(function (x) { return x && !/W-nummer|graag kiezen/.test(x); });
  var wo = req.werkorder ? scanZoekWo_({ id: req.werkorder }) : (uit.werkorderNr ? scanZoekWo_({ nr: uit.werkorderNr }) : null);
  if (wo) { w[SC.woId] = wo.id; w[SC.wo] = wo.nr; w[SC.klant] = wo.klant; }
  if (/^niet gevonden/.test(String(w[SC.bm] || ''))) w[SC.bm] = '';
  else { w[SC.woId] = ''; w[SC.wo] = uit.werkorderNr; opm.push(uit.werkorderNr ? 'W-nummer ' + uit.werkorderNr + ' niet gevonden, graag kiezen' : 'Geen W-nummer, graag kiezen'); }
  w[SC.uit] = JSON.stringify(uit).slice(0, 45000);
  w[SC.opm] = opm.concat(['aangepast door ' + wie]).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('; ');
  sh.getRange(gev.rij, 1, 1, w.length).setValues([w]);
  navragenDocStil_();
  return { ok: true, melding: wo ? 'Opgeslagen, gekoppeld aan ' + wo.nr : 'Opgeslagen, maar het W-nummer is niet gevonden', scan: scanAlsObject_(w) };
}

/* ---------- opnieuw uitlezen (kantoor) ----------
 * Leest de pagina's in de Drive-map van een bestaande scan opnieuw uit, bijvoorbeeld als het
 * uitlezen eerst mislukte. Alleen zolang de scan nog niet in Bouwmakers staat (status 'nieuw').
 * Een werkorder die kantoor al gekoppeld heeft blijft staan.
 */
function scanOpnieuwUitlezen_(req, wie) {
  var sh = scanTab_(), gev = scanRij_(sh, req.id);
  if (!gev) return { ok: false, fout: 'Scan niet gevonden' };
  var w = gev.waarden;
  if (w[SC.status] !== 'nieuw') return { ok: false, fout: 'Deze scan staat al in Bouwmakers; opnieuw uitlezen kan niet meer.' };
  var map;
  try { map = w[SC.map] ? DriveApp.getFolderById(w[SC.map]) : scanSubmap_(String(w[SC.id])); } catch (e) { return { ok: false, fout: 'Map van deze scan niet gevonden in Drive' }; }
  var bestanden = [], it = map.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/^pagina \d+\.(jpg|pdf)$/.test(f.getName())) bestanden.push(f); }
  bestanden.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  if (!bestanden.length) return { ok: false, fout: "Geen pagina's gevonden in de map van deze scan" };
  var uit;
  try {
    uit = scanUitlezen_(bestanden.filter(function (f) { return /\.jpg$/.test(f.getName()); }), bestanden.filter(function (f) { return /\.pdf$/.test(f.getName()); }));
  } catch (e) { return { ok: false, fout: 'Uitlezen lukte weer niet: ' + (e && e.message || e) }; }
  var opm = String(w[SC.opm] || '').split('; ').filter(function (x) { return x && !/^Uitlezen lukte niet|W-nummer|graag kiezen/.test(x); });
  if (!w[SC.woId]) {
    var wo = uit.werkorderNr ? scanZoekWo_({ nr: uit.werkorderNr }) : null;
    if (wo) { w[SC.woId] = wo.id; w[SC.wo] = wo.nr; w[SC.klant] = wo.klant; }
    else {
      w[SC.wo] = uit.werkorderNr || ''; w[SC.klant] = uit.klant || '';
      opm.push(uit.werkorderNr ? 'W-nummer ' + uit.werkorderNr + ' niet gevonden, graag kiezen' : 'Geen W-nummer gelezen, graag kiezen');
    }
  }
  w[SC.uit] = JSON.stringify(uit).slice(0, 45000);
  w[SC.opm] = opm.concat(['opnieuw uitgelezen door ' + wie + ' ' + Utilities.formatDate(new Date(), scanTz_(), 'dd-MM HH:mm')]).join('; ').slice(0, 2000);
  sh.getRange(gev.rij, 1, 1, w.length).setValues([w]);
  navragenDocStil_();
  return { ok: true, melding: 'Opnieuw uitgelezen' + (w[SC.woId] ? ', werkorder ' + w[SC.wo] : ''), scan: scanAlsObject_(w) };
}

/* ---------- verwijderen door kantoor (zacht: status 'verwijderd', niets wordt echt gewist) ----------
 * Een verwijderde scan gaat niet naar Bouwmakers en krijgt geen offerte. De pdf blijft in Drive
 * en de rij in de Sheet, zodat terugzetten altijd kan.
 */
function scanVerwijder_(req, wie, weg) {
  var sh = scanTab_(), gev = scanRij_(sh, req.id);
  if (!gev) return { ok: false, fout: 'Scan niet gevonden' };
  var w = gev.waarden, nu = Utilities.formatDate(new Date(), scanTz_(), 'dd-MM HH:mm');
  if (weg) {
    if (w[SC.status] !== 'nieuw') return { ok: false, fout: 'Deze scan staat al in Bouwmakers; verwijderen kan hier niet meer.' };
    w[SC.status] = 'verwijderd';
    w[SC.opm] = [w[SC.opm], 'verwijderd door ' + wie + ' ' + nu].filter(String).join('; ').slice(0, 2000);
  } else {
    if (w[SC.status] !== 'verwijderd') return { ok: false, fout: 'Deze scan is niet verwijderd.' };
    w[SC.status] = 'nieuw';
    w[SC.opm] = [w[SC.opm], 'teruggezet door ' + wie + ' ' + nu].filter(String).join('; ').slice(0, 2000);
  }
  sh.getRange(gev.rij, 1, 1, w.length).setValues([w]);
  navragenDocStil_();
  return { ok: true, melding: weg ? 'Scan verwijderd, gaat niet naar Bouwmakers' : 'Scan teruggezet', scan: scanAlsObject_(w) };
}

/* ---------- sync naar Bouwmakers (alleen met de sync-sleutel) ----------
 * Het sync-script in een ingelogd Bouwmakers-tabblad (iMac op kantoor) vraagt:
 *   nieuweScans    -> scans met status 'nieuw' en een werkorder, met pdf (base64) en uitgelezen gegevens
 *   scanGemarkeerd -> status / Bouwmakers / Offerte / Opmerking bijwerken
 *   syncVraag      -> "is er op Nu syncen gedrukt?" (en: de pc is online)
 */
function scanSyncActie_(req) {
  if (!req || !req.sync || ['nieuweScans', 'scanGemarkeerd', 'syncVraag'].indexOf(req.actie) < 0) return null;
  var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
  if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
  try {
    var p = PropertiesService.getScriptProperties();
    p.setProperty('SYNC_GEZIEN', String(Date.now()));
    if (req.actie === 'syncVraag') {
      var nu = p.getProperty('SYNC_NU') || '';
      if (nu) { p.deleteProperty('SYNC_NU'); p.setProperty('SYNC_GESTART', String(Date.now())); }
      return { ok: true, nu: !!nu, door: nu ? nu.split('|')[1] || '' : '' };
    }
    if (req.actie === 'nieuweScans') return { ok: true, scans: scanNieuwVoorSync_(Number(req.max) || 5, !!req.zonderWo, req.overslaan || []) };
    return scanMarkeer_(req);
  } catch (e) {
    console.error('Scan-sync fout: ' + (e && e.stack || e));
    return { ok: false, fout: String(e && e.message || e) };
  }
}
/* zonderWo: scans zonder werkorder (ouder dan 10 min, zodat kantoor eerst kon koppelen) die nog niet
 * als 'niet gevonden' gemarkeerd zijn. Het sync-script zoekt dan zelf de werkorder of klant in Bouwmakers. */
function scanNieuwVoorSync_(max, zonderWo, overslaan) {
  var sh = scanTab_(), n = sh.getLastRow();
  if (n < 2) return [];
  var grens = Date.now() - 10 * 60 * 1000;
  return sh.getRange(2, 1, n - 1, SCAN_KOP.length).getValues()
    .filter(function (r) {
      if (!r[SC.id] || r[SC.status] !== 'nieuw' || !r[SC.pdf] || overslaan.indexOf(r[SC.id]) >= 0) return false;
      if (!zonderWo) return !!r[SC.woId];
      return !r[SC.woId] && !/^niet gevonden/.test(String(r[SC.bm] || '')) && r[SC.tijd] instanceof Date && r[SC.tijd].getTime() < grens;
    })
    .slice(0, Math.min(max, 5)).map(function (r) {
      var f = DriveApp.getFileById(r[SC.pdf]), o = scanAlsObject_(r);
      o.pdfNaam = f.getName();
      o.pdfData = Utilities.base64Encode(f.getBlob().getBytes());
      o.datum = r[SC.tijd] instanceof Date ? Utilities.formatDate(r[SC.tijd], scanTz_(), 'dd-MM-yyyy') : '';
      return o;
    });
}
function scanMarkeer_(req) {
  var sh = scanTab_(), gev = scanRij_(sh, req.id);
  if (!gev) return { ok: false, fout: 'Scan niet gevonden' };
  var w = gev.waarden;
  if (req.werkorderId) { w[SC.woId] = String(req.werkorderId); w[SC.wo] = String(req.werkorder || w[SC.wo] || ''); if (req.klant) w[SC.klant] = String(req.klant); }
  if (req.status) w[SC.status] = String(req.status);
  if (req.bouwmakers != null) w[SC.bm] = String(req.bouwmakers);
  if (req.offerte != null) w[SC.offerte] = String(req.offerte);
  if (req.opmerking) w[SC.opm] = [w[SC.opm], String(req.opmerking)].filter(String).join('; ').slice(0, 2000);
  if (req.aannames && req.aannames.length) {
    var u = {}; try { u = JSON.parse(w[SC.uit] || '{}'); } catch (e) { u = {}; }
    u.aannames = (u.aannames || []).concat(req.aannames.map(String)).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    w[SC.uit] = JSON.stringify(u).slice(0, 45000);
  }
  sh.getRange(gev.rij, 1, 1, w.length).setValues([w]);
  navragenDocStil_();
  PropertiesService.getScriptProperties().setProperty('SYNC_LAATSTE', String(Date.now()));
  return { ok: true };
}

/* ---------- knop "Nu syncen" in de app ---------- */
function syncNuVragen_(wie) {
  var p = PropertiesService.getScriptProperties();
  p.setProperty('SYNC_NU', Date.now() + '|' + wie);
  return { ok: true, melding: 'Sync gevraagd. De iMac op kantoor pakt het binnen een minuut op.', sync: syncStatus_() };
}
function syncStatus_() {
  var p = PropertiesService.getScriptProperties();
  var t = function (k) { var v = Number(p.getProperty(k) || 0); return v ? Utilities.formatDate(new Date(v), scanTz_(), 'dd-MM HH:mm') : ''; };
  var gezien = Number(p.getProperty('SYNC_GEZIEN') || 0);
  var nu = p.getProperty('SYNC_NU') || '';
  return {
    online: !!gezien && Date.now() - gezien < 3 * 60 * 1000,
    gezien: t('SYNC_GEZIEN'), laatste: t('SYNC_LAATSTE'), gestart: t('SYNC_GESTART'),
    gevraagd: nu ? Utilities.formatDate(new Date(Number(nu.split('|')[0])), scanTz_(), 'HH:mm') : ''
  };
}

/* ---------- Google Doc "Navragen offertes" ----------
 * Eén document met per scan wat nagevraagd moet worden: wat de AI niet kon lezen (navragen)
 * en wat Claude bij de offerte zelf heeft aangenomen (aannames, via scanGemarkeerd met aannames: [...]).
 * Wordt na elke scan / aanpassing / sync opnieuw opgebouwd. Gaat via de Drive-API met de
 * bestaande Drive-toegang (geen extra toestemming nodig). Doc-id in scripteigenschap SCAN_NAVRAAG_DOC.
 */
function navragenDocStil_() {
  try { scanNavKolom_(); } catch (e) { console.warn('Navragen-kolom: ' + (e && e.message || e)); }
  try { navragenDoc_(); } catch (e) { console.warn('Navragen-doc: ' + (e && e.message || e)); }
}
/* Kolom "Navragen" in tabblad Scans: per scan wat nagevraagd moet worden (zelfde inhoud als het Doc). */
function scanNavTekst_(r) {
  if (r[SC.status] === 'verwijderd') return '';
  var u = {}; try { u = JSON.parse(r[SC.uit] || '{}'); } catch (e) { u = {}; }
  var t = (u.navragen || []).map(function (x) { return '• ' + x; });
  if ((u.aannames || []).length) t = t.concat(['Aangenomen bij offerte:'], u.aannames.map(function (x) { return '• ' + x; }));
  return t.join('\n');
}
function scanNavKolom_() {
  var sh = scanTab_(), n = sh.getLastRow();
  if (n < 2) return;
  var rijen = sh.getRange(2, 1, n - 1, SCAN_KOP.length).getValues();
  var kol = sh.getRange(2, SC.nav + 1, n - 1, 1);
  kol.setValues(rijen.map(function (r) { return [r[SC.id] ? scanNavTekst_(r) : r[SC.nav]]; }));
  kol.setWrap(true).setVerticalAlignment('top');
}
function navragenDoc_() {
  var sh = scanTab_(), n = sh.getLastRow();
  var rijen = n < 2 ? [] : sh.getRange(2, 1, n - 1, SCAN_KOP.length).getValues().filter(function (r) { return r[SC.id] && r[SC.status] !== 'verwijderd'; }).reverse().slice(0, 80);
  var blokken = rijen.map(function (r) {
    var s = scanAlsObject_(r), u = s.uitgelezen || {};
    var vragen = (u.navragen || []), aann = (u.aannames || []);
    if (!vragen.length && !aann.length) return '';
    var kop = [s.werkorderNr || 'zonder werkorder', s.klant || u.klant || '', u.adres || ''].filter(String).join(' - ');
    return '<h2>' + scanE_(kop) + '</h2>' +
      '<p><i>Gescand ' + scanE_(s.tijd) + ' door ' + scanE_(s.wie) + ' · status: ' + scanE_(s.status) + (s.offerte ? ' · offerte ' + scanE_(s.offerte) : '') + (s.notitie ? ' · notitie: ' + scanE_(s.notitie) : '') + '</i></p>' +
      (vragen.length ? '<p><b>Navragen (niet leesbaar of onduidelijk op de opname)</b></p><ul>' + vragen.map(function (v) { return '<li>' + scanE_(v) + '</li>'; }).join('') + '</ul>' : '') +
      (aann.length ? '<p><b>Aangenomen in de concept-offerte (controleren)</b></p><ul>' + aann.map(function (v) { return '<li>' + scanE_(v) + '</li>'; }).join('') + '</ul>' : '');
  }).filter(String);
  var html = '<html><head><meta charset="utf-8"></head><body><h1>Navragen offertes (gescande opnames)</h1>' +
    '<p>Wordt automatisch bijgehouden door de Buitenhuis-app. Nieuwste bovenaan. Laatst bijgewerkt: ' + Utilities.formatDate(new Date(), scanTz_(), 'dd-MM-yyyy HH:mm') + '.</p>' +
    (blokken.join('') || '<p>Nog niets na te vragen.</p>') + '</body></html>';
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('SCAN_NAVRAAG_DOC');
  var token = ScriptApp.getOAuthToken();
  if (id) {
    try { DriveApp.getFileById(id).getName(); } catch (e) { id = ''; }
  }
  if (id) {
    var r1 = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media', {
      method: 'patch', contentType: 'text/html; charset=utf-8', payload: Utilities.newBlob(html, 'text/html').getBytes(),
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (r1.getResponseCode() >= 300) throw new Error('Drive ' + r1.getResponseCode() + ': ' + r1.getContentText().slice(0, 200));
  } else {
    var grens = 'bhgrens' + Date.now();
    var meta = JSON.stringify({ name: 'Navragen offertes (gescande opnames)', mimeType: 'application/vnd.google-apps.document', parents: [scanMap_().getId()] });
    var body = '--' + grens + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + grens + '\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n' + html + '\r\n--' + grens + '--';
    var r2 = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'post', contentType: 'multipart/related; boundary=' + grens, payload: Utilities.newBlob(body).getBytes(),
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (r2.getResponseCode() >= 300) throw new Error('Drive ' + r2.getResponseCode() + ': ' + r2.getContentText().slice(0, 200));
    id = JSON.parse(r2.getContentText()).id;
    p.setProperty('SCAN_NAVRAAG_DOC', id);
  }
  return 'https://docs.google.com/document/d/' + id + '/edit';
}
function scanE_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* ---------- lijst en pdf ---------- */
function scanLijst_() {
  var sh = scanTab_(), n = sh.getLastRow();
  if (n < 2) return [];
  var start = Math.max(2, n - 49);
  return sh.getRange(start, 1, n - start + 1, SCAN_KOP.length).getValues().filter(function (r) { return r[0]; }).reverse().map(scanAlsObject_);
}
function scanAlsObject_(r) {
  var uit = {}; try { uit = JSON.parse(r[SC.uit] || '{}'); } catch (e) { uit = {}; }
  return {
    id: r[SC.id], tijd: r[SC.tijd] instanceof Date ? Utilities.formatDate(r[SC.tijd], scanTz_(), 'dd-MM HH:mm') : String(r[SC.tijd]),
    wie: r[SC.wie], werkorderId: String(r[SC.woId] || ''), werkorderNr: String(r[SC.wo] || ''), klant: String(r[SC.klant] || ''),
    notitie: String(r[SC.notitie] || ''), paginas: Number(r[SC.pag]) || 0, uitgelezen: uit, pdf: r[SC.pdf] ? 'ja' : '',
    status: String(r[SC.status] || 'nieuw'), bouwmakers: String(r[SC.bm] || ''), offerte: String(r[SC.offerte] || ''), opmerking: String(r[SC.opm] || '')
  };
}
function scanPdf_(req) {
  var gev = scanRij_(scanTab_(), req.id);
  if (!gev || !gev.waarden[SC.pdf]) return { ok: false, fout: 'Niet gevonden' };
  var f = DriveApp.getFileById(gev.waarden[SC.pdf]);
  return { ok: true, pdf: Utilities.base64Encode(f.getBlob().getBytes()), naam: f.getName() };
}

/* ---------- opslagplekken en hulpjes ---------- */
function scanTz_() { return Session.getScriptTimeZone() || 'Europe/Amsterdam'; }
function scanSs_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) { var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID'); if (id) ss = SpreadsheetApp.openById(id); }
  return ss;
}
function scanTab_() {
  var ss = scanSs_(), sh = ss.getSheetByName(SCAN_TAB);
  if (!sh) {
    sh = ss.insertSheet(SCAN_TAB);
    sh.appendRow(SCAN_KOP);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, SCAN_KOP.length).setFontWeight('bold');
  }
  if (sh.getRange(1, SCAN_KOP.length).getValue() !== SCAN_KOP[SCAN_KOP.length - 1]) {
    sh.getRange(1, SCAN_KOP.length).setValue(SCAN_KOP[SCAN_KOP.length - 1]).setFontWeight('bold');
    sh.setColumnWidth(SCAN_KOP.length, 420);
  }
  return sh;
}
function scanRij_(sh, id) {
  var n = sh.getLastRow();
  if (n < 2 || !id) return null;
  var w = sh.getRange(2, 1, n - 1, SCAN_KOP.length).getValues();
  for (var i = w.length - 1; i >= 0; i--) if (String(w[i][0]) === String(id)) return { rij: i + 2, waarden: w[i] };
  return null;
}
function scanMap_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('SCAN_MAP'), map = null;
  if (id) { try { map = DriveApp.getFolderById(id); } catch (e) { map = null; } }
  if (!map) {
    var it = DriveApp.getFoldersByName(SCAN_MAPNAAM);
    map = it.hasNext() ? it.next() : DriveApp.createFolder(SCAN_MAPNAAM);
    p.setProperty('SCAN_MAP', map.getId());
  }
  return map;
}
function scanSubmap_(id) {
  var hoofd = scanMap_(), it = hoofd.getFolders();
  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf(id) === 0) return f; }
  return hoofd.createFolder(id);
}
function scanTabel_(naam) {
  var ss = scanSs_(), sh = ss && ss.getSheetByName(naam);
  if (!sh || sh.getLastRow() < 1) return null;
  var w = sh.getDataRange().getValues();
  return { kop: w[0].map(function (k) { return String(k).trim().toLowerCase(); }), rijen: w.slice(1) };
}
function scanKol_(kop, namen) {
  for (var i = 0; i < namen.length; i++) { var j = kop.indexOf(namen[i]); if (j >= 0) return j; }
  return -1;
}

/* Proef vanuit de editor: controleert sleutel en tabbladen zonder iets op te slaan. */
function testScan() {
  console.log('Sleutel aanwezig: ' + !!PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY'));
  var t = scanTabel_('Werkorders');
  console.log('Werkorders-kolommen: ' + (t ? t.kop.join(', ') : 'tabblad niet gevonden'));
  if (t && t.rijen.length) console.log('Eerste werkorder: ' + JSON.stringify(scanZoekWo_({ id: String(t.rijen[0][scanKol_(t.kop, ['id', 'werkorder id'])]) })));
}
