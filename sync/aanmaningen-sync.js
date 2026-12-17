/*
 * Buitenhuis app – aanmaningen-sync (herinneringen en aanmaningen van verkoopfacturen)
 *
 * Draait in het ingelogde Bouwmakers-tabblad op de iMac, samen met scan-sync.js (de wachter roept tik() elke minuut aan).
 * Server-kant: apps-script/Aanmaningen.gs (lijstmail maandag 08:00 naar info@, antwoord "verstuur" lezen).
 *
 * 1. Server vraagt om de lijst (maandag 07:00): alle te late verkoopfacturen volgens REGELS, per klant -> server.
 * 2. Server heeft een goedgekeurde opdracht: per klant en soort (herinnering/aanmaning) eerst opnieuw kijken of de
 *    factuur nog open staat, dan via Bouwmakers' eigen "Verstuur herinneringen" de mail met pdf versturen.
 *    Alleen als BEIDE sloten open staan: server zegt echt=true (scripteigenschap AANM_ECHT=ja) EN de wachter is gestart
 *    met aanmaningen: { versturen: true }. Anders proef: alles nalopen behalve de laatste stap, en melden wat er zou gaan.
 *
 * Bouwmakers-jablonen: 13 = Betalingsherinnering (nog nooit herinnerd), 41 = Aanmaning (al eerder herinnerd).
 * De sync-sleutel en klantgegevens worden nooit gelogd.
 */
window.BuitenhuisAanmaningen = (function () {
  'use strict';
  const REGELS = { minDagenTeLaat: 7, minDagenTussen: 14 };
  const SJABLOON = { herinnering: '13', aanmaning: '41' };
  let bezig = false;

  async function server(cfg, req) {
    const r = await fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ sync: cfg.syncSleutel }, req)) });
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.fout) || 'server gaf geen ok');
    return j;
  }

  async function facturen() {
    let alles = [];
    for (let p = 1; p <= 100; p++) {
      const r = await $.post('/grid/search_data', { grid_type: 'salesinvoices_index', current_page: p, pager_page_size: 500, use_grid: 1, disable_save_preferences: 1, filters_model: '{}' });
      const d = typeof r === 'string' ? JSON.parse(r) : r;
      alles = alles.concat(d.rows || []);
      if (!d.rows || d.rows.length < 500 || p >= d.pages) break;
    }
    return alles;
  }

  const datum = (s) => (s ? new Date(String(s).slice(0, 10) + 'T12:00:00') : null);
  const dagenSinds = (d, nu) => Math.floor((nu - d) / 86400000);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
  const isOpen = (f) => f.status === 'booked' && Number(f.amount_to_receive) > 0.005 && Number(f.invoice_amount_incl_tax) > 0;

  // Welke facturen komen op de lijst? Te laat, open, niet te kort na de vorige herinnering, geen uitzondering.
  function kies(rijen, uitzonderingen, nu) {
    const uitz = (uitzonderingen || []).map((u) => norm(u)).filter(Boolean);
    const per = {};
    rijen.forEach((f) => {
      if (!isOpen(f) || f.show_status !== 'overdue') return;
      const dagen = dagenSinds(datum(f.due_date), nu);
      if (dagen < REGELS.minDagenTeLaat) return;
      const laatst = datum(f.last_reminder_sent);
      if (laatst && dagenSinds(laatst, nu) < REGELS.minDagenTussen) return;
      const klant = String(f.client_name || '').trim();
      if (uitz.some((u) => u === norm(f.invoice_number) || (u.length >= 4 && norm(klant).indexOf(u) >= 0))) return;
      const keer = Number(f.reminders_sent_count) || 0;
      const k = per[f.relation_id] || (per[f.relation_id] = { relatieId: String(f.relation_id), klant, facturen: [] });
      k.facturen.push({ id: String(f.invoice_id), nr: String(f.invoice_number), bedrag: Number(f.amount_to_receive), dagen, keer, soort: keer > 0 ? 'aanmaning' : 'herinnering' });
    });
    return Object.values(per).sort((a, b) => a.klant.localeCompare(b.klant, 'nl'));
  }

  async function afzender() {
    const h = await (await fetch('/salesinvoices', { credentials: 'include' })).text();
    const el = new DOMParser().parseFromString(h, 'text/html').querySelector('input[name="email[sender]"]');
    if (!el || !el.value) throw new Error('afzender niet gevonden op de facturenpagina');
    return el.value;
  }

  // Eén mail per klant en soort, via dezelfde stappen als de knop "Verstuur herinneringen" in Bouwmakers.
  async function verstuurEen(relatieId, soort, ids, van, echt) {
    const info = await $.ajax({ url: '/clients/get_client_info', type: 'POST', dataType: 'json', data: { relation_id: relatieId } });
    const i = (info && info.info) || {};
    const aan = String(i.invoice_reminder_email || i.invoice_email || i.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(aan)) return 'fout: klant heeft geen e-mailadres in Bouwmakers';
    const tekst = await $.ajax({ url: '/salesinvoices/get_salesinvoice_reminder_email_text', type: 'POST', dataType: 'json',
      data: { relation_id: [relatieId], document_template: SJABLOON[soort], selected_ids: ids.join(','), attach_original_invoice: '0' } });
    if (!tekst || !tekst.email_text || !tekst.email_subject) return 'fout: geen mailtekst van Bouwmakers';
    if (!echt) return 'proef: zou als ' + soort + ' verstuurd zijn';
    const fd = new FormData();
    const velden = [['email[client][]', relatieId], ['email[documenttemplate]', SJABLOON[soort]], ['email[attach_original_invoice]', '0'],
      ['selected_invoices', ids.join(',')], ['redirect', 'true'], ['email[sender]', van], ['email[recipient]', aan], ['email[cc]', ''], ['email[bcc]', ''],
      ['email[subject]', tekst.email_subject], ['email[text]', tekst.email_text], ['force_relation_id', relatieId]];
    velden.forEach(([k, v]) => fd.append(k, v));
    const r = await fetch('/salesinvoices/send_reminder_email', { method: 'POST', body: fd, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (e) { /* geen json */ }
    if (!r.ok || !j || j.success !== true) return 'fout: Bouwmakers gaf ' + (j && (j.message || j.error) ? String(j.message || j.error).slice(0, 80) : 'geen bevestiging (' + r.status + ')');
    return 'verstuurd ' + new Date().toLocaleString('nl-NL');
  }

  async function versturen(opdracht, echt) {
    const nu = await facturen(), per = {};
    nu.forEach((f) => { per[String(f.invoice_id)] = f; });
    const res = [], groepen = {};
    opdracht.forEach((o) => {
      const f = per[String(o.factuurId)];
      if (!f || !isOpen(f)) { res.push({ factuurId: o.factuurId, status: 'al betaald (niet verstuurd)' }); return; }
      const g = o.relatieId + '|' + o.soort;
      (groepen[g] = groepen[g] || { relatieId: o.relatieId, soort: o.soort, ids: [] }).ids.push(String(o.factuurId));
    });
    const van = echt ? await afzender() : '';
    for (const g of Object.values(groepen)) {
      let st;
      try { st = await verstuurEen(g.relatieId, g.soort, g.ids, van, echt); } catch (e) { st = 'fout: ' + String(e && (e.message || e.status) || e).slice(0, 80); }
      g.ids.forEach((id) => res.push({ factuurId: id, status: st }));
    }
    return res;
  }

  // Elke minuut vanuit de wachter (scan-sync.js). cfg = { endpoint, syncSleutel, versturen: true|false }
  async function tik(cfg) {
    if (bezig) return;
    bezig = true;
    try {
      const v = await server(cfg, { actie: 'aanmaningVraag' });
      if (v.lijstMaken) {
        const klanten = kies(await facturen(), v.uitzonderingen, new Date());
        await server(cfg, { actie: 'aanmaningLijst', week: v.week, klanten });
        console.log('[aanmaningen] lijst gemaakt: ' + klanten.length + ' klanten');
      }
      if (v.opdracht) {
        const echt = v.echt === true && cfg.versturen === true;
        const resultaten = await versturen(v.opdracht, echt);
        await server(cfg, { actie: 'aanmaningResultaat', week: v.week, echt, resultaten });
        console.log('[aanmaningen] ' + (echt ? 'verstuurd' : 'proef') + ': ' + resultaten.length + ' facturen');
      }
    } catch (e) { console.warn('[aanmaningen] ' + e.message); }
    finally { bezig = false; }
  }

  return { tik, kies, facturen, REGELS };
})();
