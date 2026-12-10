/* Spraak.gs – spraak uitschrijven met AI (OpenAI).
 *
 * Zet dit als NIEUW bestand "Spraak" naast Code.gs in het Apps Script-project.
 *
 * Sleutel: Projectinstellingen (tandwiel) > Scripteigenschappen > eigenschap toevoegen
 *   OPENAI_API_KEY = jouw sleutel   (nooit in de app of in GitHub zetten)
 *   OPENAI_SPRAAK_MODEL = gpt-transcribe   (optioneel, dit is de standaard)
 *
 * In Code.gs, op de plek waar de andere acties staan (bij 'netjes'), NA de controle
 * van de inlogsleutel, deze twee regels toevoegen (gebruik dezelfde manier van
 * antwoorden als de andere acties):
 *   if (req.actie === 'spraakAan')   return <antwoord>(spraakAan_());
 *   if (req.actie === 'transcribeer') return <antwoord>(spraakNaarTekst_(req));
 * Daarna: Implementeren > Implementaties beheren > nieuwe versie (zelfde /exec-URL).
 */

// Vakwoorden helpen de AI om ze goed te schrijven.
var SPRAAK_PROMPT = 'Werkbon van een installateur (cv, loodgieter, elektra) in Nederland. ' +
  'Vakwoorden: cv-ketel, combiketel, Remeha, Intergas, Nefit, Vaillant, Atag, Bosch, Itho, ' +
  'expansievat, overstortventiel, vulkraan, thermostaatkraan, radiatorkraan, ontluchten, bijvullen, ' +
  'knelkoppeling, knelfitting, koperbuis, pers-fitting, Viega, Geberit, sifon, inlaatcombinatie, ' +
  'boiler, warmtepomp, rookgasafvoer, CO-melder, gasdichtheid, aardlekschakelaar, groepenkast, ' +
  '15 millimeter, 22 millimeter, half duims, driekwart duims.';

function spraakSleutel_() {
  return PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY') || '';
}

function spraakAan_() {
  return { ok: true, aan: !!spraakSleutel_() };
}

function spraakNaarTekst_(req) {
  var sleutel = spraakSleutel_();
  if (!sleutel) return { ok: false, fout: 'Geen AI-sleutel ingesteld' };
  if (!req.audio) return { ok: false, fout: 'Geen geluid ontvangen' };
  var mime = String(req.mime || 'audio/webm').split(';')[0];
  var ext = { 'audio/webm': 'webm', 'audio/mp4': 'mp4', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }[mime] || 'webm';
  var blob = Utilities.newBlob(Utilities.base64Decode(req.audio), mime, 'spraak.' + ext);
  if (blob.getBytes().length > 24 * 1024 * 1024) return { ok: false, fout: 'Opname te lang' };
  var model = PropertiesService.getScriptProperties().getProperty('OPENAI_SPRAAK_MODEL') || 'gpt-transcribe';
  var stuur = function (payload) {
    return UrlFetchApp.fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'post',
      headers: { Authorization: 'Bearer ' + sleutel },
      payload: payload,
      muteHttpExceptions: true
    });
  };
  var res = stuur({ file: blob, model: model, language: 'nl', prompt: SPRAAK_PROMPT, response_format: 'json' });
  // Kent het model 'language' of 'prompt' niet? Dan nog een keer zonder.
  if (res.getResponseCode() === 400) res = stuur({ file: blob, model: model });
  var code = res.getResponseCode();
  if (code !== 200) {
    console.error('Spraak fout ' + code + ': ' + res.getContentText().slice(0, 500));
    return { ok: false, fout: code === 401 ? 'AI-sleutel klopt niet' : code === 429 ? 'AI-tegoed op of te druk' : 'AI gaf fout ' + code };
  }
  var tekst = (JSON.parse(res.getContentText()).text || '').trim();
  return { ok: true, tekst: tekst };
}
