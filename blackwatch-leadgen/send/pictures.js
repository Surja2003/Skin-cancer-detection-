// Takes a picture of the sample of every lead, with the company's name on it, for the emails.
//   node send/pictures.js page/leads.json page/pic [L0001 L0002 ...]
// Pictures that exist already are left alone, so it can be stopped and started again. Sends nothing.
const fs = require('fs'), path = require('path');

const DEMO = 'file://' + path.resolve(__dirname, '../demo/demo.html'), SIZE = {width: 390, height: 640};

/** One picture. The first line of the sample has to carry the company's name, else something is wrong. */
async function picture(page, lead, file) {
  const problems = [], listen = e => problems.push(e.message);
  page.on('pageerror', listen);
  try {
    await page.goto(`${DEMO}?${lead.sample}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.querySelectorAll('.sign')].every(s => s.firstChild) && document.querySelector('h1'), null, {timeout: 8000});
    await page.waitForTimeout(250);
    const title = await page.innerText('h1');
    if (problems.length || !title.includes(lead.name.replace(/\s+/g, ' ').trim().slice(0, 20))) throw new Error(`The sample did not open: ${problems[0] || title}`);
    await page.screenshot({path: file, type: 'jpeg', quality: 72, clip: {x: 0, y: 0, ...SIZE}});
  } finally { page.off('pageerror', listen); }
}

async function main([file, out, ...ids]) {
  if (!out) throw new Error('Usage: node send/pictures.js page/leads.json page/pic [L0001 ...]');
  fs.mkdirSync(out, {recursive: true});
  const left = JSON.parse(fs.readFileSync(file, 'utf8')).filter(l => (!ids.length || ids.includes(l.id)) && !fs.existsSync(path.join(out, l.id + '.jpg'))), total = left.length, failed = [];
  const browser = await require('playwright').chromium.launch();
  let done = 0;
  await Promise.all(Array.from({length: Math.min(4, total)}, async () => {
    const page = await browser.newPage({viewport: {width: SIZE.width, height: 900}, deviceScaleFactor: 1.6, reducedMotion: 'reduce'});
    for (let l; (l = left.shift());) {
      try { await picture(page, l, path.join(out, l.id + '.jpg')); } catch (e) { failed.push(`${l.id} ${l.name}: ${e.message.split('\n')[0]}`); }
      if (++done % 100 === 0) console.log(`${done} of ${total}`);
    }
  }));
  await browser.close();
  console.log(`${total - failed.length} pictures in ${out}${failed.length ? `, ${failed.length} failed:\n` + failed.join('\n') : ''}`);
  if (failed.length) process.exitCode = 1;
}

module.exports = {picture, SIZE};
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
