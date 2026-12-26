// Films the sample being used, with a company's name on it: a half-minute MP4 to send on WhatsApp or by email.
//   node send/video.js "n=Your Business&k=shop&b=Kolkata~Howrah~Siliguri" out.mp4     one film
//   node send/video.js leads.json outdir L0001 L0002 ...                              one film for each of these leads
// "n=..." is the "sample" of a lead, or the same words for a company that is not on the list
// (n name, k kind of business, b places, m how many; see demo/demo.html). Needs ffmpeg. Sends nothing.
const fs = require('fs'), os = require('os'), path = require('path'), {promisify} = require('util'), run = promisify(require('child_process').execFile);

const DEMO = 'file://' + path.resolve(__dirname, '../demo/demo.html'), W = 390, H = 700, TOP = 74, FPS = 25;
/* A band above the page says what happens, and a dot shows where the finger is. */
const EXTRA = `body{padding-top:${TOP}px!important}.frame{top:${TOP}px!important}
  #say,#dot{pointer-events:none;position:fixed}
  #say{inset:0 0 auto;height:${TOP}px;z-index:99;background:#14121d;color:#fff;font:700 21px/1.2 Figtree,Arial,sans-serif;display:grid;place-content:center;text-align:center;padding:0 16px}
  #dot{z-index:100;width:46px;height:46px;margin:-23px;border-radius:50%;background:#ffcf4a70;border:3px solid #fff;box-shadow:0 2px 12px #0008}
  #end{position:fixed;inset:0;z-index:101;background:#14121d;color:#fff;display:grid;place-content:center;text-align:center;font:500 20px/1.5 Figtree,Arial,sans-serif;gap:6px}
  #end b{font-size:33px;line-height:1.15;display:block;margin-bottom:12px}#end i{font-style:normal;color:#ffcf4a;font-weight:700;font-size:25px}#end small{color:#b9b3cf;font-size:15px;margin-top:16px}`;
const END = '<b>BlackWatch<br>Technologies</b><span>ERP, school ERP,<br>data pipelines and SaaS</span><i>+91 89183 68960</i><span>blackwatchtechnologies.in</span><small>All numbers in this video are examples.</small>';

/** What is shown, for each of the four samples. */
const STORY = {
  async erp({say, tap, show, wait, away, page}) {
    const word = (await page.locator('h2', {hasText: /^Stock in every/}).innerText()).replace('Stock in every ', '');
    await say('One screen for the whole business'); await wait(2.6); await tap('.shop:nth-of-type(2)', .9);
    await say(`Make a bill in any ${word}`); await show('h2', /^New bill/); await tap('#goods button:not(:has(.low)) >> nth=1', .6); await tap('#goods button:not(:has(.low)) >> nth=2', .7);
    await show('.bill'); await wait(1.6); await tap('#save', 1.9);
    await say(`Stock of every ${word} on one screen`); await away(); await show('h2', /^Stock in every/); await wait(2.4);
    if (await page.locator('#move').count()) { await say('It warns when stock runs low'); await wait(1); await tap('#move', 2.2); }
    await say('One tap reminds who still has to pay'); await away(); await show('h2', /^Money to collect/); await wait(1); await tap('#dues button:not([disabled])', 2);
    await say('The owner gets this every night'); await away(); await show('h2', /^What the owner gets/); await wait(4.2);
  },
  async school({say, tap, show, wait, away}) {
    await say('One screen for the whole institute'); await wait(2.6); await tap('.shop:nth-of-type(2)', .9);
    await say('Tap who is absent'); await show('#where'); await wait(.8); await tap('#kids [aria-pressed=true]', 1);
    await say('The parent gets a message at once'); await away(); await show('#absent', null, 250); await wait(2.6);
    await say('One tap reminds who still owes fees'); await show('h2', /^Fees due/); await wait(1); await tap('#dues button:not([disabled])', 2);
    await say('The owner gets this every evening'); await away(); await show('h2', /^What the owner gets/); await wait(4);
    await say('Report cards come out ready to print'); await show('h2', /^Report cards/); await wait(2.8);
  },
  async pipeline({say, tap, show, wait, away}) {
    await say('Every source in one report'); await wait(3);
    await say('Today these live in different places'); await show('h2', /^Where your data/); await wait(2.6);
    await say('Collected and cleaned every night'); await show('.tank'); await wait(1.2); await tap('#run', 2.2);
    await say('What you can ask in the morning'); await away(); await show('h2', /^What you can ask/); await wait(4.6);
    await say('This is on your phone every morning'); await show('#report', null, 190); await wait(4.4);
  },
  async saas({say, tap, show, wait, away, page, scroll}) {
    const word = (await page.locator('.hint', {hasText: /^Tap a /}).innerText()).replace(/^Tap a (.+) to see their screen\.$/, '$1');
    await say('A platform of your own'); await wait(2.8);
    await say('You see all of them'); await show('h2', /^Your side/); await wait(1.4); await tap('#who li >> nth=1', 1.2);
    await say(`What one ${word} sees`); await away(); await show('.device'); await wait(1.6); await tap('[data-q="1"][data-d="1"]', .5); await tap('[data-q="1"][data-d="1"]', .7); await tap('#order', 1.9);
    await say('The order reaches you at once'); await away(); await show('h2', /^Orders/); await wait(1.2); await tap('[data-ok]', 2.2);
    await say('Add a new login in seconds'); await away(); await show('#add', null, 260); await page.fill('#new', `New ${word}`); await wait(.8); await tap('#add button', 2.2);
    await say('Every login in one place'); await away(); await scroll(0); await wait(2.4);
  },
};

async function film(browser, sample, out) {
  const page = await browser.newPage({viewport: {width: W, height: H + TOP}, deviceScaleFactor: 2, reducedMotion: 'reduce'}), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-')), list = [], problems = [];
  try {
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => problems.push(e.message));
    await page.goto(`${DEMO}?${sample}`);
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({content: EXTRA});
    await page.evaluate(() => { for (const id of ['say', 'dot']) { const e = document.createElement('div'); e.id = id; document.body.append(e); } });
    const below = [W / 2, H + TOP + 60], ease = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    let at = below, y = 0;
    const wait = async seconds => { const file = path.join(dir, `${list.length}.jpg`); await page.screenshot({path: file, type: 'jpeg', quality: 92}); list.push([file, seconds]); };
    const dot = ([x, v], s = 1) => page.evaluate(([a, b, c]) => { Object.assign(document.querySelector('#dot').style, {left: a + 'px', top: b + 'px', transform: `scale(${c})`}); }, [x, v, s]);
    /* The film runs faster than the page's own clock, so a message goes away with its scene, not after four seconds. */
    const say = text => page.evaluate(t => { document.querySelector('#say').textContent = t; document.querySelector('#toast').classList.remove('on'); }, text);
    const scroll = async to => {
      const from = y, max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      y = Math.max(0, Math.min(max, to));
      for (let i = 1; i <= 14 && y !== from; i++) { await page.evaluate(v => scrollTo({top: v, behavior: 'instant'}), from + (y - from) * ease(i / 14)); await wait(1 / FPS); }
    };
    const show = async (sel, text, room = 78) => scroll(await page.locator(sel, text ? {hasText: text} : {}).first().evaluate(e => e.getBoundingClientRect().top + scrollY) - TOP - room);
    const tap = async (sel, seconds) => {
      const thing = page.locator(sel).first(), b = await thing.boundingBox(), to = [b.x + b.width / 2, b.y + b.height / 2], from = at;
      for (let i = 1; i <= 8; i++) { await dot([from[0] + (to[0] - from[0]) * ease(i / 8), from[1] + (to[1] - from[1]) * ease(i / 8)]); await wait(1 / FPS); }
      await dot(to, .72); await wait(.12);
      await thing.click(); at = to;
      await dot(to); await wait(seconds);
      y = await page.evaluate(() => scrollY);
    };
    const away = async () => { at = below; await dot(at); };
    await away();
    const view = await page.evaluate(() => document.querySelector('#kids') ? 'school' : document.querySelector('#tabs [aria-selected=true]').dataset.v);
    await STORY[view]({say, tap, show, wait, away, page, scroll});
    await page.evaluate(html => { const e = document.createElement('div'); e.id = 'end'; e.innerHTML = html; document.body.append(e); }, END);
    await wait(3.4);
    if (problems.length) throw new Error('The sample reported an error: ' + problems[0]);
    const names = path.join(dir, 'list.txt');
    fs.writeFileSync(names, list.map(([f, s]) => `file '${f}'\nduration ${s.toFixed(3)}`).join('\n') + `\nfile '${list.at(-1)[0]}'\n`);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', names, '-vf', `fps=${FPS},format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-threads', '2', '-movflags', '+faststart', out]);
    return {file: out, seconds: Math.round(list.reduce((t, x) => t + x[1], 0)), megabytes: +(fs.statSync(out).size / 1e6).toFixed(2)};
  } finally { await page.close(); fs.rmSync(dir, {recursive: true, force: true}); }
}

async function main([what, out, ...ids]) {
  if (!what || !out) throw new Error('Usage: node send/video.js "n=Your Business&k=shop&b=Kolkata~Howrah" out.mp4   or   node send/video.js leads.json outdir L0001 ...');
  const many = what.endsWith('.json'), leads = many ? JSON.parse(fs.readFileSync(what, 'utf8')).filter(l => ids.includes(l.id)) : [];
  if (many && leads.length !== ids.length) throw new Error('Every id must be in ' + what);
  const jobs = many ? leads.map(l => [l.sample, path.join(out, l.id + '.mp4')]) : [[what, out]], failed = [];
  if (many) fs.mkdirSync(out, {recursive: true});
  const browser = await require('playwright').chromium.launch(), total = jobs.length;
  await Promise.all(Array.from({length: Math.min(3, total)}, async () => { for (let j; (j = jobs.shift());) try { const r = await film(browser, ...j); console.log(r.file, r.seconds + ' s', r.megabytes + ' MB'); } catch (e) { failed.push(j[1]); console.error(j[1], e.message.split('\n')[0]); } }));
  await browser.close();
  if (failed.length) throw new Error(`${failed.length} of ${total} films were not made: ${failed.join(', ')}`);
}

module.exports = {STORY};
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
