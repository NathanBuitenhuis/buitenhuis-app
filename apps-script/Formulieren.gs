/* Formulieren.gs – keuringsformulieren uit de app:
 *   - Opleverrapportage onderhoud ketel (Werkbon gasverbrandingstoestel V2406-2)
 *   - Gasdichtheidsverklaring (met doorlopend nummer)
 *   - Foto's bij de keuring stacaravan / chalet
 * Maakt per formulier een PDF (met foto's) in Google Drive, map "Buitenhuis formulieren",
 * en houdt een lijst bij op het tabblad "Formulieren".
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script openen > + (Bestand toevoegen) > Script > naam "Formulieren" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req): direct onder de regel  if (!wie) return { ... opnieuw ... }
 *    en vóór  switch (req.actie)  deze regel toevoegen:
 *      var fa = formulierActie_(req, wie); if (fa) return fa;
 * 3. Opslaan > Implementeren > Implementaties beheren > potloodje > Versie: Nieuwe versie > Implementeren
 *    (de /exec-URL blijft hetzelfde). Bij de vraag om toegang: toestaan (Drive + Spreadsheet).
 *
 * Instellen (optioneel, Projectinstellingen > Scripteigenschappen):
 *   GD_LAATSTE_NUMMER = laatst gebruikte nummer gasdichtheidsverklaring (standaard 5346, uit het Excel-bestand)
 *   FORM_KANTOOR      = namen die alle formulieren mogen zien, met komma's (bijv. "Nathan, Lisanne")
 */

var FORM_MAP = 'Buitenhuis formulieren';
var FORM_TAB = 'Formulieren';
var FORM_LOGO = 'https://nathanbuitenhuis06-dot.github.io/buitenhuis-app/icons/logo-pdf.png';
var GD_START = 5346;
var FORM_SOORTEN = {
  ketel: { titel: 'Opleverrapportage onderhoud ketel', map: 'Opleverrapportage onderhoud ketel' },
  gasdicht: { titel: 'Gasdichtheidsverklaring', map: 'Gasdichtheidsverklaringen' },
  fotos: { titel: "Foto's bij keuring", map: "Foto's keuringen" }
};
var FORM_KOP = ['ID', 'Tijd', 'Wie', 'Soort', 'Titel', 'Klant', 'Locatie', 'Nummer', 'Werkorder', 'PDF', "Foto's", 'Gegevens', 'Email klant', 'Gemaild'];

function formulierActie_(req, wie, kantoor) {
  if (!req || ['formulier', 'formulieren', 'formulierMail', 'pdf'].indexOf(req.actie) < 0) return null;
  if (req.actie === 'pdf' && req.soort !== 'formulier') return null;
  if (wie && typeof wie === 'object') {
    if (kantoor === undefined) kantoor = !!(wie.kantoor || /beheer|kantoor/i.test(String(wie.rol || '')));
    wie = wie.naam || wie.name || '';
  }
  wie = String(wie || '');
  // Kantoor = rol 'kantoor' of 'beheer' (zelfde als data_() in Code.gs).
  if (kantoor === undefined && wie && typeof medewerkers_ === 'function') {
    try {
      var mw = (medewerkers_() || []).filter(function (x) { return String(x.naam || '').toLowerCase() === wie.toLowerCase(); })[0];
      kantoor = !!(mw && (mw.rol === 'kantoor' || mw.rol === 'beheer'));
    } catch (e) { kantoor = false; }
  }
  var extra = String(PropertiesService.getScriptProperties().getProperty('FORM_KANTOOR') || '').toLowerCase().split(',').map(function (x) { return x.trim(); });
  kantoor = !!kantoor || (wie && extra.indexOf(wie.toLowerCase()) >= 0);
  try {
    if (req.actie === 'formulier') return formulierOpslaan_(req, wie, kantoor);
    if (req.actie === 'formulieren') return { ok: true, formulieren: formulierenLijst_(wie, kantoor) };
    if (req.actie === 'formulierMail') return formulierMail_(req, wie, kantoor);
    return formulierPdf_(req, wie, kantoor);
  } catch (e) {
    console.error('Formulier fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Formulier opslaan lukte niet: ' + (e && e.message || e) };
  }
}

/* ---------- opslaan ---------- */
function formulierOpslaan_(req, wie, kantoor) {
  var soort = String(req.soort || '');
  var def = FORM_SOORTEN[soort];
  if (!def) return { ok: false, fout: 'Onbekend formulier' };
  var v = req.velden || {};
  var fotos = (req.fotos || []).filter(function (f) { return /^data:image\//.test(String(f)); }).slice(0, 10);
  if (soort === 'ketel' && !v.klant && !v.locatie && !req.werkorder) return { ok: false, fout: 'Vul de klant of locatie in.' };
  if (soort === 'gasdicht') {
    if (!v.naam && !v.locatie && !req.werkorder) return { ok: false, fout: 'Vul de naam of locatie in.' };
    if (!req.handtekening) return { ok: false, fout: 'Paraaf / handtekening ontbreekt.' };
  }
  if (soort === 'fotos' && !fotos.length) return { ok: false, fout: "Geen foto's ontvangen." };
  var email = String(v.email || '').replace(/\s+/g, '').toLowerCase();
  if (req.mailen) {
    if (!FORM_EMAIL_RE.test(email)) return { ok: false, fout: 'Het e-mailadres van de klant klopt niet.' };
    if (!formMailAan_()) return { ok: false, fout: 'Mailen vanaf info@ is nog niet gekoppeld. Verstuur zonder mail.' };
  }

  var nummer = soort === 'gasdicht' ? volgendGasNummer_() : '';
  var klant = v.klant || v.naam || '';
  var locatie = soort === 'ketel' ? [v.locatie, v.kavel ? 'kavel ' + v.kavel : ''].filter(String).join(', ') : (v.locatie || '');
  var titel = soort === 'ketel' ? (v.soort || def.titel) : soort === 'fotos' ? (v.titel || def.titel) : 'Nr. ' + nummer;

  var html = soort === 'ketel' ? htmlKetel_(req, wie) : soort === 'gasdicht' ? htmlGas_(req, nummer, wie) : htmlFotos_(req, wie);
  html += fotosHtml_(fotos);
  var naam = [soort === 'gasdicht' ? 'Gasdichtheidsverklaring ' + nummer : def.titel, klant, locatie, datumNl_(v.datum)].filter(String).join(' - ').replace(/[\\\/:*?"<>|]/g, '');
  var map = formMap_(def.map);
  var pdf = map.createFile(Utilities.newBlob(paginaHtml_(html), 'text/html', naam + '.html').getAs('application/pdf').setName(naam + '.pdf'));
  if (fotos.length) {
    var fm = map.createFolder(naam + " - foto's");
    fotos.forEach(function (f, i) {
      var m = String(f).match(/^data:(image\/\w+);base64,(.*)$/);
      if (m) fm.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], 'foto ' + (i + 1) + '.jpg'));
    });
  }

  var id = 'FM-' + Utilities.getUuid().slice(0, 8);
  var gegevens = JSON.stringify({ velden: v, controles: req.controles || [], metingen: req.metingen || [], slot: req.slot || [], opmerking: req.opmerking || '' });
  formTab_().appendRow([id, new Date(), wie, soort, titel, klant, locatie, nummer, req.werkorder || '', pdf.getId(), fotos.length, gegevens.slice(0, 45000), email, '']);

  var melding = soort === 'gasdicht' ? 'Gasdichtheidsverklaring nr. ' + nummer + ' is opgeslagen' :
    soort === 'ketel' ? 'Opleverrapportage is opgeslagen' : fotos.length + " foto's zijn opgeslagen";
  var waarschuwing = false;
  if (req.mailen) {
    try { formMailStuur_(id, email, pdf); melding += ' en gemaild naar ' + email; }
    catch (e) { console.error('Formulier mail fout: ' + (e && e.stack || e)); melding += ', maar mailen lukte niet. Probeer het later via de lijst.'; waarschuwing = true; }
  }
  return { ok: true, melding: melding, waarschuwing: waarschuwing, nummer: nummer, formulieren: formulierenLijst_(wie, kantoor) };
}

function volgendGasNummer_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var p = PropertiesService.getScriptProperties();
    var n = Number(p.getProperty('GD_LAATSTE_NUMMER') || GD_START) + 1;
    p.setProperty('GD_LAATSTE_NUMMER', String(n));
    return String(n);
  } finally { lock.releaseLock(); }
}

/* ---------- lijst en PDF ---------- */
function formulierenLijst_(wie, kantoor) {
  var sh = formTab_(), n = sh.getLastRow();
  if (n < 2) return [];
  var start = Math.max(2, n - 499);
  var rijen = sh.getRange(start, 1, n - start + 1, 14).getValues();
  var tz = Session.getScriptTimeZone() || 'Europe/Amsterdam';
  return rijen.filter(function (r) { return r[0] && (kantoor || String(r[2]).toLowerCase() === String(wie).toLowerCase()); })
    .reverse().slice(0, 60).map(function (r) {
      return {
        id: r[0], tijd: r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'dd-MM HH:mm') : String(r[1]), wie: r[2], soort: r[3], titel: r[4],
        klant: r[5], locatie: r[6], nummer: String(r[7] || ''), werkorder: r[8], pdf: r[9] ? 'ja' : '', fotos: Number(r[10]) || 0,
        email: String(r[12] || ''), gemaild: r[13] ? 'ja' : ''
      };
    });
}

function formulierPdf_(req, wie, kantoor) {
  var sh = formTab_(), n = sh.getLastRow();
  if (n < 2) return { ok: false, fout: 'Niet gevonden' };
  var rijen = sh.getRange(2, 1, n - 1, 10).getValues();
  for (var i = rijen.length - 1; i >= 0; i--) {
    var r = rijen[i];
    if (r[0] !== req.id) continue;
    if (!kantoor && String(r[2]).toLowerCase() !== String(wie).toLowerCase()) return { ok: false, fout: 'Geen toegang tot dit formulier' };
    var f = DriveApp.getFileById(r[9]);
    return { ok: true, pdf: Utilities.base64Encode(f.getBlob().getBytes()), naam: f.getName() };
  }
  return { ok: false, fout: 'Niet gevonden' };
}

/* ---------- mailen naar de klant (via verstuurMail_ uit Code.gs, vanaf info@) ---------- */
var FORM_EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
function formMailAan_() {
  return typeof verstuurMail_ === 'function' && !!PropertiesService.getScriptProperties().getProperty('MS_REFRESH');
}

function formulierMail_(req, wie, kantoor) {
  var email = String(req.email || '').replace(/\s+/g, '').toLowerCase();
  if (!FORM_EMAIL_RE.test(email)) return { ok: false, fout: 'Het e-mailadres van de klant klopt niet.' };
  if (!formMailAan_()) return { ok: false, fout: 'Mailen vanaf info@ is nog niet gekoppeld.' };
  var sh = formTab_(), n = sh.getLastRow();
  var rijen = n > 1 ? sh.getRange(2, 1, n - 1, 10).getValues() : [];
  for (var i = rijen.length - 1; i >= 0; i--) {
    var r = rijen[i];
    if (r[0] !== req.id) continue;
    if (!kantoor && String(r[2]).toLowerCase() !== String(wie).toLowerCase()) return { ok: false, fout: 'Geen toegang tot dit formulier' };
    if (r[3] === 'fotos') return { ok: false, fout: "Foto's worden niet los gemaild." };
    formMailStuur_(r[0], email, DriveApp.getFileById(r[9]));
    return { ok: true, melding: 'Gemaild naar ' + email, formulieren: formulierenLijst_(wie, kantoor) };
  }
  return { ok: false, fout: 'Niet gevonden' };
}

function formMailStuur_(id, email, pdf) {
  var sh = formTab_(), n = sh.getLastRow();
  var rijen = sh.getRange(2, 1, n - 1, 14).getValues(), rij = -1, r = null;
  for (var i = rijen.length - 1; i >= 0; i--) if (rijen[i][0] === id) { rij = i + 2; r = rijen[i]; break; }
  if (!r) throw new Error('Formulier niet gevonden');
  var g = {}; try { g = JSON.parse(r[11] || '{}').velden || {}; } catch (e) { g = {}; }
  var gas = r[3] === 'gasdicht';
  var waar = String(r[6] || '');
  var onderwerp = (gas ? 'Gasdichtheidsverklaring nr. ' + r[7] : 'Opleverrapportage ' + String(r[4] || 'onderhoud').toLowerCase()) + (waar ? ' - ' + waar : '');
  var html = '<p>Beste ' + e_(r[5] || 'klant') + ',</p>' +
    '<p>In de bijlage vindt u ' + (gas ? 'de verklaring van gasdichtheid' : 'het opleverings- en beproevingsrapport van het gasverbrandingstoestel') +
    (waar ? ' (' + e_(waar) + ')' : '') + (g.datum ? ' van ' + e_(datumNl_(g.datum)) : '') + '.</p>' +
    '<p>Heeft u vragen? Beantwoord dan deze e-mail of bel ons op (055) 506 14 92.</p>' +
    '<p>Met vriendelijke groet,<br><br>Buitenhuis Recreatie Techniek<br>Wilmersdorf 14, 7327 AC Apeldoorn<br>(055) 506 14 92 · info@buitenhuisrecreatietechniek.nl</p>';
  verstuurMail_(email, onderwerp, html, pdf.getBlob().setName(pdf.getName()));
  var oud = String(r[13] || '');
  var tz = Session.getScriptTimeZone() || 'Europe/Amsterdam';
  sh.getRange(rij, 13, 1, 2).setValues([[email, (oud ? oud + '; ' : '') + email + ' ' + Utilities.formatDate(new Date(), tz, 'dd-MM-yyyy HH:mm')]]);
}

/* ---------- opslagplekken ---------- */
function formTab_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var p = PropertiesService.getScriptProperties(), id = p.getProperty('FORM_SHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
    else {
      ss = SpreadsheetApp.create('Buitenhuis formulieren (lijst)');
      p.setProperty('FORM_SHEET_ID', ss.getId());
    }
  }
  var sh = ss.getSheetByName(FORM_TAB);
  if (!sh) {
    sh = ss.insertSheet(FORM_TAB);
    sh.appendRow(FORM_KOP);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, FORM_KOP.length).setFontWeight('bold');
  } else if (sh.getLastColumn() < FORM_KOP.length) {
    sh.getRange(1, 1, 1, FORM_KOP.length).setValues([FORM_KOP]).setFontWeight('bold');
  }
  return sh;
}

function formMap_(sub) {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('FORM_MAP_ID'), hoofd = null;
  if (id) { try { hoofd = DriveApp.getFolderById(id); } catch (e) { hoofd = null; } }
  if (!hoofd) {
    var it = DriveApp.getFoldersByName(FORM_MAP);
    hoofd = it.hasNext() ? it.next() : DriveApp.createFolder(FORM_MAP);
    p.setProperty('FORM_MAP_ID', hoofd.getId());
  }
  var s = hoofd.getFoldersByName(sub);
  return s.hasNext() ? s.next() : hoofd.createFolder(sub);
}

/* ---------- PDF-opmaak ---------- */
function e_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function datumNl_(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : String(iso || ''); }

function logoData_() {
  var c = CacheService.getScriptCache(), d = c.get('formLogo');
  if (d) return d;
  try {
    var r = UrlFetchApp.fetch(FORM_LOGO, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return '';
    d = 'data:image/png;base64,' + Utilities.base64Encode(r.getContent());
    if (d.length < 90000) c.put('formLogo', d, 21600);
    return d;
  } catch (e) { return ''; }
}

function paginaHtml_(binnen) {
  return '<html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:14mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#1d2125}' +
    'h1{font-size:15pt;margin:4px 0 12px}h2{font-size:11pt;margin:14px 0 4px;text-decoration:underline}' +
    'table{border-collapse:collapse;width:100%}td,th{padding:4px 6px;vertical-align:top;text-align:left}' +
    '.k td{border-bottom:1px dotted #9aa1a8}.k td.l{color:#555;width:22%;white-space:nowrap}' +
    '.r td{border-bottom:1px solid #dfe2e6}.r td.w{width:30%;font-weight:bold}.r th{border-bottom:2px solid #24282c;font-size:9.5pt}' +
    '.kop{width:100%;margin-bottom:6px}.kop td{padding:0}.adr{font-size:9pt;line-height:1.35}.adr b{color:#f28a1c}' +
    '.fotos{page-break-before:always}.fotos img{width:48%;margin:0 1% 8px 0;border:1px solid #ccc}' +
    '.vk{font-size:11pt;line-height:1.6;text-align:justify;margin:16px 0}.nr{font-size:10pt;color:#555}' +
    '.sig{height:70px}.lijn{border-top:2px solid #24282c;margin:10px 0}' +
    '</style></head><body>' + binnen + '</body></html>';
}

function kopBlok_(metAdres) {
  var logo = logoData_();
  return '<table class="kop"><tr><td class="adr">' + (metAdres ? 'Wilmersdorf 14<br>7327 AC&nbsp; Apeldoorn<br><b>Telefoon</b>&nbsp; 055 - 506 14 92<br><b>E-mail</b>&nbsp; info@buitenhuisrecreatietechniek.nl' : '') +
    '</td><td style="text-align:right">' + (logo ? '<img src="' + logo + '" style="height:46px">' : '<b>Buitenhuis Recreatie Techniek</b>') + '</td></tr></table>';
}

function rijen2_(paren) {
  var h = '<table class="k">';
  for (var i = 0; i < paren.length; i += 2) {
    var a = paren[i], b = paren[i + 1];
    h += '<tr><td class="l">' + e_(a[0]) + '</td><td>' + e_(a[1]) + '</td>' + (b ? '<td class="l">' + e_(b[0]) + '</td><td>' + e_(b[1]) + '</td>' : '<td></td><td></td>') + '</tr>';
  }
  return h + '</table>';
}

function htmlKetel_(req, wie) {
  var v = req.velden || {};
  var h = kopBlok_(false) + '<h1>Opleverings- en beproevingsrapport Gasverbrandingstoestel</h1>';
  if (v.soort) h += '<p><b>' + e_(v.soort) + '</b></p>';
  h += rijen2_([
    ['Datum', datumNl_(v.datum)], ['Kavel', v.kavel], ['Locatie', v.locatie], ['merk/type toestel', v.toestel],
    ['Klant', v.klant], ['Serienummer/bouwjaar', v.serie], ['Adres', v.adres], ['toestel classificatie', v.classificatie],
    ['pc/plaats', [v.postcode, v.plaats].filter(String).join('  ')], ['gassoort', v.gassoort],
    ['Technicus', v.technicus || wie], ['Meetapp.', [v.rookgasmeter, v.drukmeter].filter(String).join(' / ')]
  ]);
  var nFoto = (req.fotos || []).length;
  h += '<table class="r" style="margin-top:14px"><tr><th></th><th>akkoord/waarde</th></tr>' +
    (req.controles || []).map(function (c) {
      var w = c.waarde || '';
      if (/opleveringsfoto/i.test(c.oms) && nFoto) w = (w ? w + ' - ' : '') + nFoto + " foto('s), zie bijlage";
      return '<tr><td>' + e_(c.oms) + '</td><td class="w">' + e_(w) + '</td></tr>';
    }).join('') + '</table>';
  h += '<h2>metingen</h2><table class="r">' + (req.metingen || []).map(function (m) {
    return '<tr><td>' + e_(m.oms).replace(/O2/g, 'O<sub>2</sub>').replace(/CO<sub>2<\/sub>|CO2/g, 'CO<sub>2</sub>') + '</td><td class="w">' + (m.waarde ? e_(m.waarde) + (m.eenheid ? ' ' + e_(m.eenheid) : '') : '') + '</td></tr>';
  }).join('') + '</table>';
  h += '<h2>opmerking:</h2><p>' + (e_(req.opmerking || '').replace(/\n/g, '<br>') || '-') + '</p>';
  h += '<table class="r">' + (req.slot || []).map(function (c) { return '<tr><td>' + e_(c.oms) + '</td><td class="w">' + e_(c.waarde) + '</td></tr>'; }).join('') + '</table>';
  if (req.handtekening) h += '<p style="margin-top:14px">Paraaf technicus:<br><img class="sig" src="' + req.handtekening + '"></p>';
  return h;
}

function htmlGas_(req, nummer, wie) {
  var v = req.velden || {};
  var tekst = 'de propaan-/aardgas leiding is gecontroleerd op gasdichtheid en dat de installatie tot de gasafsluiters zijn afgeperst en gasdicht zijn bevonden. Deze verklaring is een momentopname en geldend tot het moment dat er werkzaamheden aan de installatie zijn uitgevoerd.';
  return kopBlok_(true) +
    '<h1 style="text-align:center;margin-top:30px">VERKLARING VAN GASDICHTHEID</h1><p class="nr" style="text-align:center">Nr. ' + e_(nummer) + '</p><div class="lijn"></div>' +
    '<p style="margin-top:16px">Hierbij verklaart ondergetekende dat op datum: &nbsp;<b>' + e_(datumNl_(v.datum)) + '</b></p>' +
    '<table class="k" style="width:85%;margin:10px auto">' +
    [['Locatie', v.locatie], ['Naam', v.naam], ['Adres', v.adres], ['Postcode/Plaats', v.postcode]].map(function (p) {
      return '<tr><td class="l"><b>' + e_(p[0]) + '</b></td><td style="padding:10px 6px">' + e_(p[1]) + '</td></tr>';
    }).join('') + '</table>' +
    '<p class="vk">' + e_(tekst) + '</p>' +
    '<table class="k" style="margin-top:20px"><tr><td class="l"><b>Keurmeester:</b></td><td>' + e_(v.keurmeester || wie) + '</td><td class="l"><b>Plaats:</b></td><td>' + e_(v.plaats) +
    '</td><td class="l"><b>Datum:</b></td><td>' + e_(datumNl_(v.datum2 || v.datum)) + '</td></tr></table>' +
    '<p style="margin-top:30px">Paraaf/handtekening: &nbsp;' + (req.handtekening ? '<img class="sig" src="' + req.handtekening + '" style="vertical-align:middle">' : '') + '</p>' +
    '<p>Buitenhuis Recreatie Techniek B.V.</p><div class="lijn"></div>';
}

function htmlFotos_(req, wie) {
  var v = req.velden || {};
  return kopBlok_(false) + '<h1>' + e_(v.titel || "Foto's bij keuring") + " - foto's</h1>" +
    rijen2_([['Klant', v.klant], ['Locatie', v.locatie], ['Datum', datumNl_(v.datum)], ['Monteur', wie]]);
}

function fotosHtml_(fotos) {
  if (!fotos.length) return '';
  return '<div class="fotos"><h2>Foto\'s</h2>' + fotos.map(function (f) { return '<img src="' + f + '">'; }).join('') + '</div>';
}

/* Proef vanuit de editor: maakt een test-PDF in de map en een regel op het tabblad. */
function testFormulier() {
  var r = formulierActie_({ actie: 'formulier', soort: 'ketel', velden: { soort: 'Onderhoud ketel', datum: '2026-12-10', klant: 'Test', locatie: 'Testpark', kavel: '1', technicus: 'Test' },
    controles: [{ oms: 'Gasdichtheid toevoerleiding', waarde: 'Akkoord' }], metingen: [{ oms: 'branderdruk', eenheid: 'mbar', waarde: '12' }], slot: [], opmerking: 'Proef' }, 'Test', true);
  console.log(JSON.stringify(r).slice(0, 500));
}
