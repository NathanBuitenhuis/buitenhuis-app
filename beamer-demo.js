/* beamer-demo.js – verzonnen planning voor beamer.html?demo=1 (geen echte namen of klanten). */
window.BEAMER_DEMO = function () {
  'use strict';
  const twee = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + twee(d.getMonth() + 1) + '-' + twee(d.getDate());
  const nu = new Date(), vandaag = iso(nu);
  const m = new Date(nu); do { m.setDate(m.getDate() + 1); } while (m.getDay() === 0 || m.getDay() === 6);
  const morgen = iso(m);
  const mensen = [
    ['1', 'Bas', 'VT'], ['2', 'Daan', 'VT'], ['3', 'Gijs', 'VT'], ['4', 'Henk', 'VT'], ['5', 'Joost', 'VT'], ['6', 'Kees', 'VT'],
    ['7', 'Luuk', 'RT'], ['8', 'Mark', 'RT'], ['9', 'Niels', 'RT'], ['10', 'Pim', 'RT'],
    ['11', 'Ruben', 'IT'], ['12', 'Sem', 'IT'], ['13', 'Thijs', 'IT'],
    ['14', 'Wouter', 'Werkplaats'], ['15', 'Youri', 'Werkplaats'], ['16', 'Arjan', 'Inhuur'], ['17', 'Frank', 'ZZP'],
  ];
  // beamer.html?demo=vol : een volle dag (zo veel collega's als er ongeveer zijn)
  if (/demo=vol/.test(location.search)) {
    [['18', 'Erwin', 'VT'], ['19', 'Freek', 'VT'], ['20', 'Jeroen', 'VT'], ['21', 'Koen', 'VT'], ['22', 'Lars', 'RT'], ['23', 'Martijn', 'RT'],
      ['24', 'Olaf', 'RT'], ['25', 'Rik', 'IT'], ['26', 'Stijn', 'IT'], ['27', 'Tom', 'IT'], ['28', 'Vincent', 'Werkplaats'], ['29', 'Bram', 'Inhuur']].forEach((m) => mensen.push(m));
  }
  const klussen = [
    ['Camping De Eik', 'Bosweg 12, Ermelo', 'Ketelonderhoud chalet 14 en 15'],
    ['Fam. de Vries', 'Dorpsstraat 8, Putten', 'Lekkage dakgoot verhelpen'],
    ['Vakantiepark Heideveld', 'Heideweg 3, Otterlo', 'Nieuwe cv-ketel plaatsen'],
    ['Bungalowpark Zonnedal', 'Zonnelaan 40, Garderen', 'Gasdichtheid keuren 6 chalets'],
    ['Dhr. Bakker', 'Kerkstraat 21, Nijkerk', 'Badkamer afmonteren'],
    ['Recreatiepark Het Veen', 'Veenweg 5, Harderwijk', 'Storing warm water'],
    ['Mevr. Smit', 'Lindelaan 2, Voorthuizen', 'Radiatoren vervangen'],
    ['Camping De Bosrand', 'Bosrand 1, Lunteren', 'Opname nieuwe berging'],
    ['Fam. Mulder', 'Molenweg 17, Barneveld', 'Afvoer ontstoppen keuken'],
    ['Park De Hooge Veluwe', 'Parkweg 9, Hoenderloo', 'Dakbedekking berging'],
    ['Dhr. Visser', 'Stationsweg 33, Ede', 'Thermostaat vervangen'],
    ['Vakantiepark De Zanden', 'Zandweg 4, Beekbergen', 'Onderhoud 10 ketels'],
  ];
  const plan = [];
  let n = 0;
  const dagen = [vandaag]; for (let i = 1, d = new Date(nu); dagen.length < 8; i++) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) dagen.push(iso(d)); }
  dagen.forEach((dag, di) => {
    mensen.forEach(([id, wie], i) => {
      if (di === 0 && (id === '5' || id === '13')) return; // afwezig / niet ingepland
      const aantal = (i + di) % 3 === 0 ? 2 : (i % 5 === 0 ? 3 : 1);
      let start = 7 * 60 + 30 + (i % 3) * 15;
      for (let k = 0; k < aantal; k++) {
        const duur = aantal === 1 ? 510 : aantal === 2 ? 240 : 150;
        const [klant, adres, oms] = klussen[(n++ + di * 5) % klussen.length];
        const tt = (x) => twee(Math.floor(x / 60)) + ':' + twee(x % 60);
        plan.push({ datum: dag, start: tt(start), eind: tt(start + duur), wie: wie, mwId: id, nr: 'W-0' + (3100 + n), klant: klant, adres: adres, oms: oms });
        start += duur + 15;
      }
    });
  });
  return {
    ok: true, vandaag: vandaag, morgen: morgen, nu: vandaag, gecheckt: new Date(Date.now() - 2 * 60000).toISOString(),
    planning: plan, teams: mensen.map(([mwId, wie, team]) => ({ mwId, wie, team })), uitvoerend: ['VT', 'RT', 'IT', 'Werkplaats'],
    afwezig: [{ datum: vandaag, wie: 'Joost', mwId: '5' }],
  };
};
