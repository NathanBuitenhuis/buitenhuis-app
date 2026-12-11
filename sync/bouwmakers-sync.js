/*
 * Buitenhuis app – Bouwmakers-sync
 *
 * Draait in een tabblad waarin iemand is ingelogd bij buitenhuis.bouwmakers.nl
 * (Claude doet dit via Chrome, later kan het een bladwijzer-knop "Sync app" worden).
 * Er gaat geen Bouwmakers-wachtwoord naar de app of naar Google.
 *
 * 1. Werkorders (open) en artikelen (wat monteurs gebruiken) -> Google Sheet van de app.
 * 2. Nieuwe boekingen uit de app -> per werkorder één voorraadboeking in Bouwmakers.
 *
 * Draait op de iMac op kantoor (geplande run 10:00/15:00 en via de knop "Nu syncen", zie scan-sync.js).
 * De sync-sleutel komt uit localStorage 'bh_sync' van het Bouwmakers-tabblad; nooit tonen of loggen.
 *
 * Gebruik:  await BuitenhuisSync.run({ endpoint, syncSleutel, boeken: false, werkbonnenTerug: false })
 *   werkbonnenTerug: true = werkbon-PDF, notitie, uren en status 'Uitvoering gereed' in Bouwmakers zetten.
 *   boeken: false = alleen ophalen en laten zien wat er geboekt zou worden (proef).
 *   boeken: true  = echt voorraadboekingen aanmaken in Bouwmakers.
 */
window.BuitenhuisSync = (function () {
  'use strict';
  const OPEN_STATUSSEN = ['8', '9', '1', '7', '2', '3'];

  async function grid(type, maxPaginas) {
    let alles = [];
    for (let p = 1; p <= (maxPaginas || 200); p++) {
      const r = await $.post('/grid/search_data', { grid_type: type, current_page: p, pager_page_size: 500, use_grid: 1, disable_save_preferences: 1, filters_model: '{}' });
      const d = typeof r === 'string' ? JSON.parse(r) : r;
      alles = alles.concat(d.rows || []);
      if (!d.rows || d.rows.length < 500 || p >= d.pages) break;
    }
    return alles;
  }

  async function naarApp(cfg, body) {
    const res = await fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ sync: cfg.syncSleutel }, body)) });
    const j = await res.json();
    if (!j.ok) throw new Error('App: ' + j.fout);
    return j;
  }

  async function werkorders() {
    const [wos, rel] = await Promise.all([grid('workorders_index'), grid('relations_index')]);
    const naam = {}, mail = {};
    rel.forEach((r) => { naam[r.id] = r.name || r.company_name || r.title || ''; mail[r.id] = String(r.email || r.invoice_email || '').split(/[;,\s]+/)[0]; });
    // Klantenlijst (naam, e-mail, telefoon, adres) voor het invullen van formulieren in de app.
    werkorders.klanten = rel.filter((r) => (r.name || r.company_name) && String(r.relation_type) !== '2').map((r) => ({
      id: r.id, naam: String(r.name || r.company_name || '').trim(), email: String(r.email || r.invoice_email || '').split(/[;,\s]+/)[0],
      tel: r.mobile_phone || r.telephone || '', adres: r.street || r.address || '',
      postcode: r.zip_code || r.zipcode || '', plaats: r.city || '',
    }));
    werkorders.relaties = rel;
    return wos.filter((w) => OPEN_STATUSSEN.indexOf(String(w.status)) >= 0).map((w) => ({
      id: w.id, nr: w.document_number, titel: (w.description || w.title || '').slice(0, 120), klant: naam[w.relation_id] || '',
      adres: w.address || '', plaats: w.city || '', status: w.status, mensen: String(w.employees || '').replace(/<[^>]+>/g, ''),
      start: (w.start_date || '').slice(0, 10), project: w.project_id, email: mail[w.relation_id] || '',
    }));
  }

  // Technische gegevens per klant (tabblad Techniek bij de relatie + contract service onderdelen),
  // om keuringsformulieren in de app automatisch in te vullen. Vrije velden (customfield_N) van Bouwmakers:
  const TECH_CF = {
    park: 62, kavel: 63, gassoort: 43,
    cvMerk: 41, cvSerie: 39, cvBouwjaar: 40, kachelMerk: 54, kachelSerie: 57, kachelBouwjaar: 55,
    geiserMerk: 51, geiserSerie: 53, geiserBouwjaar: 52,
    chaletMerk: 49, chassis: 70, chaletBouwjaar: 56, uitvoering: 50,
  }; // sleutelkluiscode/sleutelinfo (60/59) gaan bewust niet mee
  const schoon = (x) => String(x == null ? '' : x).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  function soortOnderdeel(p) {
    // service_part: 1 = CV ketel, 5 = geiser (Wagaparts, Cointra), 3 = kachel/combinatie
    const t = (schoon(p.service_part_name) + ' ' + schoon(p.description)).toLowerCase();
    if (String(p.service_part) === '1') return 'cv';
    if (String(p.service_part) === '5' || /geiser/.test(t) && !/kachel/.test(t)) return 'geiser';
    if (/kachel|haard/.test(t)) return 'kachel';
    if (/ketel|cv/.test(t) || String(p.service_part) === '1') return 'cv';
    return 'overig';
  }
  async function techniek(rel) {
    rel = rel || werkorders.relaties || await grid('relations_index');
    const [delen, diensten] = await Promise.all([grid('contractserviceparts_index'), grid('contractservices_index')]);
    // onderdeel -> relatie: contractdienst heeft project_id + relation_id; onderdeel heeft project_id
    const relVanProject = {};
    diensten.forEach((d) => { if (d.project_id && d.relation_id) relVanProject[String(d.project_id)] = String(d.relation_id); });
    const perRel = {};
    delen.forEach((p) => {
      const r = relVanProject[String(p.project_id)];
      if (!r || !schoon(p.description)) return;
      (perRel[r] = perRel[r] || []).push({
        soort: soortOnderdeel(p), oms: schoon(p.description), bouwjaar: schoon(p.customfield_4), serie: schoon(p.customfield_16),
        kavel: schoon(p.customfield_28), adres: schoon(p.address), plaats: schoon(p.city),
      });
    });
    return rel.map((r) => {
      const k = { id: String(r.id), naam: schoon(r.name || r.company_name), adres: schoon(r.street || r.address), postcode: schoon(r.zip_code || r.zipcode), plaats: schoon(r.city) };
      Object.keys(TECH_CF).forEach((v) => { k[v] = schoon(r['customfield_' + TECH_CF[v]]); });
      // Parkgegevens = "Plaats - Park - Adres park"
      const pk = k.park.split(/\s+-\s+/);
      if (pk.length >= 3) { k.parkplaats = pk[0]; k.park = pk.slice(1, -1).join(' - '); k.parkadres = pk[pk.length - 1]; }
      else if (pk.length === 2) { k.parkplaats = pk[0]; k.park = pk[1]; }
      k.onderdelen = perRel[k.id] || [];
      return k;
    }).filter((k) => k.naam && (k.onderdelen.length || Object.keys(TECH_CF).some((v) => k[v])));
  }

  // Planning uit de resource planning: gisteren t/m twee weken vooruit, alleen klussen (geen verlof).
  function dag(d) { return d.getFullYear() + '_' + String(d.getMonth() + 1).padStart(2, '0') + '_' + String(d.getDate()).padStart(2, '0'); }
  async function planning(wos) {
    const van = new Date(); van.setDate(van.getDate() - 1);
    const tot = new Date(); tot.setDate(tot.getDate() + 13);
    const [r, mw] = await Promise.all([
      $.ajax({ url: '/resources/get_schedule_data', type: 'post', dataType: 'json', data: { start_date: dag(van), end_date: dag(tot), only_if_needs_update: 0 } }),
      grid('employees_index'),
    ]);
    const naam = {};
    mw.forEach((m) => { naam[String(m.employee_id)] = String(m.employee_firstname || '').trim(); });
    const nrVan = {};
    (wos || []).forEach((w) => { nrVan[String(w.id)] = w.nr; });
    return (r.employees || []).filter((e) => e.element_type === 'project' && e.start).map((e) => {
      const mwId = String(e.resource || '').replace('employee-', '');
      const wo = e.work_order_id ? String(e.work_order_id) : '';
      const tekst = String(e.subtitle || '') + ' ' + String(e.description || '');
      const nr = nrVan[wo] || ((tekst.match(/W-\d+/) || [])[0] || '');
      const sub = String(e.subtitle || '').replace(/\{start\}|\{end\}/g, '').replace(/^\s*\d{1,2}:\d{2}\s*(-\s*)?\d{1,2}:\d{2}\s*(uur)?/, '').replace(/W-\d+/, '');
      const adres = sub.split(':')[0].replace(/\s+/g, ' ').trim();
      const oms = String(e.description || '').replace(/^\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*uur\s*/, '').replace(/<[^>]+>/g, ' ').replace(/W-\d+\s*/, '').replace(/\s+/g, ' ').trim();
      return {
        datum: e.start.slice(0, 10), start: e.start.slice(11, 16), eind: String(e.end || '').slice(11, 16),
        mwId: mwId, wie: naam[mwId] || '', wo: wo, nr: nr, klant: String(e.title || '').trim(), adres: adres, oms: oms.slice(0, 300),
      };
    }).sort((a, b) => (a.datum + a.start).localeCompare(b.datum + b.start));
  }

  // Assortiment: alles wat het afgelopen anderhalf jaar op werkorders is geboekt + artikelen "Toon in app"
  // + eigen IT/RT/VT-codes. Zo blijft de lijst klein genoeg voor de AI.
  async function artikelen(geboekteIds) {
    const alle = await grid('calculations_materialfile_materialfile');
    const gewenst = new Set((geboekteIds || []).map(String));
    return alle.filter((a) => gewenst.has(String(a.materialfile_id)) || String(a.show_in_app) === '1' || /^(IT|RT|VT)/i.test(a.own_article_number || ''))
      .map((a) => ({
        id: a.materialfile_id, code: a.own_article_number || a.supplier_article_number || '', oms: a.description,
        eenheid: a.unit || 'st', afdeling: a.customfield_74 || '', prijs: a.net_price_per_order_unit || a.net_price || '',
      }));
  }

  async function nieuwNummer() {
    const r = await $.ajax({ url: '/stockbookings/get_increment_number', method: 'POST', dataType: 'json', data: { general_journal: 'VOORRAAD' } });
    return r && (r.document_number || r.number || r);
  }

  // Eén voorraadboeking per werkorder, met een regel per artikel.
  async function maakVoorraadboeking(woId, projectId, regels) {
    const vandaag = new Date();
    const datum = String(vandaag.getDate()).padStart(2, '0') + '-' + String(vandaag.getMonth() + 1).padStart(2, '0') + '-' + vandaag.getFullYear();
    const iso = vandaag.toISOString().slice(0, 10);
    const lines = regels.map((r, i) => ({
      line_id: 'new_' + i, is_new_line: 'true', sort_order: String(i), date: iso, project_id: String(projectId || ''),
      work_order_id: String(woId), materialfile_id: String(r.mat), description: r.oms, qty: r.aantal,
      unit_type: 'order', cost_category_id: '7', notes: 'App: ' + r.wie + (r.bus ? ' (' + r.bus + ')' : ''),
    }));
    const body = {
      id: '', is_grid: '1', general_journal: 'VOORRAAD', document_number: await nieuwNummer(), date: datum,
      lines: JSON.stringify(lines), additional_post_data: '', current_tab: '', current_sub_tab: '',
    };
    const r = await $.post('/stockbookings/saveaction', body);
    const d = typeof r === 'string' ? (function () { try { return JSON.parse(r); } catch (e) { return { raw: r.slice(0, 200) }; } })() : r;
    return { ok: !!(d && (d.success || d.id || d.status === 'success')), vrd: body.document_number, antwoord: d };
  }

  /* ---------- werkbonnen terug naar Bouwmakers ---------- */
  // Per werkbon: PDF in tab Bestanden, tekst als notitie, uren op de urenstaat van de monteur,
  // en (als de klus klaar is) status "Uitvoering gereed". Elke stap wordt apart gemeld.
  const DAGEN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const KLAAR_STATUS = '3';                       // Uitvoering gereed
  const NIET_TERUGZETTEN = ['3', '4', '5', '6'];  // al gereed of verder: status niet aanraken

  function isoWeek(datum) {
    const d = new Date(datum + 'T12:00:00');
    const dag = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dag + 3);
    const jaar = d.getFullYear();
    const eersteDonderdag = new Date(jaar, 0, 4, 12);
    eersteDonderdag.setDate(eersteDonderdag.getDate() - ((eersteDonderdag.getDay() + 6) % 7) + 3);
    return { jaar: jaar, week: 1 + Math.round((d - eersteDonderdag) / (7 * 86400000)) };
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function formVelden(doc) {
    const f = [...doc.forms].find((x) => (x.getAttribute('action') || '').indexOf('saveaction') >= 0);
    const o = {};
    if (f) [...f.elements].forEach((e) => { if (e.name && e.type !== 'file') o[e.name] = e.value; });
    return o;
  }

  // Losse JSON-rijen uit een Bouwmakers-pagina halen (bijv. de regels van een urenstaat).
  function rijenUit(html, sleutel) {
    const uit = {};
    let p = html.indexOf('"' + sleutel + '":"');
    while (p >= 0) {
      const s = html.lastIndexOf('{', p);
      let d = 0, e = s;
      for (; e < html.length; e++) { if (html[e] === '{') d++; else if (html[e] === '}') { d--; if (!d) break; } }
      try { const r = JSON.parse(html.slice(s, e + 1)); if (r[sleutel]) uit[r[sleutel]] = r; } catch (x) { /* overslaan */ }
      p = html.indexOf('"' + sleutel + '":"', e);
    }
    return Object.values(uit);
  }

  async function pdfBijWerkorder(wb) {
    const bytes = Uint8Array.from(atob(wb.pdf), (c) => c.charCodeAt(0));
    const fd = new FormData();
    // Zelfde velden als de uploadknop in Bouwmakers (bestandsveld heet 'files', niet 'files[]').
    fd.append('files', new File([bytes], wb.pdfNaam, { type: 'application/pdf' }));
    fd.append('field_code', 'files');
    fd.append('parent_field_code', '');
    fd.append('grid_type', 'workorders_index');
    fd.append('type', 'workorder');
    fd.append('id', String(wb.wo));
    fd.append('parent_grid_type', '');
    fd.append('parent_id', '');
    fd.append('send_by_email', '0');
    fd.append('json', 'true');
    fd.append('is_disabled', 'false');
    const res = await fetch('/grid/upload_document_file', { method: 'POST', body: fd, credentials: 'same-origin' });
    const txt = await res.text();
    return { ok: res.ok && !/"success"\s*:\s*false|"error"\s*:\s*true/i.test(txt), antwoord: txt.slice(0, 200) };
  }

  async function notitieBijWerkorder(wb) {
    const html = '<p><b>Werkbon ' + esc(wb.id) + '</b> (' + esc(wb.monteur) + ', ' + esc(wb.datum.split('-').reverse().join('-')) + ', ' + esc(String(wb.uren).replace('.', ',')) + ' uur' +
      (wb.klaar === 'nee' ? ', <b>klus nog niet klaar</b>' : '') + ')</p><p>' + esc(wb.werk).replace(/\n/g, '<br>') + '</p>' +
      (wb.materiaal ? '<p>Materiaal: ' + esc(wb.materiaal) + '</p>' : '');
    const r = await $.post('/notes/save_note', { type: 'work_order', type_id: String(wb.wo), message_id: '', parent_id: '', message_html: html, note_type: '1', note_status: '2', assigned_to: '0', due_date: '' });
    const txt = typeof r === 'string' ? r : JSON.stringify(r);
    return { ok: !/error|fout/i.test(txt.slice(0, 300)), antwoord: txt.slice(0, 200) };
  }

  async function urenOpUrenstaat(wb) {
    if (!wb.bmId) return { ok: false, reden: 'geen Bouwmakers ID bij ' + wb.monteur };
    if (!(Number(wb.uren) > 0)) return { ok: true, reden: 'geen uren' };
    const { jaar, week } = isoWeek(wb.datum);
    const dag = DAGEN[new Date(wb.datum + 'T12:00:00').getDay()];
    const staten = (await grid('timesheets_index')).filter((s) => String(s.employee_id) === String(wb.bmId) && Number(s.year) === jaar && Number(s.week) === week);
    // 'draft' = concept uit de planning, 'booked' = opgeslagen (normaal). Alleen gefiatteerde staten niet aanraken.
    if (staten.some((s) => s.approval_status)) return { ok: false, reden: 'urenstaat week ' + week + ' van ' + wb.monteur + ' is al gefiatteerd' };
    const merk = 'Werkbon ' + wb.id;
    const nieuw = { line_id: 'new_0', is_new_line: 'true', sort_order: '999', project_id: String(wb.project || ''), additionalwork_id: '', work_order_id: String(wb.wo), cost_project_code_id: '', cost_category_id: '8', note: merk };
    DAGEN.forEach((d) => { nieuw[d] = d === dag ? String(wb.uren) : ''; });
    nieuw.total_hours = String(wb.uren);
    let body, oud = [], sheetId = '';
    if (staten.length) {
      sheetId = String(staten[0].sheet_id);
      const html = await (await fetch('/timesheets/view/id/' + sheetId)).text();
      oud = rijenUit(html, 'sheet_line_id');
      if (oud.some((r) => String(r.note || '').indexOf(merk) >= 0)) return { ok: true, reden: 'stond er al' };
      body = formVelden(new DOMParser().parseFromString(html, 'text/html'));
      body.id = sheetId;
    } else {
      const html = await (await fetch('/timesheets/create')).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const keus = doc.querySelector('[name=employee_id]');
      if (keus && keus.options && ![...keus.options].some((o) => o.value === String(wb.bmId))) return { ok: false, reden: wb.monteur + ' staat niet in de urenstaat-lijst van Bouwmakers' };
      body = formVelden(doc);
      body.id = '';
      body.employee_id = String(wb.bmId);
      body.year = String(jaar);
      body.week = String(week);
    }
    body.is_grid = '1';
    body.lines = JSON.stringify(oud.concat([nieuw]));
    const r = await $.post('/timesheets/saveaction', body);
    const txt = typeof r === 'string' ? r : JSON.stringify(r);
    // Controle: staan de oude regels er nog en staat de nieuwe erbij?
    const na = (await grid('timesheets_index')).filter((s) => String(s.employee_id) === String(wb.bmId) && Number(s.year) === jaar && Number(s.week) === week);
    if (!na.length) return { ok: false, reden: 'urenstaat niet gevonden na opslaan', antwoord: txt.slice(0, 200) };
    const html2 = await (await fetch('/timesheets/view/id/' + na[0].sheet_id)).text();
    const regels = rijenUit(html2, 'sheet_line_id');
    const heeftNieuw = regels.some((x) => String(x.note || '').indexOf(merk) >= 0);
    const oudeNog = oud.every((o) => regels.some((x) => String(x.sheet_line_id) === String(o.sheet_line_id)));
    return { ok: heeftNieuw && oudeNog, reden: heeftNieuw ? (oudeNog ? 'week ' + week : 'LET OP: oude regels kwijt') : 'regel niet opgeslagen', antwoord: txt.slice(0, 200) };
  }

  // Status zetten zoals een gebruiker het doet: werkorder openen (onzichtbaar), status kiezen, Opslaan.
  function werkorderGereed(woId) {
    return new Promise((klaar) => {
      const fr = document.createElement('iframe');
      fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:1400px;height:1000px';
      fr.src = '/workorders/view/id/' + woId;
      let klaarGemeld = false;
      const stop = (r) => { if (klaarGemeld) return; klaarGemeld = true; clearTimeout(tijd); setTimeout(() => fr.remove(), 1000); klaar(r); };
      const tijd = setTimeout(() => stop({ ok: false, reden: 'werkorder laadde niet op tijd' }), 60000);
      let geladen = 0;
      fr.onload = () => {
        geladen += 1;
        if (geladen > 1) return; // na opslaan herlaadt de pagina
        setTimeout(() => {
          try {
            const w = fr.contentWindow, d = fr.contentDocument;
            const sel = d.querySelector('form.main-form [name="status"]') || d.querySelector('select[name="status"]');
            if (!sel) return stop({ ok: false, reden: 'statusveld niet gevonden' });
            if (NIET_TERUGZETTEN.indexOf(sel.value) >= 0) return stop({ ok: true, reden: 'status was al ' + sel.options[sel.selectedIndex].text });
            w.$(sel).val(KLAAR_STATUS).trigger('change');
            const knop = d.querySelector('.save-actions .save.save-default') || d.querySelector('.save.save-default');
            if (!knop) return stop({ ok: false, reden: 'opslaanknop niet gevonden' });
            knop.click();
            setTimeout(async () => {
              const rij = (await grid('workorders_index')).find((x) => String(x.id) === String(woId));
              stop({ ok: !!rij && String(rij.status) === KLAAR_STATUS, reden: rij ? 'status nu ' + rij.status : 'werkorder niet terug te vinden' });
            }, 6000);
          } catch (e) { stop({ ok: false, reden: String(e).slice(0, 150) }); }
        }, 5000);
      };
      document.body.appendChild(fr);
    });
  }

  async function werkbonNaarBouwmakers(wb) {
    const stappen = {};
    const doe = async (naam, f) => { try { stappen[naam] = await f(); } catch (e) { stappen[naam] = { ok: false, reden: String(e).slice(0, 150) }; } };
    if (wb.pdf) await doe('pdf', () => pdfBijWerkorder(wb)); else stappen.pdf = { ok: false, reden: 'geen PDF' };
    await doe('notitie', () => notitieBijWerkorder(wb));
    await doe('uren', () => urenOpUrenstaat(wb));
    // Nathan 08-12: bij elke werkbon de werkorder op 'Uitvoering gereed' (ook als de klus nog niet klaar is; dat staat in de notitie).
    await doe('status', () => werkorderGereed(wb.wo));
    const ok = Object.values(stappen).every((s) => s.ok);
    const melding = Object.keys(stappen).map((k) => k + ': ' + (stappen[k].ok ? 'ok' : 'FOUT') + (stappen[k].reden ? ' (' + stappen[k].reden + ')' : '')).join('; ');
    return { id: wb.id, ok: ok, melding: melding, stappen: stappen };
  }

  // Eén werkbon-ronde tegelijk in deze browser: drukt iemand op "Nu syncen" terwijl de geplande sync
  // nog bezig is (ander tabblad, zelfde Chrome), dan slaat de tweede de werkbonnen over. Zo komt een
  // werkbon nooit twee keer in Bouwmakers. Het slot gaat vanzelf open als het tabblad sluit.
  async function werkbonnenTerug(cfg) {
    if (!(navigator.locks && navigator.locks.request)) return werkbonnenTerugNu(cfg);
    return navigator.locks.request('bh-werkbonnen', { ifAvailable: true }, async (slot) => {
      if (!slot) return [{ id: '', ok: true, proef: true, melding: 'Werkbonnen overgeslagen: een andere sync is er nu mee bezig' }];
      return werkbonnenTerugNu(cfg);
    });
  }

  // Alleen de werkbonnen met status 'nieuw' in de Sheet (of één id voor een test). Na afloop krijgt elke
  // werkbon 'in Bouwmakers' of 'fout'; beide worden niet opnieuw opgepakt.
  async function werkbonnenTerugNu(cfg) {
    const { werkbonnen } = await naarApp(cfg, { actie: 'nieuweWerkbonnen', alleen: cfg.werkbonId || '' });
    const resultaten = [];
    for (const wb of werkbonnen) {
      if (!cfg.werkbonnenTerug) { resultaten.push({ id: wb.id, ok: false, proef: true, melding: 'PROEF: zou ' + wb.nr + ' (' + wb.uren + ' uur, klaar ' + wb.klaar + ') terugzetten' }); continue; }
      resultaten.push(await werkbonNaarBouwmakers(wb));
    }
    const echt = resultaten.filter((r) => !r.proef);
    if (echt.length) await naarApp(cfg, { actie: 'werkbonGemarkeerd', resultaten: echt.map((r) => ({ id: r.id, ok: r.ok, melding: r.melding })) });
    return resultaten;
  }

  async function run(cfg) {
    const log = [];
    // 1. werkorders
    const wos = await werkorders();
    await naarApp(cfg, { actie: 'werkorders', rijen: wos });
    log.push(wos.length + ' open werkorders naar de app');
    if (werkorders.klanten && werkorders.klanten.length) {
      await naarApp(cfg, { actie: 'klanten', rijen: werkorders.klanten });
      log.push(werkorders.klanten.length + ' klanten naar de app');
    }

    // 1a. technische gegevens per klant (voor keuringsformulieren)
    try {
      const tech = await techniek(werkorders.relaties);
      await naarApp(cfg, { actie: 'techniek', rijen: tech });
      log.push(tech.length + ' klanten met technische gegevens naar de app');
    } catch (e) { log.push('Techniek niet gelukt: ' + e.message); }

    // 1b. planning
    const plan = await planning(wos);
    await naarApp(cfg, { actie: 'planning', rijen: plan });
    log.push(plan.length + ' planningsregels naar de app');

    // 2. artikelen (geboekte ids komen uit cfg.geboekteIds, verzameld uit de voorraadboekingen)
    if (cfg.artikelen !== false) {
      const arts = await artikelen(cfg.geboekteIds);
      await naarApp(cfg, { actie: 'artikelen', rijen: arts });
      log.push(arts.length + ' artikelen naar de app');
    }

    // 3. nieuwe boekingen uit de app
    const { boekingen } = await naarApp(cfg, { actie: 'nieuweBoekingen' });
    const perWo = {};
    boekingen.forEach((b) => { (perWo[b.wo] = perWo[b.wo] || []).push(b); });
    const projectVan = {};
    wos.forEach((w) => { projectVan[w.id] = w.project; });
    const resultaten = [];
    for (const woId of Object.keys(perWo)) {
      const regels = perWo[woId];
      if (!cfg.boeken) { log.push('PROEF ' + regels[0].woNr + ': ' + regels.map((r) => r.aantal + 'x ' + r.oms).join(', ')); continue; }
      try {
        const r = await maakVoorraadboeking(woId, projectVan[woId], regels);
        regels.forEach((b) => resultaten.push({ id: b.id, ok: r.ok, vrd: r.vrd, fout: r.ok ? '' : JSON.stringify(r.antwoord).slice(0, 200) }));
        log.push((r.ok ? 'Geboekt ' : 'FOUT ') + regels[0].woNr + ' ' + r.vrd);
      } catch (e) {
        regels.forEach((b) => resultaten.push({ id: b.id, ok: false, fout: String(e).slice(0, 200) }));
        log.push('FOUT ' + regels[0].woNr + ': ' + e);
      }
    }
    if (resultaten.length) await naarApp(cfg, { actie: 'gemarkeerd', resultaten: resultaten });

    // 4. werkbonnen terug naar Bouwmakers (werkbonnenTerug: false = alleen laten zien)
    (await werkbonnenTerug(cfg)).forEach((r) => log.push(r.proef ? r.melding : 'Werkbon ' + r.id + ': ' + r.melding));
    return log;
  }

  return { run, werkorders, techniek, planning, artikelen, maakVoorraadboeking, werkbonnenTerug, werkbonNaarBouwmakers, urenOpUrenstaat, isoWeek };
})();
