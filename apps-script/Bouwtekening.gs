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
  if (!req || (req.actie !== 'bouwtekening' && req.actie !== 'bouwtekeningFoto')) return null;
  var naam = wie && typeof wie === 'object' ? (wie.naam || wie.name || '') : String(wie || '');
  if (!btKantoor_(wie, naam)) return { ok: false, fout: 'Bouwtekeningen zijn alleen voor kantoor.' };
  if (req.actie === 'bouwtekeningFoto') {
    try { return btFotoLezen_(req.fotos || []); }
    catch (e) { console.error('Bouwtekening foto: ' + (e && e.stack || e)); return { ok: false, fout: 'Foto uitlezen lukte niet: ' + (e && e.message || e) }; }
  }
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

/* ---------- foto van schets / opname -> velden van het formulier (Claude) ---------- */
var BT_VELDEN = {
  Wo: 'werkordernummer, als W-xxxxx', Offerte: 'offertenummer', Locatie: 'park, kavel, adres', Opdrachtgever: 'naam klant',
  Lengte: 'lengte voorzijde in mm (getal)', Breedte: 'breedte zijkant in mm (getal)', Hoogte: 'hoogte (hoogste punt) in mm (getal)',
  Chalet: 'welke wand tegen het chalet staat: achter|voor|links|rechts|geen',
  DeurWand: 'wand met de deur: voor|achter|links|rechts', DeurPlek: 'midden|links|rechts|maat', DeurAfstand: 'bij maat: mm van linkerhoek tot deur (gezien van buiten)',
  DeurB: 'deurbreedte mm', DeurH: 'deurhoogte mm', Draai: 'buiten-links|buiten-rechts|binnen-links|binnen-rechts (scharnierkant gezien van buiten)',
  Buiten: 'buitenbekleding met maat, kleur, liggend/staand', Binnen: 'binnenbekleding (of geen)',
  Dak: 'plat-epdm|plat-bitumen|lessenaar-epdm|lessenaar-platen|zadel-pannen', HoogteLaag: 'lessenaar: hoogte laagste kant / zadeldak: goothoogte, mm',
  Afvoer: 'plek dakafvoer: linksachter|rechtsachter|linksvoor|rechtsvoor|geen', AfvoerNaar: 'waar de afvoer op aansluit (bijv. HWA chalet)',
  Roosters: 'aantal ventilatieroosters 0-4', Elektra: 'ja|nee', Isolatie: 'ja|nee', Vloer: 'vloer', Opmerking: 'overige bijzonderheden, kort'
};

function btFotoLezen_(fotos) {
  fotos = (fotos || []).slice(0, 4);
  if (!fotos.length) return { ok: false, fout: 'Geen foto ontvangen.' };
  var p = PropertiesService.getScriptProperties(), sleutel = p.getProperty('ANTHROPIC_API_KEY');
  if (!sleutel) return { ok: false, fout: 'AI-sleutel ontbreekt (ANTHROPIC_API_KEY).' };
  var inhoud = fotos.map(function (f) {
    var m = String(f).match(/^data:(image\/[a-z]+);base64,(.+)$/);
    return { type: 'image', source: { type: 'base64', media_type: m ? m[1] : 'image/jpeg', data: m ? m[2] : String(f) } };
  });
  var lijst = Object.keys(BT_VELDEN).map(function (k) { return '"' + k + '": ' + BT_VELDEN[k]; }).join('\n');
  inhoud.push({ type: 'text', text:
    'Dit is een foto van een schets of opname (vaak handgeschreven) van een berging die Buitenhuis Recreatie Techniek bouwt bij een chalet of stacaravan. ' +
    'Lees alle maten en gegevens, ook handschrift en maatlijnen. Afspraken: de voorzijde is de lange kant waar je tegenaan kijkt (lengte), links en rechts zijn gezien van voren; maten in mm (zet cm/m om naar mm). ' +
    'Geef ALLEEN JSON terug, zonder uitleg, met deze sleutels (laat een sleutel weg of leeg als je het niet zeker weet, verzin niets):\n' + lijst +
    '\nplus "navragen": [korte punten die onleesbaar of onduidelijk zijn].' });
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': sleutel, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: p.getProperty('SCAN_MODEL') || (typeof AI_MODEL !== 'undefined' ? AI_MODEL : 'claude-opus-5-5'), max_tokens: 2000, messages: [{ role: 'user', content: inhoud }] })
  });
  var code = res.getResponseCode(), body = res.getContentText();
  if (code !== 200) throw new Error('AI gaf fout ' + code + ': ' + body.slice(0, 200));
  var tekst = (JSON.parse(body).content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
  var m = tekst.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI gaf geen JSON terug');
  var u = JSON.parse(m[0]), velden = {};
  Object.keys(BT_VELDEN).forEach(function (k) { if (u[k] !== undefined && u[k] !== null && String(u[k]).trim() !== '') velden[k] = String(u[k]).trim(); });
  return { ok: true, velden: velden, navragen: (u.navragen || []).map(String).slice(0, 10) };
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
