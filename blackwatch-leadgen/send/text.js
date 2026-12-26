// Everything around a lead's message: the email with the picture of the sample, the reminder, the text for WhatsApp, the link
// to the live sample, and what an answer means. Used by send/mail.js and, published beside it as text.js, by the private page.
(m => { if (typeof module === 'object') module.exports = m; else globalThis.BW = m; })((() => {
  const FOOT = 'This is a business offer. I found your address in a public business listing or on your website. Reply "stop" and I will not write again.';
  const CALL = 'Can I show it to you in a 10 minute call this week?';
  const safe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sign = (name, address) => [name, 'BlackWatch Technologies, West Bengal, India', ...(address ? [address] : []), 'MSME registered, UDYAM-WB-02-0058922', '+91 89183 68960 | blackwatchtechnologies.in'].join('\n');
  const frame = parts => `<div style="font:15px/1.55 Arial,sans-serif;color:#202124;max-width:600px">${parts.join('')}<p style="margin:20px 0 0;font-size:12px;color:#5f6368">${safe(FOOT)}</p></div>`;
  const p = t => `<p style="margin:0 0 15px">${safe(t).replace(/\n/g, '<br>')}</p>`;

  /** The address of a lead's own live sample. On claude.ai a link may only end in letters, digits and hyphens. */
  function link(page, sample) {
    const q = new URLSearchParams(sample), code = c => [...new TextEncoder().encode(c)].map(b => 'Z' + b.toString(16).toUpperCase().padStart(2, '0')).join('');
    const plain = s => s.trim().replace(/\s+/g, ' ').replace(/Z(?=[0-9A-F]{2})|[^A-Za-z0-9 ]/gu, code).replace(/ /g, '-');
    return page + '#' + [plain(q.get('n')), [q.get('k'), q.get('v'), q.get('m'), q.get('o'), q.get('t') && 'c' + q.get('t').toLowerCase()].filter(Boolean).join('-'), ...(q.get('b') || '').split('~').filter(Boolean).map(plain)].join('--');
  }

  /** The third paragraph introduces the sample, so the picture and the link follow it. The law in the US asks for a postal address. */
  function mail(lead, {name, url = '', address = ''}) {
    if (lead.country === 'US' && !address) throw new Error('A postal address is needed to write to the US');
    const parts = lead.message.split('\n\n'), a = url && `href="${safe(url)}" style="color:#5a37d8;font-weight:bold"`;
    const image = '<img src="cid:att0" width="390" alt="First screen of your sample" style="display:block;width:390px;max-width:100%;height:auto;border:0;border-radius:14px">';
    const shown = `<p style="margin:0 0 15px">${url ? `<a ${a}>${image}</a><br><a ${a}>Open your sample and try it</a>` : image}<span style="display:block;margin-top:6px;font-size:12px;color:#5f6368">First screen of the sample. All numbers are examples.</span></p>`;
    return {
      to: lead.email, subject: lead.subject,
      body: [...parts.slice(0, 3), ...(url ? [`Open your sample and try it: ${url}`] : []), ...parts.slice(3), sign(name, address), FOOT].join('\n\n'),
      htmlBody: frame([...parts.slice(0, 3).map(p), shown, ...parts.slice(3).map(p), p(sign(name, address))]),
    };
  }

  /** One reminder, in the same conversation, a few days later. */
  function reminder(lead, {name, url = '', address = ''}) {
    const ask = `Did you get a chance to ${url ? 'try' : 'look at'} the sample I made for ${lead.name}?`, why = 'If this is not the right time, just say so and I will leave it there. If it could be useful, I can walk you through it in 10 minutes. Which day suits you?';
    return {
      to: lead.email, subject: 'Re: ' + lead.subject,
      body: ['Hello,', ask, ...(url ? [url] : []), why, sign(name, address), FOOT].join('\n\n'),
      htmlBody: frame([p('Hello,'), p(ask), ...(url ? [`<p style="margin:0 0 15px"><a href="${safe(url)}" style="color:#5a37d8;font-weight:bold">Open your sample and try it</a></p>`] : []), p(why), p(sign(name, address))]),
    };
  }

  /** WhatsApp is read on the move, so it gets the short version. */
  function chat(lead, {name, url}) {
    const parts = lead.message.split('\n\n');
    return [`Hello, I am ${name} from BlackWatch Technologies, West Bengal.`, parts[1], parts[2], `Open your sample and try it: ${url}`, parts[4].split(/(?<=\.) /).slice(0, 2).join(' '), CALL].join('\n\n');
  }

  /* ---------- Answers: the same rules as in Code.js, which a test makes sure of ---------- */
  const STOP = /\b(unsubscribe|remove (me|us|my|this)|stop (e?-?mail|sending|writing|contact|messag)\w*|(do ?n[o']?t|never) (e?-?mail|contact|message|write|disturb|send)\w*|take (me|us) off|this is spam|report(ed|ing)? (this |you |it )?(as|for) spam|harass\w*)\b|^\W*stop\W*$/i;
  const NO = /\bnot (interested|required|needed|necessary|looking|now)\b|\bno[,.!]? ?(thanks|thank you|thank u|need)\b|\b(do ?n[o']?t|does ?n[o']?t) (need|want|require)\b|\balready (have|has|got)\b|\b(nahi|nahin|nai|nehi) (chahiye|chaiye|chahie)\b|\b(zarurat|jarurat|zaroorat) (nahi|nahin)\b|\b(lagbe|dorkar|darkar|proyojon) (na|nei|nai)\b|^\W*no\W*$|नहीं चाहिए|(ज़रूरत|जरूरत) नहीं|লাগবে না|দরকার নেই|প্রয়োজন নেই/i;
  const WANTS = [
    /\b(go ahead|proceed|let'?s (start|do it|begin)|start (the )?work|want to (buy|start|order)|place (an )?order|advance payment|how (do|can) (i|we) pay|shuru (karo|kariye|kare|korun|koro))\b|शुरू कर|শুরু কর/i,
    /\b(call|ring|phone) (me|us|back)\b|\b(you )?can call\b|\bcall (at|on|tomorrow|today|anytime)\b|\b(meeting|meet|schedule|appointment|zoom|google meet|discuss|visit us|come to)\b|\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(\d{1,2}([:.]\d\d)? ?(am|pm))\b|\bbaat (kar|ho)\w*|\b(kotha|katha) (bol|bal)\w*|\bphone (karo|kariye|kare|korun|koro)\b|बात कर|फ़?ोन कर|কথা বল|ফোন কর/i,
    /\b(price|pricing|cost|costs|charge|charges|rate|rates|quote|quotation|budget|fees?|how much|discount|package|kitna|kitne|kitni|koto|kato|dam|daam)\b|कितन|कीमत|दाम|কত|দাম|খরচ/i,
    /\b(interested|interest|yes|sure|ok|okay|looks? (good|great|nice)|nice|like (it|this)|send (me |us )?(more |the )?(details?|info\w*|proposal|samples?|portfolio)|more (details?|info\w*)|tell me more|share|whats ?app|contact me|my (number|no\.?) is|haan|ha ji|achha|accha|bhalo)\b|हाँ|हां|अच्छा|হ্যাঁ|ভালো/i,
  ];
  const AUTO = /^(automatic|auto)[- ]?(reply|response)|out of (the )?office/i;
  /** Only what they typed, without the quoted conversation under it. */
  const newText = body => String(body).slice(0, 2e4).replace(/\r/g, '').split(/^\s*(?:On\b[\s\S]{0,300}?\bwrote:|-{2,}\s*(?:Original|Forwarded) [Mm]essage|From:\s.*@.*|.*(?:ने लिखा|লিখেছেন):)\s*$/m)[0].split('\n').filter(l => !/^\s*>/.test(l) && !/^\s*(sent|get) (from|outlook)\b/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  /** hot: wants to talk, buy or know the price. no: does not want it. other: a person has to read it. */
  function understand(body) {
    const no = STOP.test(body) || NO.test(body), rest = [STOP, NO].reduce((t, r) => t.replace(new RegExp(r.source, 'gi'), ' '), body), want = WANTS.findIndex(w => w.test(rest));
    return no ? want >= 0 && want < 3 ? 'other' : 'no' : want >= 0 ? 'hot' : 'other';
  }

  return {FOOT, sign, safe, link, mail, reminder, chat, newText, understand, STOP, NO, WANTS, AUTO};
})());
