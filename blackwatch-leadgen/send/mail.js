// Builds emails that are ready to send: the text, the same as HTML, and a picture of the sample with the company's
// name on it, so no web page is needed. Sends nothing.
//   node send/mail.js leads.json out "Your Name" L0001 L0002 ...
// Writes out/<id>.jpg and out/<id>.json with {to, subject, body, htmlBody, picture, sha256}.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), {mail} = require('./text.js'), {picture} = require('./pictures.js');

async function main([file, out, name, ...ids]) {
  const leads = JSON.parse(fs.readFileSync(file, 'utf8')).filter(l => ids.includes(l.id));
  if (!name || !ids.length || leads.length !== ids.length) throw new Error('Usage: node send/mail.js leads.json out "Your Name" L0001 ...  (every id must be in the file)');
  const browser = await require('playwright').chromium.launch();
  fs.mkdirSync(out, {recursive: true});
  await Promise.all(leads.map(async l => {
    const page = await browser.newPage({viewport: {width: 390, height: 900}, deviceScaleFactor: 1.6, reducedMotion: 'reduce'}), file = path.resolve(out, l.id + '.jpg');
    await picture(page, l, file);
    fs.writeFileSync(path.join(out, l.id + '.json'), JSON.stringify({id: l.id, ...mail(l, {name}), picture: file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}, null, 1));
    await page.close();
  }));
  await browser.close();
  console.log(`${leads.length} emails ready in ${out}. Nothing was sent.`);
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
