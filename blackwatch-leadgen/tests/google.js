// A stand-in for the Google services Code.js uses, so the real script can run on a laptop with nobody contacted.
// It copies the behaviour that matters: sheets that turn text into numbers and formulas, Gmail threads, a clock.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function google({now = '2026-12-28T05:30:00Z', fetch, prompts = [], me = 'studio@gmail.com'} = {}) {
  const clock = {now: Date.parse(now)};
  const world = {clock, mail: [], alerts: [], said: [], fetched: [], triggers: [], props: {}, sheets: [], labels: {}, sleeps: 0, answer: 'YES', crashAfterSend: false};

  /* ---- Sheets ---- */
  const store = v => {
    if (typeof v !== 'string') return v;
    if (v.startsWith("'")) return v.slice(1);
    if (/^[=+-]/.test(v)) return {formula: v};
    return /^\d+(\.\d+)?$/.test(v) || /^\d+e\d+$/i.test(v) ? Number(v) : v;
  };
  const show = v => v === undefined || v === null ? '' : v.formula ? '#FORMULA ' + v.formula : v;
  class Range {
    constructor(sheet, r, c, h = 1, w = 1) { Object.assign(this, {sheet, r, c, h, w}); if (!(r > 0 && c > 0 && h > 0 && w > 0)) throw new Error(`Bad range ${r},${c},${h},${w}`); }
    getValues() { return Array.from({length: this.h}, (_, i) => Array.from({length: this.w}, (_, j) => show((this.sheet.cells[this.r - 1 + i] || [])[this.c - 1 + j]))); }
    getValue() { return this.getValues()[0][0]; }
    setValues(rows) {
      if (rows.length !== this.h || rows.some(r => r.length !== this.w)) throw new Error('The number of rows or columns in the data does not match the range');
      rows.forEach((row, i) => row.forEach((v, j) => { const y = this.r - 1 + i; (this.sheet.cells[y] = this.sheet.cells[y] || [])[this.c - 1 + j] = store(v); }));
      return this;
    }
    setValue(v) { return this.setValues([[v]]); }
    getRow() { return this.r; }
    createTextFinder(text) {
      const values = this.getValues(), first = this.r, sheet = this.sheet, col = this.c;
      return {matchEntireCell() { return this; }, findNext: () => { const i = values.findIndex(r => String(r[0]) === text); return i < 0 ? null : new Range(sheet, first + i, col); }};
    }
  }
  for (const m of ['setFontWeight', 'setBackground', 'setFontColor', 'setDataValidation']) Range.prototype[m] = function () { return this; };
  class Sheet {
    constructor(name) { this.name = name; this.cells = []; }
    getRange(r, c, h, w) { return typeof r === 'string' ? new Range(this, 1, 1) : new Range(this, r, c, h, w); }
    getLastRow() { let n = this.cells.length; while (n && !(this.cells[n - 1] || []).some(v => show(v) !== '')) n--; return n; }
    getLastColumn() { return Math.max(0, ...this.cells.map(r => (r || []).length)); }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    appendRow(row) { this.cells[this.getLastRow()] = row.map(store); return this; }
    deleteRows(at, n) { this.cells.splice(at - 1, n); }
    setName(n) { this.name = n; return this; }
    rows() { const [head, ...rest] = this.getDataRange().getValues(); return rest.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))); }
  }
  for (const m of ['setFrozenRows', 'setFrozenColumns', 'setColumnWidth', 'setConditionalFormatRules']) Sheet.prototype[m] = function () { return this; };
  world.sheet = name => world.sheets.find(s => s.name === name);
  const book = {
    getSheetByName: n => world.sheet(n) || null, getSheets: () => world.sheets, setActiveSheet() {},
    insertSheet(n, at = world.sheets.length) { if (world.sheet(n)) throw new Error('Sheet exists'); const s = new Sheet(n); world.sheets.splice(at, 0, s); return s; },
  };
  const builder = () => new Proxy({}, {get: (_, k) => k === 'build' ? () => ({}) : function () { return builder(); }});
  const ui = {
    Button: {YES: 'YES', NO: 'NO', OK: 'OK', CANCEL: 'CANCEL'}, ButtonSet: {YES_NO: 1, OK_CANCEL: 2},
    alert: (...a) => { world.said.push(a.join(' | ')); return world.answer; }, prompt: () => { const t = prompts.shift(); return {getSelectedButton: () => t === undefined ? 'CANCEL' : 'OK', getResponseText: () => t}; }, createMenu: () => builder(),
  };

  /* ---- Gmail ---- */
  const id = () => crypto.randomBytes(8).toString('hex');
  const decodeWord = s => s.replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b) => Buffer.from(b, 'base64').toString());
  const threadMail = t => world.mail.filter(m => m.threadId === t).sort((a, b) => a.date - b.date);
  const thread = t => threadMail(t).length ? {
    getId: () => t, getMessages: () => threadMail(t).map(message), getLastMessageDate: () => new Dated(threadMail(t).at(-1).date), addLabel(l) { (world.labels[t] = world.labels[t] || new Set()).add(l.name); return this; },
  } : null;
  const message = m => ({
    getId: () => m.id, getFrom: () => m.from, getSubject: () => m.subject, getPlainBody: () => m.body, getDate: () => new Dated(m.date), getThread: () => thread(m.threadId),
    getHeader: h => (Object.entries(m.headers || {}).find(([k]) => k.toLowerCase() === h.toLowerCase()) || [])[1] || '',
  });
  /** Puts a message from outside into the mailbox. */
  world.receive = ({from, subject = 'Re: hello', body = '', headers = {}, threadId = id(), spam = false}) => { const m = {id: id(), threadId, from, to: me, subject, body, headers, date: clock.now, spam}; world.mail.push(m); return m; };
  world.sent = () => world.mail.filter(m => m.mine);
  const send = ({raw, threadId}) => {
    const mime = Buffer.from(raw, 'base64url').toString(), split = mime.indexOf('\r\n\r\n'), headers = {};
    for (const line of mime.slice(0, split).split(/\r\n(?! )/)) headers[line.slice(0, line.indexOf(':'))] = decodeWord(line.slice(line.indexOf(':') + 2));
    const mark = headers['Content-Type'].match(/boundary="([^"]+)"/)[1];
    const parts = mime.slice(split).split('--' + mark).slice(1, -1).map(p => Buffer.from(p.split('\r\n\r\n')[1], 'base64').toString());
    const m = {id: id(), threadId: threadId || id(), from: headers.From, to: headers.To, subject: headers.Subject, body: parts[0], html: parts[1], headers: {...headers, 'Message-ID': `<${id()}@mail.gmail.com>`}, date: clock.now, mine: true, mime};
    if (threadId && !threadMail(threadId).length) throw new Error('Requested entity was not found.');
    if (world.refuse && m.to === world.refuse) throw new Error('Invalid To header');
    world.mail.push(m);
    if (world.crashAfterSend) { world.crashAfterSend = false; throw new Error('Exceeded maximum execution time'); }
    return {id: m.id, threadId: m.threadId};
  };
  const list = (who, {q, maxResults, pageToken = 0}) => {
    const after = Number(q.match(/after:(\d+)/)[1]) * 1000, found = world.mail.filter(m => !m.mine && m.date > after).sort((a, b) => b.date - a.date);
    return {messages: found.slice(pageToken, pageToken + maxResults).map(m => ({id: m.id, threadId: m.threadId})), ...(found.length > pageToken + maxResults && {nextPageToken: pageToken + maxResults})};
  };

  /* ---- Utilities ---- */
  class Dated extends Date { constructor(...a) { a.length ? super(...a) : super(clock.now); } static now() { return clock.now; } }
  const formatDate = (d, tz, f) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short'}).formatToParts(d).map(x => [x.type, x.value]));
    return {H: String(+p.hour), u: String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1), 'yyyy-MM-dd': `${p.year}-${p.month}-${p.day}`}[f];
  };
  const response = ({code = 200, body = '', headers = {}}) => ({getResponseCode: () => code, getContentText: () => typeof body === 'string' ? body : JSON.stringify(body), getAllHeaders: () => headers});

  const context = vm.createContext({
    Date: Dated, console,
    SpreadsheetApp: {getActive: () => book, getUi: () => ui, flush() {}, newDataValidation: builder, newConditionalFormatRule: builder},
    PropertiesService: {getScriptProperties: () => ({
      getProperty: k => k in world.props ? world.props[k] : null, deleteProperty: k => delete world.props[k], setProperties(o) { Object.entries(o).forEach(([k, v]) => this.setProperty(k, v)); },
      setProperty(k, v) { if (typeof v !== 'string') throw new Error(`Property ${k} is not text`); if (v.length > 9000) throw new Error('Argument too large'); world.props[k] = v; },
    })},
    LockService: {getScriptLock: () => ({tryLock: () => !world.busy, releaseLock() {}})},
    Utilities: {
      Charset: {UTF_8: 'utf8'}, DigestAlgorithm: {MD5: 'md5'}, formatDate, getUuid: () => crypto.randomUUID(), sleep: ms => { clock.now += ms; world.sleeps += ms; },
      base64Encode: s => Buffer.from(s).toString('base64'), base64EncodeWebSafe: s => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'), computeDigest: (a, s) => Array.from(new Int8Array(crypto.createHash(a).update(s).digest())),
    },
    UrlFetchApp: {fetch: (url, o = {}) => { world.fetched.push(url); const r = fetch(url, o); clock.now += r.ms || 200; if (r.error) throw new Error(`${r.error}: ${url}`); return response(r); }},
    GmailApp: {
      search: q => { const to = q.match(/^in:sent to:(\S+)$/)[1]; return world.mail.filter(m => m.mine && m.to === to).map(m => thread(m.threadId)); },
      getMessageById: i => message(world.mail.find(m => m.id === i)), getThreadById: thread, getUserLabelByName: n => world.hasLabel === n ? {name: n} : null, createLabel: n => { world.hasLabel = n; return {name: n}; },
    },
    Gmail: {Users: {getProfile: () => ({emailAddress: me}), Messages: {send, list}}},
    MailApp: {sendEmail: (to, subject, body) => world.alerts.push({to, subject, body})},
    ScriptApp: {
      getProjectTriggers: () => world.triggers.slice(), deleteTrigger: t => world.triggers.splice(world.triggers.indexOf(t), 1),
      newTrigger: f => ({timeBased: () => ({everyHours: n => ({create: () => world.triggers.push({f, every: n * 60})}), everyMinutes: n => ({create: () => world.triggers.push({f, every: n})})})}),
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.js'), 'utf8'), context, {filename: 'Code.js'});
  /** Calls one of the script's own functions, as the menu or a trigger would. */
  world.run = (code, args) => { context.args = args; return vm.runInContext(code, context); };
  world.addSheet = (name, rows) => { const s = new Sheet(name); s.cells = rows.map(r => r.map(store)); world.sheets.push(s); return s; };
  world.set = (name, value) => { const s = world.sheet('Settings'); s.cells.find(r => r[0] === name)[1] = value; };
  /** Lets time pass and fires the triggers the script installed, exactly as Google would. */
  world.pass = hours => { for (let end = clock.now + hours * 3600e3, t = Math.ceil(clock.now / 9e5) * 9e5; t <= end; t += 9e5) { clock.now = Math.max(clock.now, t); for (const g of world.triggers.slice()) if (Math.round(t / 6e4) % g.every === 0) world.run(g.f + '()'); } };
  return world;
}

module.exports = {google};
