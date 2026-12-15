/*
 * Buitenhuis app – TraxGo-sync (ritten van de bussen voor de urencontrole op de pc)
 *
 * Draait in een tabblad waarin iemand is ingelogd bij trackerweb.traxgo.be (iMac op kantoor).
 * Er gaat geen TraxGo-wachtwoord naar de app of naar Google: het script gebruikt de sessie van het tabblad.
 * Haalt per voertuig de start/stop-ritten op (zelfde gegevens als Rapporten > Start/Stop ritten)
 * en zet ze in tabblad Ritten van de app-Sheet (Controle.gs, actie controleRitten).
 *
 * Gebruik:  await BuitenhuisTraxgo.run({ endpoint, syncSleutel, dagen: 7 })
 *           BuitenhuisTraxgo.wachter({ endpoint, syncSleutel })   // elk uur op werkdagen 7-19 uur
 * De sync-sleutel komt uit localStorage 'bh_sync' van dit tabblad; nooit tonen of loggen.
 * Voertuignaam in TraxGo = "Voornaam KENTEKEN" (bijv. "Bert VDJ-97-J"); de voornaam koppelt aan de medewerker.
 */
window.BuitenhuisTraxgo = (function () {
  'use strict';
  const GROEP = 'Voertuigen Actief';

  function p2(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function tijd(d) { return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function datumVan(x) { const m = String(x || '').match(/\d{10,}/); return m ? new Date(Number(m[0])) : null; }

  async function json(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    const t = await r.text();
    try { return JSON.parse(t); } catch (e) { throw new Error('TraxGo gaf geen gegevens (uitgelogd?)'); }
  }

  async function voertuigen() {
    let groep = '';
    const opt = [...document.querySelectorAll('#selectGroups option')].find((o) => o.text.trim() === GROEP);
    if (opt) groep = opt.value;
    const lijst = await json('/Reports/GetVehiclesByGroup?' + new URLSearchParams({ group_id: groep || '0' }));
    return (lijst || []).map((v) => {
      const naam = String(v.Name || '').trim();
      const m = naam.match(/^(.*?)\s+([A-Z0-9]{1,3}-[A-Z0-9]{2,3}-[A-Z0-9]{1,3})$/i);
      const wie = m ? m[1].trim() : '';
      return { imei: String(v.Imei), naam: naam, wie: /^(BE|NL)$/i.test(wie) ? '' : wie, kenteken: m ? m[2] : naam };
    });
  }

  async function ritten(v, van, tot) {
    const q = new URLSearchParams({ imei: v.imei, start: iso(van) + ' 00:00:00', stop: iso(tot) + ' 23:59:59', minStopTimeSeconds: '120' });
    const j = await json('/Reports/GetStartStopTrips?' + q);
    return (j.rows || []).map((r) => {
      const s = datumVan(r.startTime), e = datumVan(r.stopTime);
      if (!s) return null;
      const km = Number(r.distance) || (Number(r.kmStop) - Number(r.kmStart)) || 0;
      return {
        datum: iso(s), voertuig: v.naam, wie: v.wie, kenteken: v.kenteken, start: tijd(s), eind: e ? tijd(e) : '',
        van: String(r.startAddress || '').replace(/,\s*$/, '').slice(0, 120), naar: String(r.stopAddress || '').replace(/,\s*$/, '').slice(0, 120),
        km: Math.round(Math.max(0, km) * 10) / 10, rijtijd: String(r.drivingTime || ''), stil: r.stoppedTime == null ? '' : String(r.stoppedTime),
      };
    }).filter(Boolean);
  }

  async function naarApp(cfg, body) {
    const res = await fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ sync: cfg.syncSleutel }, body)) });
    const j = await res.json();
    if (!j.ok) throw new Error('App: ' + j.fout);
    return j;
  }

  async function run(cfg) {
    const tot = new Date(), van = new Date();
    van.setDate(van.getDate() - ((cfg && cfg.dagen) || 7) + 1);
    const log = [], rijen = [], gelukt = [];
    for (const v of await voertuigen()) {
      try { const r = await ritten(v, van, tot); rijen.push(...r); gelukt.push(v.naam); }
      catch (e) { log.push(v.naam + ': ' + e.message); }
    }
    if (!cfg || !cfg.endpoint || !cfg.syncSleutel) { log.push('PROEF: ' + rijen.length + ' ritten van ' + gelukt.length + ' voertuigen (niet verstuurd)'); return { log, rijen }; }
    if (gelukt.length) {
      const r = await naarApp(cfg, { actie: 'controleRitten', van: iso(van), tot: iso(tot), voertuigen: gelukt, rijen: rijen });
      log.push(r.aantal + ' ritten van ' + gelukt.length + ' voertuigen naar de app');
    }
    return { log };
  }

  // Blijft in het tabblad draaien: elk uur op werkdagen tussen 7 en 19 uur, plus direct bij starten.
  // Houdt ook de TraxGo-sessie levend. Na een fout probeert hij het het volgende uur opnieuw.
  function wachter(cfg) {
    if (window.__bhTraxgo) clearInterval(window.__bhTraxgo);
    let laatst = 0;
    const stap = async () => {
      const nu = new Date(), uur = nu.getHours(), werkdag = nu.getDay() >= 1 && nu.getDay() <= 5;
      if (Date.now() - laatst < 55 * 60000) return;
      if (laatst && (!werkdag || uur < 7 || uur > 19)) return;
      laatst = Date.now();
      try { const r = await run(cfg); console.log('[TraxGo-sync]', new Date().toLocaleTimeString(), r.log.join(' | ')); document.title = 'Buitenhuis TraxGo-sync ' + tijd(new Date()); }
      catch (e) { console.warn('[TraxGo-sync] fout', e.message); document.title = 'Buitenhuis TraxGo-sync FOUT ' + tijd(new Date()); }
    };
    stap();
    window.__bhTraxgo = setInterval(stap, 5 * 60000);
    return 'TraxGo-wachter draait';
  }

  return { run, wachter, voertuigen, ritten };
})();
