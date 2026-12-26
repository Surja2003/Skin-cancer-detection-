// Reads the website of every company on a list and keeps the ones that show proof that they need an ERP, a pipeline
// or a platform, with everything known about them and a message that is ready to send. Contacts nobody.
//   node prospects/qualify.js blackwatch-prospects.csv leads.json [websites at the same time, default 40]
// The rules are the ones in Code.js. About 600 companies a minute with 70 at the same time.
const fs = require('fs'), {fork} = require('child_process'), {google} = require('../tests/google.js'), {fetch, parse} = require('../tests/dry-run.js');

/** Runs in a helper process: one company after the other. */
function helper() {
  const w = google({now: new Date().toISOString(), fetch});
  w.run('setUp()');
  w.run(`globalThis.qualify = p => {
    if (CLIENTS.some(c => (p.website + ' ' + p.email).includes(c))) return 'existing client';
    const found = inspect(p);
    if (found.skip) return found.skip;
    if (found.signs.reduce((sum, s) => sum + SIGNS[s.id][0], 0) < ENOUGH) return 'no proof';
    if (COUNTRIES[p.country].companiesOnly && !found.company) return 'not a registered company';
    const email = bestEmail([p.email, ...found.emails], found.domain, p, found.places);
    if (!email || !canReceive(email)) return 'no address that works';
    if (runsSystem(found.domain)) return 'already has a system';
    const offer = offerFor(found.kind, found), lead = {Business: p.name, Type: found.kind, City: p.city, Country: p.country, Ref: refOf(email), Sample: ''}, mail = compose(lead, found, offer);
    return {name: p.name, type: found.kind, city: p.city, state: p.region, country: p.country, phone: p.phone, email, site: found.domain, signs: found.signs, towns: found.places, count: found.count, big: found.big, offer: OFFERS[offer][0], price: OFFERS[offer][2].match(/₹[\\d,]+/)[0],
      subject: mail.Subject, message: mail.Message, sample: sampleQuery(lead, found, OFFERS[offer][1])};
  }`);
  process.on('message', p => {
    let result;
    try { result = w.run('qualify(args[0])', [p]); } catch (e) { result = 'error: ' + e.message; }
    w.fetched.length = 0;
    process.send(result);
  });
}

/* Companies nearby come first, because the owner can go and meet them. */
const HOME = ['West Bengal'], NEAR = ['Jharkhand', 'Bihar', 'Odisha', 'Assam', 'Tripura', 'Sikkim', 'Meghalaya'];
/* Trades BlackWatch has already built something for. */
const KNOWN = ['hardware', 'restaurant', 'pharmacy', 'distributor', 'hotel', 'grocery', 'shop', 'electronics', 'fashion', 'furniture'];

/** The order in which they are written to: the best chances first, and different trades after each other. */
function order(leads) {
  const chance = l => {
    const has = id => l.signs.some(s => s.id === id);
    return (l.country === 'IN' ? 20 : 0) + (HOME.includes(l.state) ? 3 : NEAR.includes(l.state) ? 1 : 0) + (has('partners') || has('network') || l.towns.length > 2 ? 2 : has('addresses') ? 1.5 : has('invites') ? 1 : 0) + (l.type === 'service' ? 0 : 1) + (KNOWN.includes(l.type) ? 1 : 0)
      + (l.phone ? .5 : 0) + (l.email.endsWith('@' + l.site) ? .5 : 0) + (/^(info|contact|sales|office|enquir|admin|hello|mail)/.test(l.email) ? .5 : 0) - (l.count > 9 ? 1 : 0) - (l.big ? 4 : 0); // a board and a CSR report belong to companies that will hardly buy from a small studio
  };
  const steps = new Map();
  for (const l of leads.map(l => ({l, c: chance(l)})).sort((a, b) => b.c - a.c || a.l.name.localeCompare(b.l.name))) { const step = Math.floor(l.c); if (!steps.has(step)) steps.set(step, new Map()); const trades = steps.get(step); if (!trades.has(l.l.type)) trades.set(l.l.type, []); trades.get(l.l.type).push(l.l); }
  return [...steps.values()].flatMap(trades => { const out = []; while ([...trades.values()].some(t => t.length)) for (const t of trades.values()) if (t.length) out.push(t.shift()); return out; }).map((l, i) => ({id: 'L' + String(i + 1).padStart(4, '0'), ...l}));
}
const save = (out, leads) => fs.writeFileSync(out, '[\n' + order(leads).map(l => JSON.stringify(l)).join(',\n') + '\n]\n');

function main([list, out, many = '40']) {
  const [head, ...rows] = parse(fs.readFileSync(list, 'utf8')), left = rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || '']))), leads = [], why = {};
  let done = 0;
  const finish = () => {
    save(out, leads);
    console.log(`${leads.length} leads from ${done} companies written to ${out}`, why);
  };
  let running = Math.min(Number(many), left.length);
  for (let i = 0; i < running; i++) {
    const h = fork(__filename, ['helper'], {stdio: ['ignore', 'inherit', 'inherit', 'ipc']}), next = () => left.length ? h.send(left.shift()) : (h.disconnect(), --running || finish());
    h.on('message', r => { done++; if (typeof r === 'string') why[r] = (why[r] || 0) + 1; else leads.push(r); if (done % 500 === 0) console.log(`${done} checked, ${leads.length} leads`); next(); });
    next();
  }
}

module.exports = {order, save};
if (require.main === module) process.argv[2] === 'helper' ? helper() : main(process.argv.slice(2));
