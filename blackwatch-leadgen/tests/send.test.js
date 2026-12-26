const {test} = require('node:test');
const assert = require('node:assert/strict');
const {order} = require('../prospects/qualify.js');
const T = require('../send/text.js');
const {split, packOf} = require('../page/parts.js');
const {google} = require('./google.js');

const lead = o => ({name: 'Example Hotels', type: 'hotel', state: 'Goa', country: 'IN', phone: '91', email: 'info@example.in', site: 'example.in', signs: [{id: 'addresses'}], towns: ['Puri', 'Digha'], count: 2, ...o});

test('companies nearby come first, foreign ones last, and trades take turns', () => {
  const list = order([lead({name: 'Far', country: 'US', state: 'Texas'}), lead({name: 'Goa A'}), lead({name: 'Near A', state: 'West Bengal'}), lead({name: 'Near B', state: 'West Bengal'}), lead({name: 'Near C', state: 'West Bengal', type: 'shop'})]);
  assert.deepEqual(list.map(l => l.name), ['Near A', 'Near C', 'Near B', 'Goa A', 'Far']);
  assert.deepEqual(list.map(l => l.id), ['L0001', 'L0002', 'L0003', 'L0004', 'L0005']);
});
test('companies with a board of directors and a CSR report wait until the end', () => assert.equal(order([lead({name: 'Big', state: 'West Bengal', big: true}), lead({name: 'Small'})])[0].name, 'Small'));
test('better proof counts more than a mere mention of branches', () => {
  assert.equal(order([lead({name: 'Mention', signs: [{id: 'branches'}], towns: ['Goa']}), lead({name: 'Three towns', towns: ['A', 'B', 'C']})])[0].name, 'Three towns');
});
const MESSAGE = ['Hello,', 'Your website says "60+ Dealers" & more.', 'I made a working sample.', 'The same sample also shows the ERP.', 'ERP setup starts at ₹14,999. You see a free demo. We have built more.', 'Can I show it to you in a 10 minute call this week? Reply with a time.'].join('\n\n');
const full = o => lead({subject: 'One ERP', message: MESSAGE, sample: 'n=Example+Hotels&k=hotel&b=Puri~Digha', ...o}), ME = {name: 'Asha <Roy>', url: 'https://example.org/a#Example-Hotels--hotel--Puri--Digha'};

test('the picture and the link follow the paragraph that introduces the sample', () => {
  const m = T.mail(full(), ME), h = m.htmlBody;
  for (const [a, b] of [['I made a working sample', 'cid:att0'], ['cid:att0', 'Open your sample'], ['Open your sample', 'The same sample also']]) assert.ok(h.indexOf(a) >= 0 && h.indexOf(a) < h.lastIndexOf(b), `${a} before ${b}`);
  assert.match(h, /&quot;60\+ Dealers&quot; &amp; more/); assert.match(h, /Asha &lt;Roy&gt;/); assert.match(h, /All numbers are examples/); assert.match(m.body, /try it: https:\/\/example\.org\/a#Example-Hotels--hotel--Puri--Digha\n/);
  assert.equal(m.to, 'info@example.in');
  for (const t of [h.replace(/&quot;/g, '"'), m.body, T.reminder(full(), ME).body]) { assert.match(t, /Reply "stop" and I will not write again/); assert.match(t, /BlackWatch Technologies/); assert.doesNotMatch(t, /undefined/); }
});
test('without a page for everyone there is no link, only the picture', () => { const m = T.mail(full(), {name: 'Asha Roy'}); assert.doesNotMatch(m.body + m.htmlBody, /https?:|undefined/); assert.match(m.htmlBody, /cid:att0/); });
test('nobody in the US gets an email without a postal address', () => {
  assert.throws(() => T.mail(full({country: 'US'}), ME), /postal address/);
  assert.match(T.mail(full({country: 'US'}), {...ME, address: '1 Station Road, Puri 752001, India'}).body, /1 Station Road, Puri 752001, India/);
});
test('WhatsApp gets the short text with the link and no email words', () => {
  const t = T.chat(full(), {...ME, name: 'Asha Roy'});
  assert.match(t, /^Hello, I am Asha Roy from BlackWatch/); assert.ok(t.includes(ME.url)); assert.ok(t.includes('₹14,999. You see a free demo.')); assert.doesNotMatch(t, /We have built|same sample also|"stop"|undefined/);
});
test('a link to the live sample holds only letters, digits and hyphens, and nothing gets lost', () => {
  assert.equal(T.link('X', 'n=Example+Hotels&k=hotel&b=Puri~Digha&r=B1'), 'X#Example-Hotels--hotel--Puri--Digha');
  assert.equal(T.link('X', "n=Seaview's+R%26B&k=shop&v=saas&m=12&o=GB&t=0B1B33&b=St.+Mary"), 'X#SeaviewZ27s-RZ26B--shop-saas-12-GB-c0b1b33--StZ2E-Mary');
  assert.equal(T.link('X', 'n=ZEBRA+Zoo&k=shop').split('#')[1], 'Z5AEBRA-Zoo--shop', 'a Z that looks like a code is written as one');
});
test('the page and the sheet read answers by the same rules', () => {
  const w = google({}), sheet = JSON.parse(w.run('JSON.stringify({STOP: STOP.source, NO: NO.source, WANTS: WANTS.map(x => x[1].source)})', []));
  assert.deepEqual({STOP: T.STOP.source, NO: T.NO.source, WANTS: T.WANTS.map(r => r.source)}, sheet);
  assert.deepEqual(['Call me tomorrow at 11', 'What is the price?', 'Not interested', 'stop', 'Forwarded to our manager', 'Not now, but what does it cost?', 'লাগবে না'].map(T.understand), ['hot', 'hot', 'no', 'no', 'other', 'other', 'no']);
  assert.equal(T.newText('Yes, call me\n\nOn Mon, 28 Dec 2026 at 10:00, Asha <a@example.in> wrote:\n> Hello'), 'Yes, call me');
});
test('the leads are split without losing one or passing the size of a document', () => {
  const many = Array.from({length: 500}, (_, i) => full({id: 'L' + i, name: 'Example হোটেল ' + i})), parts = split(many, 60000);
  assert.deepEqual(parts.flatMap(x => x.list), many); assert.ok(parts.length > 3 && parts.every(x => Buffer.byteLength(JSON.stringify(x)) <= 60000));
  assert.deepEqual(['L0001', 'L0010', 'L0011', 'L0341', 'L1600'].map(packOf), ['000', '000', '001', '034', '159']);
});
