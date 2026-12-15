/* Beamer.gs – planning van vandaag op de beamer op kantoor (pagina beamer.html).
 *
 * Alleen lezen. De beamer logt niet in met een pincode maar met een aparte, lange beamer-sleutel
 * (scripteigenschap BEAMER_SLEUTEL). Die sleutel kan alleen de beamer-planning ophalen, verder niets.
 * Nieuwe sleutel = oude werkt meteen niet meer: functie beamerNieuweSleutel() in de editor uitvoeren.
 *
 * De iMac (sync/scan-sync.js) kijkt elke paar minuten of de Bouwmakers-planning veranderd is en
 * stuurt hem dan met de bestaande actie 'planning'. Daarna meldt hij 'beamerGecheckt', zodat de
 * beamer kan laten zien hoe vers de planning is.
 *
 * PLAATSEN (eenmalig):
 * 1. Apps Script > + > Script > naam "Beamer" > deze hele tekst erin plakken.
 * 2. In Code.gs, in function verwerk_(req), als EERSTE regel:
 *      var bm = beamerActie_(req); if (bm) return bm;
 * 3. beamerNieuweSleutel() één keer uitvoeren (zet de sleutel, de link staat in het logboek).
 * 4. Opslaan > Implementeren > Implementaties beheren > potlood > Nieuwe versie (zelfde /exec-URL).
 * Gebruikt planningRijen_ (Beheer.gs), controleLees_/CT (Controle.gs) en uren-hulpjes (Uren.gs).
 */

var BEAMER_PAGINA = 'https://nathanbuitenhuis.github.io/buitenhuis-app/beamer.html';
// Afdelingen waarvan iemand zonder planning als "niet ingepland" op de beamer komt.
var BEAMER_UITVOEREND = ['VT', 'RT', 'IT', 'Werkplaats'];

function beamerActie_(req) {
  if (!req) return null;
  if (req.actie === 'beamerGecheckt' && req.sync) {
    var goed = PropertiesService.getScriptProperties().getProperty('SYNC_SLEUTEL');
    if (!goed || req.sync !== goed) { Utilities.sleep(1000); return { ok: false, fout: 'Geen toegang.' }; }
    PropertiesService.getScriptProperties().setProperty('BEAMER_GECHECKT', new Date().toISOString());
    return { ok: true };
  }
  if (req.actie !== 'beamerPlanning') return null;
  var sleutel = PropertiesService.getScriptProperties().getProperty('BEAMER_SLEUTEL');
  if (!sleutel || !beamerZelfde_(String(req.beamer || ''), sleutel)) {
    Utilities.sleep(1500);
    return { ok: false, fout: 'Beamer-sleutel klopt niet.', sleutelFout: true };
  }
  try { return beamerPlanning_(); } catch (e) {
    console.error('Beamer fout: ' + (e && e.stack || e));
    return { ok: false, fout: 'Planning ophalen lukte niet.' };
  }
}

// Vergelijken zonder vroeg te stoppen (geen hint over hoeveel tekens goed zijn).
function beamerZelfde_(a, b) {
  if (a.length !== b.length) return false;
  var v = 0;
  for (var i = 0; i < a.length; i++) v |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return v === 0;
}

function beamerPlanning_() {
  var vandaag = urenVandaag_();
  // Volgende werkdag (voor het eind van de middag)
  var morgen = urenPlusDagen_(vandaag, 1);
  while ([0, 6].indexOf(new Date(Number(morgen.slice(0, 4)), Number(morgen.slice(5, 7)) - 1, Number(morgen.slice(8, 10)), 12).getDay()) >= 0) morgen = urenPlusDagen_(morgen, 1);
  var dagen = {};
  dagen[vandaag] = true; dagen[morgen] = true;

  var plan = [];
  planningRijen_().forEach(function (o) {
    var d = urenIso_(o.Datum);
    if (!dagen[d]) return;
    plan.push({
      datum: d, start: urenTijd_(o.Start), eind: urenTijd_(o.Eind),
      wie: String(o.Medewerker || '').trim(), mwId: String(o['Medewerker ID'] || ''),
      nr: String(o.Werkorder || ''), klant: String(o.Klant || '').trim(),
      adres: String(o.Adres || '').trim(), oms: String(o.Omschrijving || '').trim().slice(0, 140),
    });
  });

  var teams = [];
  try { teams = controleTeams_(); } catch (e) { /* Controle.gs niet live: dan zonder afdeling */ }

  // Afwezig (verlof/ziek/vrij) – alleen "afwezig", de reden blijft van kantoor
  var afwezig = [];
  try {
    controleLees_(CT.verlof).forEach(function (r) {
      var d = urenIso_(r.Datum);
      if (!dagen[d]) return;
      var titel = String(r.Soort || '');
      if (!/vakantie|vrij|ziek|verlof|adv|atv|feestdag|snipper|cursus|opleiding/i.test(titel)) return;
      afwezig.push({ datum: d, wie: String(r.Medewerker || '').trim(), mwId: String(r['Medewerker ID'] || ''), start: urenTijd_(r.Start), eind: urenTijd_(r.Eind) });
    });
  } catch (e) { /* tabblad Verlof bestaat nog niet */ }

  var p = PropertiesService.getScriptProperties();
  return {
    ok: true, vandaag: vandaag, morgen: morgen,
    nu: Utilities.formatDate(new Date(), urenTz_(), 'yyyy-MM-dd HH:mm'),
    gecheckt: p.getProperty('BEAMER_GECHECKT') || '',
    planning: plan,
    teams: teams.map(function (t) { return { mwId: t.mwId, wie: t.wie, team: t.team }; }),
    uitvoerend: BEAMER_UITVOEREND,
    afwezig: afwezig,
  };
}

/* In de editor uitvoeren: maakt een nieuwe beamer-sleutel. De oude werkt daarna niet meer.
 * De link voor de beamer staat in het logboek (alleen voor wie in de editor kan). */
function beamerNieuweSleutel() {
  var s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('BEAMER_SLEUTEL', s);
  console.log('Beamer-link (eenmalig openen op de beamer-pc): ' + BEAMER_PAGINA + '#k=' + s);
  return 'Nieuwe beamer-sleutel gezet.';
}
