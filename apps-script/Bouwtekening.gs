/* Bouwtekening.gs – bouwtekeningen uit de app (scherm Bouwtekening, alleen kantoor).
 * De app maakt de PDF zelf; deze code bewaart hem in Google Drive (map "Buitenhuis bouwtekeningen"),
 * zet een regel op het tabblad "Bouwtekeningen" en mailt hem (als er een adres is ingevuld).
 * Mailen gaat via verstuurMail_ uit Code.gs (Google, antwoordadres info@, zie Mail.gs).
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script openen > + (Bestand toevoegen) > Script > naam "Bouwtekening" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req): direct onder de regel van Formulieren
 *      var fa = formulierActie_(req, wie); if (fa) return fa;
 *    deze regel toevoegen:
 *      var bt = bouwtekeningActie_(req, wie); if (bt) return bt;
 * 3. Opslaan > Implementeren > Implementaties beheren > potloodje > Versie: Nieuwe versie > Implementeren.
 *
 * Later: bestand ook bij de werkorder in Bouwmakers zetten (kolom "Naar Bouwmakers" is daar al voor).
 */

var BT_MAP = 'Buitenhuis bouwtekeningen';
var BT_TAB = 'Bouwtekeningen';
var BT_KOP = ['Tijd', 'Wie', 'Werkorder', 'Locatie', 'Bestand', 'PDF', 'Gemaild naar', 'Naar Bouwmakers'];
var BT_MAX = 20 * 1024 * 1024;

function bouwtekeningActie_(req, wie) {
  if (!req || req.actie !== 'bouwtekening') return null;
  var naam = wie && typeof wie === 'object' ? (wie.naam || wie.name || '') : String(wie || '');
  if (!btKantoor_(wie, naam)) return { ok: false, fout: 'Bouwtekeningen zijn alleen voor kantoor.' };
  try {
    var data = String(req.pdf || '');
    if (!data || data.length > BT_MAX * 1.4) return { ok: false, fout: 'Geen (of te grote) PDF ontvangen.' };
    var email = String(req.email || '').replace(/\s+/g, '').toLowerCase();
    if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email)) return { ok: false, fout: 'Het e-mailadres klopt niet.' };
    var bestand = String(req.bestandsnaam || 'Bouwtekening_berging.pdf').replace(/[^\w.\- ]+/g, '_');
    if (!/\.pdf$/i.test(bestand)) bestand += '.pdf';
    var blob = Utilities.newBlob(Utilities.base64Decode(data), 'application/pdf', bestand);
    var file = btMap_().createFile(blob);
    var wo = String(req.wo || ''), loc = String(req.locatie || '');

    if (email) {
      if (typeof verstuurMail_ !== 'function') return { ok: false, fout: 'Mailen staat (nog) niet aan. De PDF staat wel in Drive.' };
      var html = '<p>Beste,</p>' +
        (req.bericht ? '<p>' + btEsc_(req.bericht).replace(/\n/g, '<br>') + '</p>' : '<p>In de bijlage vindt u de bouwtekening van de berging' + (loc ? ' (' + btEsc_(loc) + ')' : '') + '.</p>') +
        '<p>Heeft u vragen of aanpassingen? Beantwoord dan deze e-mail of bel ons op (055) 506 14 92.</p>' +
        '<p>Met vriendelijke groet,<br><br>Buitenhuis Recreatie Techniek<br>Wilmersdorf 14, 7327 AC Apeldoorn<br>(055) 506 14 92 · info@buitenhuisrecreatietechniek.nl</p>';
      verstuurMail_(email, 'Bouwtekening berging' + (wo ? ' ' + wo : '') + (loc ? ' - ' + loc : ''), html, file.getBlob().setName(bestand));
    }
    var tz = Session.getScriptTimeZone() || 'Europe/Amsterdam';
    btTab_().appendRow([Utilities.formatDate(new Date(), tz, 'dd-MM-yyyy HH:mm'), naam, wo, loc, bestand, file.getUrl(), email, '']);
    return { ok: true, melding: email ? 'Gemaild naar ' + email : 'Opgeslagen in Drive', url: file.getUrl() };
  } catch (e) {
    console.error('Bouwtekening fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Bouwtekening versturen lukte niet: ' + (e && e.message || e) };
  }
}

function btKantoor_(wie, naam) {
  if (wie && typeof wie === 'object' && (wie.kantoor || /beheer|kantoor/i.test(String(wie.rol || '')))) return true;
  if (naam && typeof medewerkers_ === 'function') {
    try {
      var mw = (medewerkers_() || []).filter(function (x) { return String(x.naam || '').toLowerCase() === naam.toLowerCase(); })[0];
      if (mw && (mw.rol === 'kantoor' || mw.rol === 'beheer')) return true;
    } catch (e) { /* verder */ }
  }
  var extra = String(PropertiesService.getScriptProperties().getProperty('FORM_KANTOOR') || '').toLowerCase().split(',').map(function (x) { return x.trim(); });
  return !!naam && extra.indexOf(naam.toLowerCase()) >= 0;
}

function btMap_() {
  var it = DriveApp.getFoldersByName(BT_MAP);
  return it.hasNext() ? it.next() : DriveApp.createFolder(BT_MAP);
}

function btTab_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('FORM_SHEET_ID'));
  var sh = ss.getSheetByName(BT_TAB);
  if (!sh) { sh = ss.insertSheet(BT_TAB); sh.appendRow(BT_KOP); sh.setFrozenRows(1); sh.getRange(1, 1, 1, BT_KOP.length).setFontWeight('bold'); }
  return sh;
}

function btEsc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
