// Runs the real script against real websites and prints what it would send. Nothing is sent: there is no mailbox here.
//   node tests/dry-run.js blackwatch-prospects.csv 20 [skip]
// Use it after changing what counts as proof, and check by hand that every claim is true.
const fs = require('fs');
const {spawnSync} = require('child_process');
const {google} = require('./google.js');

const cells = line => Array.from(line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)).slice(0, 10).map(m => m[1].replace(/^"|"$/g, '').replace(/""/g, '"'));
const parse = csv => csv.replace(/^\ufeff/, '').trim().split(/\r?\n/).map(cells);

/** Fetches with curl, one request at a time, and reports failures in the words Google uses. */
function fetch(url, o = {}) {
  const r = spawnSync('curl', ['-sS', '-i', '--compressed', '--suppress-connect-headers', '--max-time', String(Math.min(o.timeoutSeconds || 15, 25)), '--max-filesize', '3000000', '-A', (o.headers || {})['User-Agent'] || 'Mozilla/5.0', url], {maxBuffer: 2e7});
  if (r.status) return {error: {6: 'DNS error', 28: 'Timeout', 35: 'SSL error', 60: 'SSL error'}[r.status] || 'Address unavailable', ms: 1000};
  let text = r.stdout.toString('utf8'), head;
  do { const cut = text.indexOf('\r\n\r\n'); head = text.slice(0, cut); text = text.slice(cut + 4); } while (/^HTTP\/\S+ 1\d\d/.test(head));
  const headers = Object.fromEntries(head.split('\r\n').slice(1).map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  return {code: Number(head.split(' ')[1]), headers, body: text};
}

module.exports = {fetch, parse};

if (require.main === module) {
  const [file, wanted = '10', skip = '0'] = process.argv.slice(2), [head, ...rows] = parse(fs.readFileSync(file, 'utf8')), w = google({now: new Date().toISOString(), fetch});
  w.addSheet('Prospects', [head, ...rows.slice(Number(skip))]);
  w.run('setUp()');
  w.run('prepare(args[0], Infinity)', [Number(wanted)]);
  console.log(JSON.stringify({checked: Number(w.props.NEXT_ROW) - 2, requests: w.fetched.length, leads: w.sheet('Leads').rows()}, null, 1));
}
