/* Aanmaningen.gs – elke maandag een lijst met herinneringen/aanmaningen naar info@, kantoor keurt goed per mail.
 *
 * Werking
 * 1. Maandag vanaf 07:00 vraagt de server de iMac (sync/aanmaningen-sync.js) om de lijst: openstaande, te late
 *    verkoopfacturen uit Bouwmakers, per klant. Regels staan in de iMac-code (AANM_REGELS daar).
 * 2. Maandag 08:00 mailt de server de lijst (genummerd per klant) naar AANM_AAN (info@).
 * 3. Kantoor antwoordt op die mail: "verstuur", of "haal 2, 5 en Jansen weg en verstuur".
 *    Alleen antwoorden vanaf AANM_DOMEIN tellen, alleen op de mail van deze week, alleen vóór maandag 17:00.
 *    Twijfel (onbekend nummer/naam, geen "verstuur", "niet versturen") = er gaat niets weg en er komt een vraag terug.
 * 4. Na een geldig "verstuur" zet de server een opdracht klaar; de iMac verstuurt de herinneringen via Bouwmakers
 *    (eerst opnieuw kijken of de factuur nog open staat) en meldt het resultaat; info@ krijgt een bevestiging.
 *    PROEF: zolang scripteigenschap AANM_ECHT niet "ja" is, verstuurt de iMac NIETS en meldt alleen wat er zou gaan.
 *
 * Blad "Aanmaningen" (één regel per factuur per week) is het logboek. Blad "Niet herinneren" = uitzonderingen
 * (factuurnummer of klantnaam, tot en met datum, reden); kantoor mag dat blad zelf aanvullen.
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Aanmaningen" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req), bij de eerste regels:
 *      var am = aanmaningActie_(req); if (am) return am;
 * 3. aanmaningInstellen() één keer uitvoeren: maakt de bladen en de klok (elke 10 minuten).
 *    Google vraagt dan om toestemming voor Gmail (lezen en versturen): met het Google-account van Erik-Jan toestaan.
 * 4. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 * Scripteigenschappen (optioneel): AANM_AAN (standaard info@buitenhuisrecreatietechniek.nl),
 *   AANM_DOMEIN (standaard buitenhuisrecreatietechniek.nl), AANM_ECHT ("ja" = echt versturen).
 */

var AANM_TZ = 'Europe/Amsterdam';
var AANM_BLAD = 'Aanmaningen';
var AANM_UITZ_BLAD = 'Niet herinneren';
var AANM_KOP = ['Week', 'Nr', 'Klant', 'Relatie-id', 'Factuur-id', 'Factuur', 'Openstaand', 'Dagen te laat', 'Al eerder gestuurd', 'Soort', 'Status', 'Bijgewerkt'];
var AANM_LIJST_UUR = 7, AANM_MAIL_UUR = 8, AANM_DEADLINE_UUR = 17;

function aanmaningEig_(k, std) { return PropertiesService.getScriptProperties().getProperty(k) || std; }
function aanmaningAan_() { return aanmaningEig_('AANM_AAN', 'info@buitenhuisrecreatietechniek.nl'); }
function aanmaningDomein_() { return aanmaningEig_('AANM_DOMEIN', 'buitenhuisrecreatietechniek.nl').toLowerCase(); }
function aanmaningEcht_() { return aanmaningEig_('AANM_ECHT', '') === 'ja'; }
function aanmaningStand_() { try { return JSON.parse(aanmaningEig_('AANM_STAND', '{}')); } catch (e) { return {}; } }
function aanmaningZetStand_(s) { PropertiesService.getScriptProperties().setProperty('AANM_STAND', JSON.stringify(s)); }
function aanmaningNu_(d) {
  d = d || new Date();
  var f = function (p) { return Utilities.formatDate(d, AANM_TZ, p); };
  var datum = f('yyyy-MM-dd'), dag = Number(f('u'));
  // ISO-week (maandag = dag 1)
  var p = datum.split('-').map(Number), t = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 4 - dag));
  var w = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return { dag: dag, uur: Number(f('H')), min: Number(f('m')), datum: datum, tijd: f('yyyy-MM-dd HH:mm'), week: t.getUTCFullYear() + '-W' + ('0' + w).slice(-2) };
}
function aanmaningDeadlineMs_(s) {
  if (s.test) return (s.gemaildMs || Date.now()) + 3 * 3600000;
  return Utilities.parseDate(aanmaningNu_(new Date(s.gemaildMs || Date.now())).datum + ' ' + AANM_DEADLINE_UUR + ':00', AANM_TZ, 'yyyy-MM-dd HH:mm').getTime();
}

/* ---------- acties van de iMac (sync-sleutel) ---------- */
function aanmaningActie_(req) {
  if (!req || ['aanmaningVraag', 'aanmaningLijst', 'aanmaningResultaat'].indexOf(req.actie) < 0) return null;
  var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
  if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, fout: 'Even bezig, probeer zo opnieuw.' };
  try {
    var s = aanmaningStand_();
    if (req.actie === 'aanmaningVraag') {
      var uit = { ok: true, lijstMaken: s.status === 'vraag' || s.status === 'geen lijst', week: s.week || '', uitzonderingen: [] };
      if (uit.lijstMaken) uit.uitzonderingen = aanmaningUitzonderingen_();
      if (s.status === 'goedgekeurd') {
        uit.opdracht = aanmaningRegels_(s.week).filter(function (r) { return r.status === 'goedgekeurd'; })
          .map(function (r) { return { factuurId: r.factuurId, factuur: r.factuur, relatieId: r.relatieId, klant: r.klant, soort: r.soort }; });
        uit.echt = aanmaningEcht_();
        s.status = 'bezig'; s.opgehaald = aanmaningNu_().tijd; aanmaningZetStand_(s);
      }
      return uit;
    }
    if (req.actie === 'aanmaningLijst') {
      if (s.week !== req.week || (s.status !== 'vraag' && s.status !== 'geen lijst')) return { ok: true, genegeerd: true };
      aanmaningSchrijfLijst_(req.week, req.klanten || []);
      s.status = 'lijst'; s.lijstTijd = aanmaningNu_().tijd; s.klanten = (req.klanten || []).length;
      aanmaningZetStand_(s);
      var n = aanmaningNu_();
      if (s.test || (n.week === s.week && n.dag === 1 && n.uur >= AANM_MAIL_UUR && n.uur < AANM_DEADLINE_UUR)) aanmaningMailLijst_();
      return { ok: true };
    }
    if (req.actie === 'aanmaningResultaat') {
      if (s.status !== 'bezig' || s.week !== req.week) return { ok: true, genegeerd: true };
      aanmaningZetStatussen_(s.week, req.resultaten || []);
      s.status = 'klaar'; s.klaarTijd = aanmaningNu_().tijd; aanmaningZetStand_(s);
      aanmaningMailResultaat_(s, req.resultaten || [], !!req.echt);
      return { ok: true };
    }
  } finally { lock.releaseLock(); }
}

/* ---------- klok: elke 10 minuten ---------- */
function aanmaningKlok() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var n = aanmaningNu_(), s = aanmaningStand_();
    if (n.dag === 1 && n.uur >= AANM_LIJST_UUR && n.uur < AANM_DEADLINE_UUR && s.week !== n.week) {
      s = { week: n.week, status: 'vraag', sinds: n.tijd }; aanmaningZetStand_(s);
      return;
    }
    if (s.week !== n.week) return; // oude week: niets meer doen
    if (s.status === 'lijst' && n.dag === 1 && n.uur >= AANM_MAIL_UUR && n.uur < AANM_DEADLINE_UUR) { aanmaningMailLijst_(); return; }
    if (s.status === 'vraag' && !s.test && n.dag === 1 && n.uur >= AANM_MAIL_UUR + 1) {
      s.status = 'geen lijst'; aanmaningZetStand_(s);
      aanmaningMail_(aanmaningAan_(), 'Aanmaningen ' + s.week + ': lijst kon niet gemaakt worden',
        '<p>De iMac op kantoor heeft vanochtend geen lijst met herinneringen gemaakt. Staat de iMac aan en is Bouwmakers daar ingelogd?</p><p>Er is niets naar klanten verstuurd. Komt de lijst vóór ' + AANM_DEADLINE_UUR + ':00 alsnog binnen, dan krijgen jullie hem meteen.</p>');
      return;
    }
    if (s.status === 'gemaild') {
      aanmaningLeesAntwoorden_(s);
      s = aanmaningStand_();
      if (s.status === 'gemaild' && Date.now() >= aanmaningDeadlineMs_(s)) {
        s.status = 'vervallen'; aanmaningZetStand_(s);
        aanmaningZetAlles_(s.week, 'op lijst', 'vervallen (geen verstuur)');
        aanmaningMail_(aanmaningAan_(), 'Re: ' + aanmaningOnderwerp_(s.week),
          '<p>Er kwam op tijd geen duidelijk "verstuur". Deze week gaan er dus <b>geen</b> herinneringen weg. Volgende maandag komt er een nieuwe lijst.</p>');
      }
    }
    if (s.status === 'bezig' && s.opgehaald && (Date.now() - new Date(s.opgehaald.replace(' ', 'T') + ':00').getTime()) > 3 * 3600000 && !s.bezigGemeld) {
      s.bezigGemeld = true; aanmaningZetStand_(s);
      aanmaningMail_(aanmaningAan_(), 'Re: ' + aanmaningOnderwerp_(s.week), '<p>Let op: de iMac heeft de herinneringen 3 uur geleden opgepakt maar nog geen resultaat gemeld. Kijk in Bouwmakers (Verkoopfacturen, kolom laatste herinnering) wat er weg is.</p>');
    }
  } finally { lock.releaseLock(); }
}

/* ---------- mails ---------- */
function aanmaningOnderwerp_(week) { return 'Aanmaningen ' + week + ': goedkeuren'; }
function aanmaningMail_(aan, onderwerp, html) {
  var tekst = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|tr|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ');
  GmailApp.sendEmail(aan, onderwerp, tekst, { htmlBody: html, name: 'Buitenhuis app' });
}
function aanmaningGeld_(n) { return '€ ' + Number(n || 0).toFixed(2).replace('.', ','); }
function aanmaningEsc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

function aanmaningPerKlant_(regels) {
  var per = {}, volg = [];
  regels.forEach(function (r) {
    if (!per[r.nr]) { per[r.nr] = { nr: r.nr, klant: r.klant, facturen: [] }; volg.push(r.nr); }
    per[r.nr].facturen.push(r);
  });
  return volg.sort(function (a, b) { return a - b; }).map(function (k) { return per[k]; });
}

function aanmaningTabel_(klanten) {
  var h = '<table cellpadding="4" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px">' +
    '<tr style="background:#eee"><th align="left">Nr</th><th align="left">Klant</th><th align="left">Facturen</th><th align="right">Open</th><th align="left">Wat</th></tr>';
  klanten.forEach(function (k) {
    var tot = 0, soorten = {};
    var fs = k.facturen.map(function (f) { tot += Number(f.bedrag) || 0; soorten[f.soort] = 1; return aanmaningEsc_(f.factuur) + ' (' + f.dagen + ' d te laat' + (f.keer > 0 ? ', al ' + f.keer + 'x' : '') + ')'; });
    h += '<tr style="border-top:1px solid #ddd"><td><b>' + k.nr + '</b></td><td>' + aanmaningEsc_(k.klant) + '</td><td>' + fs.join('<br>') +
      '</td><td align="right">' + aanmaningGeld_(tot) + '</td><td>' + Object.keys(soorten).join(' + ') + '</td></tr>';
  });
  return h + '</table>';
}

function aanmaningMailLijst_() {
  var s = aanmaningStand_();
  var klanten = aanmaningPerKlant_(aanmaningRegels_(s.week).filter(function (r) { return r.status === 'op lijst'; }));
  var proef = aanmaningEcht_() ? '' : '<p style="color:#b00"><b>PROEF:</b> er gaat nog niets echt naar klanten. Antwoord wel zoals straks echt, dan testen we of het goed gelezen wordt.</p>';
  var html;
  if (!klanten.length) {
    html = proef + '<p>Goedemorgen,</p><p>Deze week hoeven er geen herinneringen of aanmaningen weg. Je hoeft niets te doen.</p>';
    s.status = 'klaar';
  } else {
    var tot = 0; klanten.forEach(function (k) { k.facturen.forEach(function (f) { tot += Number(f.bedrag) || 0; }); });
    html = proef + '<p>Goedemorgen,</p><p>Deze <b>' + klanten.length + ' klanten</b> krijgen deze week een herinnering of aanmaning (samen ' + aanmaningGeld_(tot) + ' open).</p>' +
      '<p><b>Wat moet je doen?</b> Klik op Beantwoorden en typ:</p><ul><li><b>verstuur</b> = alles hieronder gaat weg</li>' +
      '<li><b>haal 2, 5 en Jansen weg en verstuur</b> = eerst die eruit, de rest gaat weg (nummer of klantnaam mag allebei)</li></ul>' +
      '<p>Zonder "verstuur" gaat er niets weg. Antwoord vóór ' + (s.test ? Utilities.formatDate(new Date(Date.now() + 3 * 3600000), AANM_TZ, 'HH:mm') : AANM_DEADLINE_UUR + ':00') + ' vandaag, anders vervalt deze lijst.<br>' +
      'Klant nooit meer of voorlopig niet herinneren? Zet hem in het blad "' + AANM_UITZ_BLAD + '" van de app-Sheet.</p>' +
      aanmaningTabel_(klanten) +
      '<p style="color:#777;font-size:12px">Herinnering = eerste keer. Aanmaning = al eerder herinnerd. Al betaald voordat het weggaat? Dan valt hij er vanzelf uit.</p>';
    s.status = 'gemaild';
  }
  aanmaningMail_(aanmaningAan_(), aanmaningOnderwerp_(s.week), html);
  s.gemaild = aanmaningNu_().tijd; s.gemaildMs = Date.now(); s.gelezen = [];
  aanmaningZetStand_(s);
}

function aanmaningMailResultaat_(s, res, echt) {
  var regels = aanmaningRegels_(s.week);
  var per = function (st) { return regels.filter(function (r) { return r.status.indexOf(st) === 0; }); };
  var weg = per(echt ? 'verstuurd' : 'proef'), betaald = per('al betaald'), fout = per('fout');
  var lijst = function (rs) { return '<ul>' + rs.map(function (r) { return '<li>' + aanmaningEsc_(r.klant) + ' – ' + aanmaningEsc_(r.factuur) + ' (' + r.soort + ')' + (r.status.indexOf('fout') === 0 ? ': ' + aanmaningEsc_(r.status) : '') + '</li>'; }).join('') + '</ul>'; };
  var html = (echt ? '<p>Klaar. Deze herinneringen/aanmaningen zijn via Bouwmakers verstuurd:</p>' : '<p style="color:#b00"><b>PROEF:</b> er is niets naar klanten gegaan. Dit zou er verstuurd zijn:</p>') + lijst(weg);
  if (betaald.length) html += '<p>Inmiddels betaald, dus niet verstuurd:</p>' + lijst(betaald);
  if (fout.length) html += '<p style="color:#b00">Niet gelukt (graag zelf in Bouwmakers doen):</p>' + lijst(fout);
  aanmaningMail_(aanmaningAan_(), 'Re: ' + aanmaningOnderwerp_(s.week), html);
}

/* ---------- antwoord lezen ---------- */
function aanmaningLeesAntwoorden_(s) {
  var domein = aanmaningDomein_(), ik = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var threads = GmailApp.search('subject:"' + aanmaningOnderwerp_(s.week) + '" newer_than:3d', 0, 10);
  var berichten = [];
  threads.forEach(function (t) { t.getMessages().forEach(function (m) { berichten.push(m); }); });
  berichten.sort(function (a, b) { return a.getDate() - b.getDate(); });
  var gelezen = s.gelezen || [];
  for (var i = 0; i < berichten.length; i++) {
    var m = berichten[i], id = m.getId();
    if (gelezen.indexOf(id) >= 0 || m.getDate().getTime() < (s.gemaildMs || 0)) continue;
    var van = String(m.getFrom()).toLowerCase(), adres = (van.match(/<([^>]+)>/) || [null, van])[1].trim();
    if (!/^re\s*:|^antw\s*:|^aw\s*:/i.test(m.getSubject())) { gelezen.push(id); continue; } // onze eigen mails
    gelezen.push(id); s.gelezen = gelezen; aanmaningZetStand_(s);
    if (adres === ik || adres.slice(-(domein.length + 1)) !== '@' + domein) continue; // alleen kantoor telt, nooit onze eigen mails
    var regels = aanmaningRegels_(s.week).filter(function (r) { return r.status === 'op lijst'; });
    var klanten = aanmaningPerKlant_(regels);
    var uit = aanmaningLeesTekst_(m.getPlainBody(), klanten);
    if (!uit.ok) {
      m.reply('', { htmlBody: '<p>Ik heb je antwoord niet zeker begrepen, dus er is <b>niets</b> verstuurd.</p><p>' + aanmaningEsc_(uit.vraag) +
        '</p><p>Antwoord opnieuw op deze mail met bijvoorbeeld <b>verstuur</b> of <b>haal 2 en 5 weg en verstuur</b>.</p>', name: 'Buitenhuis app' });
      continue;
    }
    var weg = uit.weg, wegNamen = [];
    var sh = aanmaningBlad_(), data = sh.getDataRange().getValues(), nu = aanmaningNu_().tijd;
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]) !== s.week || String(data[r][10]) !== 'op lijst') continue;
      var st = weg.indexOf(Number(data[r][1])) >= 0 ? 'weggehaald door ' + adres : 'goedgekeurd';
      sh.getRange(r + 1, 11, 1, 2).setValues([[st, nu]]);
    }
    klanten.forEach(function (k) { if (weg.indexOf(k.nr) >= 0) wegNamen.push(k.nr + '. ' + k.klant); });
    var blijft = klanten.filter(function (k) { return weg.indexOf(k.nr) < 0; });
    s.status = blijft.length ? 'goedgekeurd' : 'klaar'; s.goedDoor = adres; s.goedTijd = nu;
    aanmaningZetStand_(s);
    m.reply('', { htmlBody: (aanmaningEcht_() ? '' : '<p style="color:#b00"><b>PROEF:</b> er gaat niets echt naar klanten.</p>') +
      '<p>Duidelijk. ' + (blijft.length ? 'Deze ' + blijft.length + ' klanten krijgen hem binnen een paar minuten via Bouwmakers:' : 'Alles is weggehaald, er gaat niets weg.') + '</p>' +
      (blijft.length ? '<ul>' + blijft.map(function (k) { return '<li>' + k.nr + '. ' + aanmaningEsc_(k.klant) + '</li>'; }).join('') + '</ul>' : '') +
      (wegNamen.length ? '<p>Weggehaald: ' + aanmaningEsc_(wegNamen.join(', ')) + '</p>' : '') +
      '<p>Je krijgt nog een mail als het klaar is.</p>', name: 'Buitenhuis app' });
    return;
  }
}

/* Leest "verstuur" / "haal 2, 5 en Jansen weg en verstuur". Geeft {ok:true, weg:[nrs]} of {ok:false, vraag}. */
function aanmaningLeesTekst_(tekst, klanten) {
  var regels = String(tekst || '').replace(/\r/g, '').split('\n');
  var eigen = [];
  for (var i = 0; i < regels.length; i++) {
    var l = regels[i].trim();
    if (/^(>|-{2,}|_{4,}|van:|from:|verzonden:|sent:|op .+schreef|on .+wrote|proef:|goedemorgen,)/i.test(l)) break;
    eigen.push(l);
  }
  // Alleen tot en met de laatste regel met "verstuur" (daaronder staat meestal de groet/handtekening).
  var laatste = -1;
  eigen.forEach(function (l, j) { if (/\b(verstuur|versturen)\b/i.test(l)) laatste = j; });
  if (laatste < 0) return { ok: false, vraag: 'Ik zie het woord "verstuur" niet.' };
  var t = ' ' + eigen.slice(0, laatste + 1).join(' \n ').toLowerCase() + ' ';
  if (/\b(niet|nog niet|geen)\s+(alles\s+)?verstur|\bniet\s+verstuur|\bstop\b|\bwacht\b/.test(t)) return { ok: false, vraag: 'Je antwoord lijkt te zeggen dat het (nog) niet weg moet.' };
  var heeftWeg = /\b(haal|weg|eruit|behalve|zonder|niet|schrap|verwijder)\b/.test(t);
  var vul = ['verstuur', 'versturen', 'en', 'maar', 'ok', 'oke', 'oké', 'ja', 'graag', 'alles', 'allemaal', 'ze', 'de', 'het', 'die', 'deze', 'dan', 'wel', 'rest',
    'haal', 'weg', 'eruit', 'er', 'uit', 'behalve', 'zonder', 'niet', 'schrap', 'verwijder', 'nummer', 'nummers', 'nr', 'nrs', 'klant', 'klanten', 'aub', 'a.u.b.', 'ajb', 'svp', 'bedankt', 'dank', 'thanks', 'top', 'prima', 'goed', 'eerst', 'even', 'de rest', 'van', 'lijst', 'hoi', 'hallo', 'goedemorgen', 'morgen', 'groet', 'groeten'];
  var stukken = t.replace(/\s+t\/?m\s+/g, '-').split(/[,;\n+&]|\s+en\s+|\s+and\s+/);
  var weg = [], onbekend = [];
  stukken.forEach(function (st) {
    var woorden = st.replace(/[.!?:()"']/g, ' ').split(/\s+/).filter(function (w) { return w && vul.indexOf(w) < 0; });
    if (!woorden.length) return;
    var rest = woorden.join(' ');
    var nummers = rest.match(/\d+\s*-\s*\d+|\d+/g);
    if (nummers && /^[\d\s-]+$/.test(rest)) {
      nummers.forEach(function (x) {
        var d = x.split('-').map(function (y) { return Number(y.trim()); });
        for (var n = d[0]; n <= (d[1] || d[0]); n++) weg.push(n);
      });
      return;
    }
    var zoek = aanmaningNorm_(rest);
    var vind = klanten.filter(function (k) { return aanmaningNorm_(k.klant) === zoek; });
    if (!vind.length) vind = klanten.filter(function (k) { return zoek && aanmaningNorm_(k.klant).indexOf(zoek) >= 0; });
    if (vind.length === 1) weg.push(vind[0].nr);
    else onbekend.push(rest + (vind.length > 1 ? ' (past bij ' + vind.map(function (k) { return k.nr; }).join(', ') + ')' : ''));
  });
  if ((weg.length || onbekend.length) && !heeftWeg) return { ok: false, vraag: 'Ik zie nummers of namen, maar niet of die weg moeten ("haal ... weg").' };
  var nrs = klanten.map(function (k) { return k.nr; });
  var fout = weg.filter(function (n) { return nrs.indexOf(n) < 0; });
  if (fout.length) onbekend = onbekend.concat(fout.map(function (n) { return 'nummer ' + n; }));
  if (onbekend.length) return { ok: false, vraag: 'Deze kon ik niet (eenduidig) vinden in de lijst: ' + onbekend.join(', ') + '. Gebruik liever het nummer uit de lijst.' };
  return { ok: true, weg: weg.filter(function (n, i) { return weg.indexOf(n) === i; }) };
}
function aanmaningNorm_(s) { return String(s || '').toLowerCase().replace(/\b(b\.?v\.?|v\.?o\.?f\.?|de|het|fam\.?|familie|dhr\.?|mevr\.?)\b/g, ' ').replace(/[^a-z0-9à-ÿ]+/g, ' ').trim(); }

/* ---------- bladen ---------- */
function aanmaningBoek_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
function aanmaningBlad_() {
  var b = aanmaningBoek_(), sh = b.getSheetByName(AANM_BLAD);
  if (!sh) { sh = b.insertSheet(AANM_BLAD); sh.appendRow(AANM_KOP); sh.setFrozenRows(1); sh.getRange('A:L').setNumberFormat('@'); }
  return sh;
}
function aanmaningRegels_(week) {
  var data = aanmaningBlad_().getDataRange().getValues(), uit = [];
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) !== week) continue;
    uit.push({ nr: Number(data[r][1]), klant: String(data[r][2]), relatieId: String(data[r][3]), factuurId: String(data[r][4]), factuur: String(data[r][5]),
      bedrag: Number(String(data[r][6]).replace(',', '.')), dagen: Number(data[r][7]), keer: Number(data[r][8]), soort: String(data[r][9]), status: String(data[r][10]) });
  }
  return uit;
}
function aanmaningSchrijfLijst_(week, klanten) {
  var sh = aanmaningBlad_(), nu = aanmaningNu_().tijd, rijen = [];
  klanten.forEach(function (k, i) {
    (k.facturen || []).forEach(function (f) {
      rijen.push([week, String(i + 1), String(k.klant || '').slice(0, 100), String(k.relatieId), String(f.id), String(f.nr), String(Number(f.bedrag || 0).toFixed(2)),
        String(f.dagen), String(f.keer || 0), f.soort === 'aanmaning' ? 'aanmaning' : 'herinnering', 'op lijst', nu]);
    });
  });
  if (rijen.length) sh.getRange(sh.getLastRow() + 1, 1, rijen.length, AANM_KOP.length).setNumberFormat('@').setValues(rijen);
}
function aanmaningZetStatussen_(week, res) {
  var per = {}; res.forEach(function (x) { per[String(x.factuurId)] = String(x.status || '').slice(0, 200); });
  var sh = aanmaningBlad_(), data = sh.getDataRange().getValues(), nu = aanmaningNu_().tijd;
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === week && String(data[r][10]) === 'goedgekeurd') {
      sh.getRange(r + 1, 11, 1, 2).setValues([[per[String(data[r][4])] || 'fout: geen resultaat van iMac', nu]]);
    }
  }
}
function aanmaningZetAlles_(week, van, naar) {
  var sh = aanmaningBlad_(), data = sh.getDataRange().getValues(), nu = aanmaningNu_().tijd;
  for (var r = 1; r < data.length; r++) if (String(data[r][0]) === week && String(data[r][10]) === van) sh.getRange(r + 1, 11, 1, 2).setValues([[naar, nu]]);
}
function aanmaningUitzonderingen_() {
  var b = aanmaningBoek_(), sh = b.getSheetByName(AANM_UITZ_BLAD);
  if (!sh) return [];
  var data = sh.getDataRange().getDisplayValues(), vandaag = aanmaningNu_().datum, uit = [];
  for (var r = 1; r < data.length; r++) {
    var wat = String(data[r][0] || '').trim(), tot = String(data[r][1] || '').trim();
    if (!wat) continue;
    var m = tot.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/); if (m) tot = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    if (tot && /^\d{4}-\d\d-\d\d$/.test(tot) && tot < vandaag) continue; // verlopen
    uit.push(wat);
  }
  return uit;
}

/* ---------- eenmalig ---------- */
function aanmaningInstellen() {
  aanmaningBlad_();
  var b = aanmaningBoek_();
  if (!b.getSheetByName(AANM_UITZ_BLAD)) {
    var u = b.insertSheet(AANM_UITZ_BLAD);
    u.appendRow(['Factuurnummer of klantnaam', 'Niet herinneren tot en met (leeg = nooit)', 'Reden']);
    u.appendRow(['2603002', '20-12-2026', 'Afspraak Nathan 10-12']);
    u.setFrozenRows(1); u.getRange('A:B').setNumberFormat('@');
  }
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'aanmaningKlok') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('aanmaningKlok').timeBased().everyMinutes(10).create();
  GmailApp.getInboxUnreadCount(); // vraagt meteen om Gmail-toestemming
  console.log('Aanmaningen ingesteld. Aan: ' + aanmaningAan_() + ', echt versturen: ' + aanmaningEcht_());
}
/* Handmatig testen in de editor: lijst nu laten maken (iMac pakt het binnen een minuut op). */
function aanmaningNuTesten() { var n = aanmaningNu_(); aanmaningZetStand_({ week: n.week, status: 'vraag', sinds: n.tijd, test: true }); }
