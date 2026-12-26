// Makes the files that the private page needs, from the list of leads and their pictures.
//   node page/parts.js page/leads.json page/pic out
// out/parts/index.json {parts}, p01.json, p02.json ... {list}: documents for the page's database (leads/<name>), where only the
//   owner can read them. A file beside the page would be open to everyone who gets the link.
// out/site/: the page itself, with the pictures of its emails ten to a file.
const fs = require('fs'), path = require('path');

const LIMIT = 230000; // a document may hold 256 KB

function split(leads, limit = LIMIT) {
  const parts = [];
  let size = Infinity;
  for (const l of leads) {
    const n = Buffer.byteLength(JSON.stringify(l)) + 1;
    if (size + n > limit) { parts.push({list: []}); size = 12; }
    parts.at(-1).list.push(l);
    size += n;
  }
  return parts;
}
/** L0341 is in file 034, as in picture() of the page. */
const packOf = id => String(Math.floor((id.slice(1) - 1) / 10)).padStart(3, '0');

module.exports = {split, packOf};
if (require.main === module) {
  const [file, pics, out] = process.argv.slice(2);
  if (!out) { console.error('Usage: node page/parts.js page/leads.json page/pic out'); process.exit(1); }
  const leads = JSON.parse(fs.readFileSync(file, 'utf8')), parts = split(leads), packs = {}, missing = [];
  for (const l of leads) {
    const f = path.join(pics, l.id + '.jpg');
    if (fs.existsSync(f)) (packs[packOf(l.id)] ||= {})[l.id] = fs.readFileSync(f).toString('base64'); else missing.push(l.id);
  }
  for (const d of ['parts', 'site']) fs.rmSync(path.join(out, d), {recursive: true, force: true});
  fs.mkdirSync(path.join(out, 'parts'), {recursive: true});
  fs.mkdirSync(path.join(out, 'site/pic'), {recursive: true});
  const write = (name, data) => fs.writeFileSync(path.join(out, name), JSON.stringify(data));
  parts.forEach((p, i) => write(`parts/p${String(i + 1).padStart(2, '0')}.json`, p));
  write('parts/index.json', {parts: parts.length});
  for (const [name, pack] of Object.entries(packs)) write(`site/pic/${name}.json`, pack);
  for (const [from, to] of [['index.html', 'index.html'], ['../demo/demo.html', 'demo.html'], ['../send/text.js', 'text.js']]) fs.copyFileSync(path.join(__dirname, from), path.join(out, 'site', to));
  console.log(`${leads.length} leads in ${parts.length} parts, pictures in ${Object.keys(packs).length} files${missing.length ? `, without a picture: ${missing.length} (${missing.slice(0, 5).join(', ')})` : ''}`);
}
