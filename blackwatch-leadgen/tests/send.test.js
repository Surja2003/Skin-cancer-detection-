const {test} = require('node:test');
const assert = require('node:assert/strict');
const {order} = require('../prospects/qualify.js');
const {text, html} = require('../send/mail.js');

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
test('the picture follows the paragraph that introduces the sample', () => {
  const message = ['Hello,', 'Your website says "60+ Dealers" & more.', 'I made a working sample.', 'The same sample also shows the ERP.'].join('\n\n'), h = html(message, 'Asha <Roy>');
  assert.ok(h.indexOf('I made a working sample') < h.indexOf('cid:att0') && h.indexOf('cid:att0') < h.indexOf('The same sample also'));
  assert.match(h, /&quot;60\+ Dealers&quot; &amp; more/); assert.match(h, /Asha &lt;Roy&gt;/); assert.match(h, /All numbers are examples/);
  for (const t of [h.replace(/&quot;/g, '"'), text(message, 'Asha Roy')]) { assert.match(t, /Reply "stop" and I will not write again/); assert.match(t, /BlackWatch Technologies/); assert.doesNotMatch(t, /https?:|undefined/); }
});
