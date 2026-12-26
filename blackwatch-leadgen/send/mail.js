// Builds emails that are ready to send: the text, the same as HTML, and a picture of the sample with the company's
// name on it, so no web page is needed. Sends nothing.
//   node send/mail.js leads.json out "Your Name" L0001 L0002 ...
// Writes out/<id>.jpg and out/<id>.json with {to, subject, body, htmlBody, picture, sha256}.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DEMO = 'file://' + path.resolve(__dirname, '../demo/demo.html');
const FOOT = 'This is a business offer. I found your address in a public business listing or on your website. Reply "stop" and I will not write again.';
const sign = name => [name, 'BlackWatch Technologies, West Bengal, India', 'MSME registered, UDYAM-WB-02-0058922', '+91 89183 68960 | blackwatchtechnologies.in'].join('\n');
const text = (message, name) => [message, sign(name), FOOT].join('\n\n');
const safe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The third paragraph introduces the sample, so the picture follows it. */
function html(message, name) {
  const p = t => `<p style="margin:0 0 15px">${safe(t).replace(/\n/g, '<br>')}</p>`, parts = message.split('\n\n').map(p);
  parts.splice(3, 0, '<p style="margin:0 0 15px"><img src="cid:att0" width="390" alt="First screen of your sample" style="display:block;width:390px;max-width:100%;height:auto;border-radius:14px"><span style="display:block;margin-top:6px;font-size:12px;color:#5f6368">First screen of the sample. All numbers are examples.</span></p>');
  return `<div style="font:15px/1.55 Arial,sans-serif;color:#202124;max-width:600px">${parts.join('')}${p(sign(name))}<p style="margin:20px 0 0;font-size:12px;color:#5f6368">${safe(FOOT)}</p></div>`;
}

async function main([file, out, name, ...ids]) {
  const leads = JSON.parse(fs.readFileSync(file, 'utf8')).filter(l => ids.includes(l.id));
  if (!name || !ids.length || leads.length !== ids.length) throw new Error('Usage: node send/mail.js leads.json out "Your Name" L0001 ...  (every id must be in the file)');
  const browser = await require('playwright').chromium.launch();
  fs.mkdirSync(out, {recursive: true});
  await Promise.all(leads.map(async l => {
    const page = await browser.newPage({viewport: {width: 390, height: 900}, deviceScaleFactor: 2}), problems = [];
    page.on('pageerror', e => problems.push(e.message));
    await page.goto(`${DEMO}?${l.sample}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    if (problems.length || !(await page.innerText('h1')).includes(l.name.slice(0, 20))) throw new Error(`The sample of ${l.name} did not open: ${problems}`);
    const picture = path.resolve(out, l.id + '.jpg');
    await page.screenshot({path: picture, type: 'jpeg', quality: 80, clip: {x: 0, y: 0, width: 390, height: 720}});
    fs.writeFileSync(path.join(out, l.id + '.json'), JSON.stringify({id: l.id, to: l.email, subject: l.subject, body: text(l.message, name), htmlBody: html(l.message, name), picture, sha256: crypto.createHash('sha256').update(fs.readFileSync(picture)).digest('hex')}, null, 1));
    await page.close();
  }));
  await browser.close();
  console.log(`${leads.length} emails ready in ${out}. Nothing was sent.`);
}

module.exports = {text, html};
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
