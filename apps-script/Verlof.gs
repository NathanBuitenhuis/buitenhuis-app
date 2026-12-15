/* Verlof.gs – verlof aanvragen in de app (tab Uren) en je eigen verlofsaldo zien.
 *   - Monteur vraagt verlof aan (van/tot, hele dagen of uren, soort). Komt op tabblad "Verlofaanvragen".
 *   - Controleurs (urencontrole, controle.html) keuren goed of af. Kantoor zet goedgekeurd verlof
 *     daarna zelf in de Bouwmakers-planning; via de sync komt het in tabblad Verlof.
 *   - Saldo "nog over" voor één persoon, met DEZELFDE regels als kaartVan() in controle.js
 *     (verlofkaart van de urencontrole). Pas je de regels daar aan, doe het hier ook.
 *     Extra: goedgekeurde aanvragen in de toekomst tellen als gepland, zolang er in de planning
 *     (tabblad Verlof) voor die persoon in die periode nog niets staat.
 *
 * Gebruikt (alleen lezend) hulpfuncties uit Controle.gs (CT, controleLees_, controleContractLees_,
 * controleBoekingen_, controleWie_, controleMag_, controleVeilig_), Beheer.gs en Uren.gs.
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Verlof" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req):
 *      als EERSTE regel:
 *        var vc = verlofControleActie_(req); if (vc) return vc;
 *      en direct onder de regel van urenActie_:
 *        var va = verlofActie_(req, wie); if (va) return va;
 * 3. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie.
 */

var VERLOF_AANVRAAG = { naam: 'Verlofaanvragen', kop: ['ID', 'Tijd', 'Medewerker', 'Van', 'Tot', 'Uren', 'Soort', 'Opmerking', 'Status', 'Door', 'Besloten', 'Reden'] };
var VERLOF_SOORTEN = ['Vakantie', 'Vrije dag', 'Dokter / tandarts', 'Bijzonder verlof', 'Ouderschapsverlof', 'Zwangerschapsverlof'];
// Eigen regeling: telt als afwezig, maar gaat niet van het gewone verlofsaldo af (zelfde als EIGEN in controle.js).
var VERLOF_EIGEN = /ouderschap|zwanger|bevalling/i;
// Zelfde woorden als AFWEZIG/TELT in controle.js (ziek telt niet mee voor het saldo).
var VERLOF_TELT = /vakantie|verlof|vrij|ziek|adv|atv|feestdag|snipper|dokter|tandarts|bijzonder|zorg/i;

/* ---------- app (monteur) ---------- */
function verlofActie_(req, wie) {
  if (!req || ['verlof', 'verlofAanvraag', 'verlofIntrekken', 'ziekMelden', 'beterMelden'].indexOf(req.actie) < 0) return null;
  if (wie && typeof wie === 'object') wie = wie.naam || wie.name || '';
  wie = String(wie || '');
  if (!wie) return { ok: false, fout: 'Log opnieuw in.', opnieuw: true };
  try {
    var melding = '';
    if (req.actie !== 'verlof') {
      var lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        var r = req.actie === 'verlofAanvraag' ? verlofNieuw_(req.aanvraag || {}, wie)
          : req.actie === 'ziekMelden' ? verlofZiek_(req, wie)
            : req.actie === 'beterMelden' ? verlofBeter_(wie)
              : verlofIntrek_(String(req.id || ''), wie);
        if (r.fout) return { ok: false, fout: r.fout };
        melding = r.melding;
      } finally { lock.releaseLock(); }
    }
    var o = verlofOverzicht_(wie);
    o.melding = melding;
    return o;
  } catch (e) {
    console.error('Verlof fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Verlof lukte niet: ' + (e && e.message || e) };
  }
}

function verlofOverzicht_(wie) {
  var vandaag = urenVandaag_(), jaar = Number(vandaag.slice(0, 4));
  var aanvragen = verlofAanvragen_().filter(function (a) { return verlofVoornaam_(a.wie) === verlofVoornaam_(wie); });
  var s = verlofSaldo_(wie, jaar, vandaag, aanvragen);
  aanvragen.sort(function (a, b) { return a.van < b.van ? 1 : -1; });
  var ziek = aanvragen.filter(function (a) { return a.status === 'ziek'; })[0] || null;
  return { ok: true, vandaag: vandaag, saldo: s, aanvragen: aanvragen.slice(0, 30), soorten: VERLOF_SOORTEN, urenPerDag: verlofUrenPerDag_(wie), ziek: ziek };
}

function verlofNieuw_(x, wie) {
  var van = String(x.van || ''), tot = String(x.tot || x.van || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(van) || !/^\d{4}-\d{2}-\d{2}$/.test(tot)) return { fout: 'Kies de dag(en).' };
  if (tot < van) return { fout: 'De laatste dag moet na de eerste dag liggen.' };
  if (van < urenPlusDagen_(urenVandaag_(), -30)) return { fout: 'Zo ver terug kan niet. Vraag het aan kantoor.' };
  if (tot > urenPlusDagen_(van, 62)) return { fout: 'Langer dan twee maanden in één keer kan niet. Vraag het aan kantoor.' };
  var soort = VERLOF_SOORTEN.indexOf(String(x.soort)) >= 0 ? String(x.soort) : 'Vakantie';
  var uren;
  if (x.heleDag !== false) {
    uren = verlofWerkdagen_(van, tot) * verlofUrenPerDag_(wie);
    if (!(uren > 0)) return { fout: 'In deze periode zitten geen werkdagen.' };
  } else {
    uren = Math.round((Number(x.uren) || 0) * 4) / 4;
    if (!(uren > 0) || uren > 12) return { fout: 'Vul het aantal uren in (hoogstens 12).' };
    if (tot !== van) return { fout: 'Losse uren kan alleen op één dag.' };
  }
  var id = /^VA-[a-z0-9]{6,20}$/.test(String(x.id || '')) ? String(x.id) : 'VA-' + Date.now().toString(36);
  if (verlofAanvragen_().some(function (a) { return a.id === id; })) return { melding: 'Aanvraag is al binnen' }; // dubbel verstuurd
  var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var rij = [id, nu, controleVeilig_(wie), van, tot, String(uren), soort, controleVeilig_(String(x.opm || '').slice(0, 200)), 'aangevraagd', '', '', ''];
  var sh = controleTab_(VERLOF_AANVRAAG), rng = sh.getRange(sh.getLastRow() + 1, 1, 1, rij.length);
  rng.setNumberFormat('@'); rng.setValues([rij]);
  return { melding: 'Verlof aangevraagd (' + String(uren).replace('.', ',') + ' uur). Kantoor keurt het goed.' };
}

function verlofIntrek_(id, wie) {
  var g = verlofRij_(id);
  if (!g || verlofVoornaam_(g.a.wie) !== verlofVoornaam_(wie)) return { fout: 'Aanvraag niet gevonden.' };
  if (g.a.status !== 'aangevraagd') return { fout: 'Deze aanvraag is al ' + g.a.status + '. Vraag kantoor om het te veranderen.' };
  verlofZet_(g.rij, 'ingetrokken', wie, '');
  return { melding: 'Aanvraag ingetrokken' };
}

/* ---------- ziekmelden ----------
 * Monteur tikt "Ik ben ziek": regel in tabblad Verlofaanvragen (Soort Ziek, Status ziek) en een mail naar kantoor
 * (scripteigenschap MELDING_EMAIL, als die er is). Telt niet mee voor het verlofsaldo.
 * "Ik ben weer beter": Tot = gisteren (of vandaag als hij dezelfde dag beter is), Status beter. */
function verlofZiek_(req, wie) {
  var open = verlofAanvragen_().filter(function (a) { return a.status === 'ziek' && verlofVoornaam_(a.wie) === verlofVoornaam_(wie); })[0];
  if (open) return { melding: 'Je staat al ziek gemeld sinds ' + open.van };
  var id = /^ZK-[a-z0-9]{6,20}$/.test(String(req.id || '')) ? String(req.id) : 'ZK-' + Date.now().toString(36);
  if (verlofAanvragen_().some(function (a) { return a.id === id; })) return { melding: 'Ziekmelding is al binnen' };
  var vandaag = urenVandaag_(), nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var opm = String(req.opm || '').slice(0, 200);
  var rij = [id, nu, controleVeilig_(wie), vandaag, '', '0', 'Ziek', controleVeilig_(opm), 'ziek', '', '', ''];
  var sh = controleTab_(VERLOF_AANVRAAG), rng = sh.getRange(sh.getLastRow() + 1, 1, 1, rij.length);
  rng.setNumberFormat('@'); rng.setValues([rij]);
  verlofMailKantoor_('Ziekmelding: ' + wie, wie + ' heeft zich ziek gemeld in de app (' + nu + ').' + (opm ? '\nOpmerking: ' + opm : '') +
    '\n\nZie de urencontrole (Verlof) en zet het in de Bouwmakers-planning.');
  return { melding: 'Ziekmelding is naar kantoor gestuurd. Beterschap!' };
}
function verlofBeter_(wie) {
  var open = verlofAanvragen_().filter(function (a) { return a.status === 'ziek' && verlofVoornaam_(a.wie) === verlofVoornaam_(wie); })[0];
  if (!open) return { melding: 'Je stond niet ziek gemeld' };
  var g = verlofRij_(open.id), vandaag = urenVandaag_();
  var tot = open.van < vandaag ? urenPlusDagen_(vandaag, -1) : vandaag;
  var sh = controleTab_(VERLOF_AANVRAAG);
  sh.getRange(g.rij, 5).setNumberFormat('@').setValue(tot);
  sh.getRange(g.rij, 9).setNumberFormat('@').setValue('beter');
  verlofMailKantoor_('Weer beter: ' + wie, wie + ' heeft zich beter gemeld in de app. Ziek van ' + open.van + ' t/m ' + tot + '.');
  return { melding: 'Fijn dat je weer beter bent. Kantoor weet het.' };
}
// Kantoor zet een ziekmelding erin (na een telefoontje). Telt als ziek, niet van het verlof af.
// Geeft een foutmelding terug, of niets als het goed ging.
function verlofKantoorZiek_(req, door) {
  var wie = String(req.wie || '').trim(), van = String(req.van || '');
  if (!wie) return 'Kies een collega.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(van)) return 'Kies de eerste ziektedag.';
  var open = verlofAanvragen_().filter(function (a) { return a.status === 'ziek' && verlofVoornaam_(a.wie) === verlofVoornaam_(wie); })[0];
  if (open) return wie + ' staat al ziek gemeld sinds ' + open.van + '.';
  var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var rij = ['ZK-' + Date.now().toString(36), nu, controleVeilig_(wie), van, '', '0', 'Ziek', controleVeilig_(String(req.opm || '').slice(0, 200)), 'ziek', controleVeilig_(door), nu, 'Gebeld naar kantoor'];
  var sh = controleTab_(VERLOF_AANVRAAG), rng = sh.getRange(sh.getLastRow() + 1, 1, 1, rij.length);
  rng.setNumberFormat('@'); rng.setValues([rij]);
  return '';
}
// Beter melden: "weer aan het werk op" -> laatste ziektedag is de dag ervoor (minstens de eerste ziektedag).
function verlofKantoorBeter_(req, door) {
  var g = verlofRij_(String(req.id || ''));
  if (!g || g.a.status !== 'ziek') return 'Ziekmelding niet gevonden.';
  var a = verlofAanvragen_().filter(function (x) { return x.id === g.a.id; })[0];
  var weer = String(req.weer || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weer)) return 'Kies de dag dat de collega weer werkt.';
  var tot = urenPlusDagen_(weer, -1);
  if (tot < a.van) tot = a.van;
  var sh = controleTab_(VERLOF_AANVRAAG);
  sh.getRange(g.rij, 5).setNumberFormat('@').setValue(tot);
  sh.getRange(g.rij, 9).setNumberFormat('@').setValue('beter');
  if (!a.door) sh.getRange(g.rij, 10, 1, 2).setNumberFormat('@').setValues([[controleVeilig_(door), Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm')]]);
  return '';
}
function verlofMailKantoor_(onderwerp, tekst) {
  var aan = PropertiesService.getScriptProperties().getProperty('MELDING_EMAIL');
  if (!aan) return;
  try { MailApp.sendEmail(aan, onderwerp, tekst); } catch (e) { console.error('Mail ziekmelding lukte niet: ' + e); }
}

/* ---------- urencontrole (controleurs) ---------- */
function verlofControleActie_(req) {
  if (!req || ['verlofControleLijst', 'verlofControleBesluit', 'verlofControleZiek', 'verlofControleBeter', 'verlofControleZiekWeg'].indexOf(req.actie) < 0) return null;
  var wie = controleWie_(req.controleSleutel);
  if (!wie) return { ok: false, controleOpnieuw: true, fout: 'Log opnieuw in.' };
  // Afdelingshoofd: alleen ziek/beter melden (en "gezien") voor de eigen afdeling; verlofaanvragen zijn voor kantoor.
  var afd = typeof controleAfdelingVan_ === 'function' ? controleAfdelingVan_(wie) : '';
  if (afd) {
    var magNaam = function (n) { return controleInAfdeling_(n, afd, wie); };
    if (req.actie === 'verlofControleZiek' && !magNaam(req.wie)) return { ok: false, fout: 'Je kunt alleen collega\'s van je eigen afdeling ziek melden.' };
    if (req.actie === 'verlofControleBeter' || req.actie === 'verlofControleBesluit' || req.actie === 'verlofControleZiekWeg') {
      var gg = verlofRij_(String(req.id || ''));
      if (!gg || !magNaam(gg.a.wie) || ['ziek', 'beter'].indexOf(gg.a.status) < 0) return { ok: false, fout: 'Dit kan alleen kantoor (Nathan, Erik-Jan, Marie-Claire).' };
      if (req.actie === 'verlofControleBesluit' && req.besluit !== 'gezien') return { ok: false, fout: 'Dit kan alleen kantoor (Nathan, Erik-Jan, Marie-Claire).' };
    }
  }
  try {
    if (req.actie === 'verlofControleZiekWeg') { // per ongeluk ziek gemeld: terugdraaien (zacht, status ingetrokken)
      var lw = LockService.getScriptLock();
      lw.waitLock(20000);
      try {
        var gw = verlofRij_(String(req.id || ''));
        if (!gw || gw.a.status !== 'ziek') return { ok: false, fout: 'Ziekmelding niet gevonden.' };
        verlofZet_(gw.rij, 'ingetrokken', wie, 'Teruggedraaid in de urencontrole');
      } finally { lw.releaseLock(); }
    }
    if (req.actie === 'verlofControleZiek' || req.actie === 'verlofControleBeter') {
      var lk = LockService.getScriptLock();
      lk.waitLock(20000);
      try {
        var z = req.actie === 'verlofControleZiek' ? verlofKantoorZiek_(req, wie) : verlofKantoorBeter_(req, wie);
        if (z) return { ok: false, fout: z };
      } finally { lk.releaseLock(); }
    }
    if (req.actie === 'verlofControleBesluit') {
      var besluit = String(req.besluit || '');
      if (['goedgekeurd', 'afgewezen', 'gezien'].indexOf(besluit) < 0) return { ok: false, fout: 'Kies goedkeuren of afwijzen.' };
      var lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        var g = verlofRij_(String(req.id || ''));
        if (!g) return { ok: false, fout: 'Aanvraag niet gevonden.' };
        if (g.a.status === 'ingetrokken') return { ok: false, fout: 'Deze aanvraag is ingetrokken.' };
        if (besluit === 'gezien') { // ziekmelding: alleen noteren wie het gezien heeft, status blijft
          controleTab_(VERLOF_AANVRAAG).getRange(g.rij, 10, 1, 2).setNumberFormat('@').setValues([[controleVeilig_(wie), Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm')]]);
        } else verlofZet_(g.rij, besluit, wie, String(req.reden || '').slice(0, 200));
      } finally { lock.releaseLock(); }
    }
    var alle = verlofAanvragenMetPlanning_();
    if (afd) alle = alle.filter(function (x) { return (x.status === 'ziek' || x.status === 'beter') && magNaam(x.wie); });
    return { ok: true, aanvragen: alle, afdeling: afd };
  } catch (e) {
    console.error('Verlof-controle fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Fout op de server: ' + (e && e.message || e) };
  }
}

// Alle aanvragen (open eerst), met of ze al in de planning staan. Ook gebruikt door controleVerlofAlles_ (Controle.gs).
function verlofAanvragenMetPlanning_() {
  var lijst = verlofAanvragen_();
  var planning = controleLees_(CT.verlof);
  lijst.forEach(function (a) { a.inPlanning = verlofInPlanning_(a, planning); });
  lijst.sort(function (a, b) { return (a.status === 'aangevraagd' ? 0 : 1) - (b.status === 'aangevraagd' ? 0 : 1) || (a.tijd < b.tijd ? 1 : -1); });
  return lijst.slice(0, 300);
}

/* ---------- saldo (zelfde regels als kaartVan in controle.js) ---------- */
function verlofSaldo_(wie, jaar, vandaag, aanvragen) {
  var sl = verlofVoornaam_(wie);
  var contract = controleContractLees_();
  var c = contract.filter(function (x) { return verlofVoornaam_(x.wie) === sl; })[0] || null;
  var kj = (contract.filter(function (x) { return x.jaar; })[0] || {}).jaar || 0;
  var boekingen = controleBoekingen_().filter(function (b) { return verlofVoornaam_(b.wie) === sl; });
  var mw = verlofMedewerkerIds_(), mijnBm = '';
  Object.keys(mw).forEach(function (id) { if (mw[id] === sl) mijnBm = id; });
  var planning = controleLees_(CT.verlof);
  var rechtVast = controleLees_(CT.recht);

  function kaart(j) {
    if (!kj && j < jaar) return null;
    if (j <= kj) {
      if (!c) return null;
      var opg = 0;
      Object.keys(c.maand || {}).forEach(function (k) { opg += Number(c.maand[k]) || 0; });
      var p = { jaar: j, vorig: c.vorig || 0, recht: (c.recht || 0) - (c.vorig || 0), opgenomen: opg, gepland: c.vakanties || 0, over: (c.recht || 0) - opg - (c.vakanties || 0) };
      boekingen.forEach(function (b) { if (String(b.datum).slice(0, 4) === String(j)) { p.opgenomen += b.uren; p.over -= b.uren; } });
      return p;
    }
    var vorige = kj || j >= jaar ? kaart(j - 1) : null; // zonder ingelezen kaart niet eindeloos terug rekenen
    var vast = rechtVast.filter(function (r) { return Number(r.Jaar) === j && verlofVoornaam_(r.Medewerker) === sl; })[0];
    var q = { jaar: j, vorig: vorige ? vorige.over : 0, recht: vast ? Number(String(vast.Recht).replace(',', '.')) || 0 : verlofBerekendRecht_(c), opgenomen: 0, gepland: 0 };
    planning.forEach(function (v) {
      if (String(v.Datum).slice(0, 4) !== String(j) || !VERLOF_TELT.test(v.Soort) || /eventueel|ziek/i.test(v.Soort) || VERLOF_EIGEN.test(v.Soort)) return;
      var mwId = String(v['Medewerker ID'] || '');
      var van = mwId && mw[mwId] ? mw[mwId] : verlofVoornaam_(v.Medewerker);
      if (van !== sl) return;
      var u = verlofPlanUren_(v.Start, v.Eind);
      if (String(v.Datum) > vandaag) q.gepland += u; else q.opgenomen += u;
    });
    boekingen.forEach(function (b) {
      if (String(b.datum).slice(0, 4) !== String(j)) return;
      if (b.datum > vandaag) q.gepland += b.uren; else q.opgenomen += b.uren;
    });
    q.over = q.vorig + q.recht - q.opgenomen - q.gepland;
    return q;
  }

  var s = kaart(jaar) || { jaar: jaar, vorig: 0, recht: 0, opgenomen: 0, gepland: 0, over: 0, onbekend: true };
  // Goedgekeurd maar nog niet in de planning: telt als gepland.
  s.goedgekeurdNogNietInPlanning = 0; s.aangevraagd = 0;
  (aanvragen || []).forEach(function (a) {
    if (a.van.slice(0, 4) !== String(jaar) || VERLOF_EIGEN.test(a.soort)) return;
    if (a.status === 'goedgekeurd' && a.tot >= vandaag && !verlofInPlanning_(a, planning)) s.goedgekeurdNogNietInPlanning += a.uren;
    if (a.status === 'aangevraagd') s.aangevraagd += a.uren;
  });
  s.gepland += s.goedgekeurdNogNietInPlanning;
  s.over -= s.goedgekeurdNogNietInPlanning;
  ['vorig', 'recht', 'opgenomen', 'gepland', 'over', 'aangevraagd'].forEach(function (k) { s[k] = Math.round(s[k] * 100) / 100; });
  s.onbekend = !c;
  return s;
}
function verlofBerekendRecht_(c) { // zelfde als berekendRecht() in controle.js
  if (!c || !c.week) return 0;
  var basis = c.week === 40 ? 38 : c.week;
  return 5 * basis + (c.week === 40 ? 104 : 0) + (Number(c.ouderdom) || 0);
}
function verlofPlanUren_(start, eind) { // zelfde als verlofUren() in controle.js
  var m = function (t) { var x = String(t || '').match(/(\d{1,2}):(\d{2})/); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  var a = m(start), b = m(eind);
  if (a == null || b == null || b <= a) return 8;
  var d = b - a; if (d >= 360) d -= 60;
  return Math.round(d / 15) / 4;
}
function verlofInPlanning_(a, planning) {
  var sl = verlofVoornaam_(a.wie), mw = verlofMedewerkerIds_();
  return planning.some(function (v) {
    var d = String(v.Datum);
    if (d < a.van || d > (a.tot || a.van) || !VERLOF_TELT.test(v.Soort)) return false;
    var mwId = String(v['Medewerker ID'] || '');
    return (mwId && mw[mwId] ? mw[mwId] : verlofVoornaam_(v.Medewerker)) === sl;
  });
}

/* ---------- hulp ---------- */
function verlofVoornaam_(s) {
  return String(s || '').trim().split(/\s+/)[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
}
var verlofMwCache_ = null;
function verlofMedewerkerIds_() { // Bouwmakers ID -> voornaam
  if (verlofMwCache_) return verlofMwCache_;
  var t = beheerTabel_(beheerMwBlad_()), ni = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM), ii = beheerKolom_(t.kop, ['bouwmakers id']), uit = {};
  if (ni >= 0 && ii >= 0) t.rijen.forEach(function (r) { if (String(r[ii]).trim()) uit[String(r[ii]).trim()] = verlofVoornaam_(r[ni]); });
  verlofMwCache_ = uit;
  return uit;
}
function verlofUrenPerDag_(wie) {
  var sl = verlofVoornaam_(wie);
  var c = controleContractLees_().filter(function (x) { return verlofVoornaam_(x.wie) === sl; })[0];
  return c && c.week ? Math.round(c.week / 5 * 4) / 4 : 8;
}
function verlofWerkdagen_(van, tot) {
  var n = 0;
  for (var d = van; d <= tot; d = urenPlusDagen_(d, 1)) {
    var x = new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)), 12).getDay();
    if (x !== 0 && x !== 6) n++;
  }
  return n;
}
function verlofAanvragen_() {
  return controleLees_(VERLOF_AANVRAAG).filter(function (r) { return r.ID; }).map(function (r) {
    return { id: String(r.ID), tijd: String(r.Tijd), wie: String(r.Medewerker), van: String(r.Van), tot: String(r.Tot), uren: Number(String(r.Uren).replace(',', '.')) || 0,
      soort: String(r.Soort), opm: String(r.Opmerking), status: String(r.Status), door: String(r.Door), besloten: String(r.Besloten), reden: String(r.Reden) };
  });
}
function verlofRij_(id) {
  if (!id) return null;
  var sh = controleTab_(VERLOF_AANVRAAG), n = sh.getLastRow();
  if (n < 2) return null;
  var w = sh.getRange(2, 1, n - 1, VERLOF_AANVRAAG.kop.length).getDisplayValues();
  for (var i = 0; i < w.length; i++) {
    if (w[i][0] === id) return { rij: i + 2, a: { id: w[i][0], wie: w[i][2], status: w[i][8] } };
  }
  return null;
}
function verlofZet_(rij, status, door, reden) {
  var nu = Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm');
  var rng = controleTab_(VERLOF_AANVRAAG).getRange(rij, 9, 1, 4);
  rng.setNumberFormat('@');
  rng.setValues([[status, controleVeilig_(door), nu, controleVeilig_(reden)]]);
}

/* Proef vanuit de editor: saldo van de eerste medewerker, zonder iets op te slaan. */
function testVerlof() {
  var t = beheerTabel_(beheerMwBlad_()), ni = beheerKolom_(t.kop, BEHEER_NAAM_KOLOM);
  t.rijen.slice(0, 4).forEach(function (r) { console.log(r[ni] + ': ' + JSON.stringify(verlofOverzicht_(String(r[ni])).saldo)); });
}
