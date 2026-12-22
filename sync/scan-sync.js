/* scan-sync.js – gescande papieren opnames naar Bouwmakers (stap 3 van de scanfunctie).
 *
 * Draait in een INGELOGD Bouwmakers-tabblad (buitenhuis.bouwmakers.nl) in Chrome op de iMac op kantoor.
 * Bouwmakers heeft geen API en zit achter Cloudflare, dus dit kan alleen vanuit dat tabblad.
 *
 *   BuitenhuisScanSync.run({ endpoint, syncSleutel })   -> één keer: alle nieuwe scans verwerken
 *   BuitenhuisScanSync.wacht({ endpoint, syncSleutel }) -> blijft draaien: elke minuut kijken of iemand
 *        in de app op "Nu syncen" drukte; zo ja meteen syncen (scans, en werkbonnen als BuitenhuisSync
 *        ook in dit tabblad geladen is). Stoppen: BuitenhuisScanSync.stop()
 *        Elk uur op werkdagen (07:00-18:00) gaat alles ook vanzelf mee; volledigMinuten: 0 = uit.
 *        Is BuitenhuisSync geladen, dan ook elke 5 minuten de planning (voor de beamer); planningMinuten: 0 = uit.
 *        Is BuitenhuisAanmaningen geladen en aanmaningen: { versturen: false|true } meegegeven, dan elke 2 minuten
 *        de herinneringen/aanmaningen (lijst maken, goedgekeurde versturen; zie aanmaningen-sync.js).
 *
 * Per scan: de pdf bij de werkorder (Bestanden) + een notitie met wat de app las, daarna status
 * 'in Bouwmakers' in de Sheet. Er gaat niets naar klanten; er wordt geen offerte gemaakt.
 * De sync-sleutel komt uit localStorage 'bh_sync' van dit tabblad; nooit tonen of loggen.
 */
(function () {
  'use strict';
  const BM = location.origin;
  let timer = null, bezig = false, opties = null;

  async function server(req) {
    const r = await fetch(opties.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ sync: opties.syncSleutel }, req)) });
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.fout) || 'server gaf geen ok');
    return j;
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getal = (n) => String(n).replace('.', ',');

  async function uploadPdf(scan) {
    const bytes = Uint8Array.from(atob(scan.pdfData), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('files', new File([bytes], scan.pdfNaam || (scan.id + '.pdf'), { type: 'application/pdf' }));
    const velden = { field_code: 'files', parent_field_code: '', grid_type: 'workorders_index', type: 'workorder', id: scan.werkorderId,
      parent_grid_type: '', parent_id: '', send_by_email: '0', json: 'true', is_disabled: 'false' };
    Object.keys(velden).forEach((k) => fd.append(k, velden[k]));
    const r = await fetch(BM + '/grid/upload_document_file', { method: 'POST', body: fd, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    const t = await r.text();
    if (!r.ok || /login|inloggen/i.test(r.url)) throw new Error('pdf uploaden mislukt (' + r.status + ')');
    try { const j = JSON.parse(t); if (j && (j.success === false || j.error)) throw new Error('pdf uploaden: ' + (j.error || j.message || 'fout')); } catch (e) { if (/uploaden/.test(e.message)) throw e; }
  }

  function notitieHtml(scan) {
    const u = scan.uitgelezen || {};
    let h = '<p><b>Papieren opname gescand</b> (' + esc(scan.datum || scan.tijd) + ', ' + scan.paginas + ' pagina' + (scan.paginas === 1 ? '' : "'s") + ', door ' + esc(scan.wie) + ')</p>';
    if (scan.notitie) h += '<p>Notitie: ' + esc(scan.notitie) + '</p>';
    if (u.omschrijving) h += '<p>' + esc(u.omschrijving).replace(/\n/g, '<br>') + '</p>';
    if ((u.materiaal || []).length) h += '<p><b>Materiaal</b><br>' + u.materiaal.map((m) => (m.aantal != null ? getal(m.aantal) + ' ' : '') + esc(m.eenheid ? m.eenheid + ' ' : '') + esc(m.oms)).join('<br>') + '</p>';
    const ur = [u.uren != null ? getal(u.uren) + ' uur' : '', u.personen ? u.personen + ' man' : '', u.km ? getal(u.km) + ' km' : ''].filter(Boolean).join(', ');
    if (ur) h += '<p><b>Tijd</b>: ' + ur + '</p>';
    if ((u.navragen || []).length) h += '<p><b>Navragen</b><br>' + u.navragen.map(esc).join('<br>') + '</p>';
    return h + '<p><i>Uitgelezen door de Buitenhuis-app, nog niet gecontroleerd in een offerte.</i></p>';
  }
  async function notitie(scan) {
    const body = new URLSearchParams({ type: 'work_order', type_id: scan.werkorderId, message_html: notitieHtml(scan), note_type: '1', note_status: '2' });
    const r = await fetch(BM + '/notes/save_note', { method: 'POST', body: body, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!r.ok || /login|inloggen/i.test(r.url)) throw new Error('notitie opslaan mislukt (' + r.status + ')');
  }

  /* ---------- zoeken in Bouwmakers (scans zonder werkorder) ----------
   * Zelfde zoekvraag als de lijsten in Bouwmakers (/grid/search_data), met disable_save_preferences zodat
   * de filters van de gebruiker NIET veranderen. Gebruikt jQuery van de Bouwmakers-pagina.
   */
  async function zoekBM(grid, kol, type, waarde) {
    const f = {}, m = {};
    f[kol] = { operator: 'AND', conditions: [{ type: type, value: waarde }] };
    m[kol] = { filterType: 'text', type: type, filter: waarde };
    const r = await window.jQuery.ajax({ url: BM + '/grid/search_data', type: 'post', dataType: 'json',
      data: { filters_model: m, filters: f, current_page: 1, pager_page_size: 20, grid_type: grid, use_grid: true, disable_save_preferences: 1 } });
    return (r && r.rows) || [];
  }
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  async function zoekWerkorder(nr) {
    const d = String(nr || '').replace(/\D/g, '').replace(/^0+/, '');
    if (!d) return null;
    const rijen = await zoekBM('workorders_index', 'document_number', 'contains', d);
    const hit = rijen.filter((r) => String(r.document_number || '').replace(/\D/g, '').replace(/^0+/, '') === d && /^W-/i.test(r.document_number || ''));
    return hit.length === 1 ? hit[0] : null;
  }
  async function zoekRelatie(naam) {
    const n = norm(naam);
    if (n.length < 3) return null;
    const rijen = await zoekBM('relations_index', 'name', 'equals', String(naam).trim());
    const hit = rijen.filter((r) => norm(r.name) === n);
    return hit.length === 1 ? hit[0] : null;
  }
  async function uploadBijRelatie(scan, relId) {
    const bytes = Uint8Array.from(atob(scan.pdfData), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('files', new File([bytes], scan.pdfNaam || (scan.id + '.pdf'), { type: 'application/pdf' }));
    const velden = { field_code: 'files', parent_field_code: '', grid_type: 'relations_index', type: 'relation', id: relId,
      parent_grid_type: '', parent_id: '', send_by_email: '0', json: 'true', is_disabled: 'false' };
    Object.keys(velden).forEach((k) => fd.append(k, velden[k]));
    const r = await fetch(BM + '/grid/upload_document_file', { method: 'POST', body: fd, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!r.ok || /login|inloggen/i.test(r.url)) throw new Error('pdf bij klant uploaden mislukt (' + r.status + ')');
    const body = new URLSearchParams({ type: 'relation', type_id: relId, message_html: notitieHtml(scan), note_type: '1', note_status: '2' });
    const r2 = await fetch(BM + '/notes/save_note', { method: 'POST', body: body, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!r2.ok) throw new Error('notitie bij klant mislukt (' + r2.status + ')');
  }
  async function runZonderWo(verslag) {
    const gehad = [];
    for (let ronde = 0; ronde < 4; ronde++) {
      const { scans } = await server({ actie: 'nieuweScans', zonderWo: true, max: 5, overslaan: gehad });
      if (!scans.length) break;
      for (const s of scans) {
        gehad.push(s.id);
        const u = s.uitgelezen || {}, nr = u.werkorderNr || s.werkorderNr;
        try {
          const wo = await zoekWerkorder(nr);
          if (wo) {
            s.werkorderId = wo.id;
            await uploadPdf(s); await notitie(s);
            await server({ actie: 'scanGemarkeerd', id: s.id, werkorderId: wo.id, werkorder: wo.document_number, status: 'in Bouwmakers', bouwmakers: 'pdf + notitie ' + new Date().toLocaleString('nl-NL') + ' (werkorder zelf gevonden in Bouwmakers)' });
            verslag.verwerkt.push(wo.document_number + ' (gevonden in Bouwmakers)');
            continue;
          }
          const rel = await zoekRelatie(u.klant || s.klant);
          if (rel) {
            await uploadBijRelatie(s, rel.id);
            await server({ actie: 'scanGemarkeerd', id: s.id, bouwmakers: 'bij klant ' + rel.relation_number + ' ' + rel.name + ' (zonder werkorder) ' + new Date().toLocaleString('nl-NL') });
            verslag.verwerkt.push((u.klant || s.klant) + ' (bij klant, zonder werkorder)');
            continue;
          }
          await server({ actie: 'scanGemarkeerd', id: s.id, bouwmakers: 'niet gevonden in Bouwmakers ' + new Date().toLocaleString('nl-NL'), opmerking: 'Geen werkorder of eenduidige klant in Bouwmakers gevonden; W-nummer invullen in de app' });
          verslag.fouten.push((nr || u.klant || s.id) + ': niet gevonden in Bouwmakers');
        } catch (e) {
          verslag.fouten.push((nr || s.id) + ': ' + e.message);
        }
      }
    }
  }

  async function run(o) {
    if (o) opties = o;
    if (!opties || !opties.endpoint || !opties.syncSleutel) throw new Error('endpoint en syncSleutel nodig');
    const verslag = { verwerkt: [], fouten: [] };
    const { scans } = await server({ actie: 'nieuweScans', max: 5 });
    for (const s of scans) {
      try {
        await uploadPdf(s);
        await notitie(s);
        await server({ actie: 'scanGemarkeerd', id: s.id, status: 'in Bouwmakers', bouwmakers: 'pdf + notitie ' + new Date().toLocaleString('nl-NL') });
        verslag.verwerkt.push(s.werkorderNr + ' ' + s.klant);
      } catch (e) {
        verslag.fouten.push(s.werkorderNr + ': ' + e.message);
        try { await server({ actie: 'scanGemarkeerd', id: s.id, opmerking: 'Sync fout: ' + e.message }); } catch (e2) { /* niets */ }
      }
    }
    if (scans.length === 5) { const meer = await run(); verslag.verwerkt.push(...meer.verwerkt); verslag.fouten.push(...meer.fouten); return verslag; }
    if (opties.zonderWo !== false) { try { await runZonderWo(verslag); } catch (e) { verslag.fouten.push('zonder werkorder: ' + e.message); } }
    return verslag;
  }

  async function tik() {
    if (bezig) return;
    bezig = true;
    try {
      // Uitgelogd bij Bouwmakers? Dan niet bij de server melden: de app ziet de iMac dan als "doet niets"
      // en de vraag blijft staan tot er weer iemand ingelogd is.
      const bm = await fetch('/workorders/index', { credentials: 'include' });
      if (/\/login/.test(bm.url) || !bm.ok) { console.warn('[scan-sync] Bouwmakers uitgelogd, wacht'); return; }
      // Planning voor de beamer: elke paar minuten (werkdagen 06:30-18:00) kijken of Bouwmakers iets veranderde.
      await planningCheck();
      // Herinneringen/aanmaningen (aanmaningen-sync.js): elke 2 minuten op werkdagen 07:00-18:00.
      await aanmaningCheck();
      const v = await server({ actie: 'syncVraag' });
      const vanzelf = !v.nu && volledigAanDeBeurt();
      if (v.nu || vanzelf) {
        volledigLaatst = Date.now();
        console.log(vanzelf ? '[scan-sync] Uurlijkse sync' : '[scan-sync] Nu syncen gevraagd door ' + v.door);
        if (window.BuitenhuisSync && opties.werkbonnen) {
          try { await window.BuitenhuisSync.run(Object.assign({ endpoint: opties.endpoint, syncSleutel: opties.syncSleutel }, opties.werkbonnen)); } catch (e) { console.warn('[scan-sync] werkbonnen: ' + e.message); }
        }
        console.log('[scan-sync]', JSON.stringify(await run()));
      }
    } catch (e) { console.warn('[scan-sync] ' + e.message); }
    finally { bezig = false; }
  }
  // Volledige sync (scans, werkbonnen, boekingen, uren, verlof) zonder dat iemand op de knop drukt.
  let volledigLaatst = 0;
  function volledigAanDeBeurt() {
    const min = opties.volledigMinuten == null ? 60 : opties.volledigMinuten;
    if (!min) return false;
    const d = new Date(), t = d.getHours() * 60 + d.getMinutes();
    if (d.getDay() === 0 || d.getDay() === 6 || t < 420 || t > 1080) return false;
    return Date.now() - volledigLaatst >= min * 60000 - 5000;
  }
  let planningLaatst = 0;
  async function planningCheck() {
    const min = opties.planningMinuten == null ? 5 : opties.planningMinuten;
    if (!min || !window.BuitenhuisSync || !window.BuitenhuisSync.planningSnel) return;
    const d = new Date(), t = d.getHours() * 60 + d.getMinutes();
    if (d.getDay() === 0 || d.getDay() === 6 || t < 390 || t > 1080) return;
    if (Date.now() - planningLaatst < min * 60000 - 5000) return;
    planningLaatst = Date.now();
    try {
      const r = await window.BuitenhuisSync.planningSnel({ endpoint: opties.endpoint, syncSleutel: opties.syncSleutel });
      if (r.verstuurd) console.log('[scan-sync] planning bijgewerkt (' + r.regels + ' regels)');
    } catch (e) { console.warn('[scan-sync] planning: ' + e.message); }
  }
  let aanmaningLaatst = 0;
  async function aanmaningCheck() {
    if (!opties.aanmaningen || !window.BuitenhuisAanmaningen) return;
    const d = new Date(), t = d.getHours() * 60 + d.getMinutes();
    if (d.getDay() === 0 || d.getDay() === 6 || t < 420 || t > 1080) return;
    if (Date.now() - aanmaningLaatst < 115000) return;
    aanmaningLaatst = Date.now();
    await window.BuitenhuisAanmaningen.tik(Object.assign({ endpoint: opties.endpoint, syncSleutel: opties.syncSleutel }, opties.aanmaningen));
  }
  function wacht(o) {
    o = Object.assign({ endpoint: '', syncSleutel: localStorage.getItem('bh_sync') }, o || {});
    if (!o.endpoint) throw new Error('endpoint ontbreekt');
    opties = o;
    stop();
    timer = setInterval(tik, (o.elkeSeconden || 60) * 1000);
    tik();
    return 'scan-sync wacht op "Nu syncen" (elke ' + (o.elkeSeconden || 60) + ' s)';
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  window.BuitenhuisScanSync = { run, wacht, stop, _notitieHtml: notitieHtml };
})();
