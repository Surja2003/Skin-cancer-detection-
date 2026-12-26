# BlackWatch lead automation

Finds companies that have outgrown registers and Excel, reads on their own website what they need, prepares a working sample with their name on it, emails it, watches for replies, and alerts you when someone wants a meeting, a price or to buy.

| What their website shows | What is offered | From |
|---|---|---|
| Addresses in several towns, "Our Branches" or "Unit II" | ERP setup | ₹14,999 |
| The same at a school or an institute | School ERP | ₹19,999 |
| "60+ Dealers", "Become a dealer", or five or more branches | SaaS platform with a login for each of them | ₹49,999 |
| An online shop next to branches, or Google Forms | Data pipeline with dashboards | ₹14,999 |

Prices are the ones on the BlackWatch website, and are only mentioned to companies in India.

No website is needed or changed. The email carries a picture of the sample and a link to try it.

There are two ways to run it:

1. **The leads page.** One tap on a company sends the email from your own Gmail, or opens a WhatsApp chat with the message and the link to their sample already written. Another button sends the next ten emails. The page finds the answers in Gmail by itself.
2. **A Google Sheet sends by itself.** Free and independent of Claude, but you set it up once. The steps are below.

| File | What it is |
|---|---|
| `prospects/build_prospects.py` | Finds companies: writes `blackwatch-prospects.csv`. |
| `prospects/qualify.js` | Reads the website of each one and keeps the real leads: writes `leads.json` with contact details, proof, offer and message, the best chances first. |
| `page/index.html` | The leads page (in Bengali): every lead with its demo, the buttons that send, and who answered. Kept private on claude.ai. |
| `page/parts.js` | Makes the files that the page needs. |
| `send/text.js` | The email, the reminder, the WhatsApp text, the link to a sample, and what an answer means. |
| `send/pictures.js` | Takes a picture of the sample of every lead for the emails. |
| `send/mail.js` | Builds single emails as files. Sends nothing. |
| `send/video.js` | Films the sample with a company's name on it, half a minute long, for WhatsApp. |
| `demo/demo.html` | The sample: an ERP, a data pipeline and a SaaS platform that can be tried out. One page serves every company. |
| `Code.js` | The rules for what counts as proof, the messages, and the Google Sheet automation. |

Lists of companies and leads are not in this repository, because they hold real contact details.

## The leads page

```
python prospects/build_prospects.py                                    # about four minutes
node prospects/qualify.js blackwatch-prospects.csv page/leads.json 70  # about fifteen minutes for 9,500 companies
node send/pictures.js page/leads.json page/pic                         # about five minutes for 1,600 leads
node page/parts.js page/leads.json page/pic out                        # out/site is the page, out/parts its data
```

It takes two artifacts on claude.ai:

- **The sample** (`demo/demo.html` as `index.html`), shared with everyone who has the link. It knows no company. The name, the trade and the towns come from the link, for example `#Rangoli-Preschool--school-saas-5--Surat--Ahmedabad`.
- **The leads page** (`out/site`), which stays private. It declares `db` with every path readable and writable by the owner only, `downloads`, and the Gmail connector with `send_message`, `create_draft`, `search_threads` and `get_thread`. The files of `out/parts` go into its database as `leads/index`, `leads/p01` and so on. They are never published beside the page, because a file there is open to everyone who gets the link.

The document `state/now` holds the rest: `me` (name and address of the sender), `demo` (link to the sample), `open` (the sample is shared), `address` (postal address, for the US), and by lead id `sent`, `via`, `thread`, `remind`, `replies` and `skip`.

What the page takes care of:

- An email can be stopped for four seconds after the tap.
- Nobody gets a first email twice, and someone you already exchanged emails with only gets one if you insist.
- 30 emails a day at most, four to eight seconds apart. More could get a private Gmail account locked.
- No email to the US without your postal address in it, as the law there demands.
- If an answer from Gmail gets lost on the way, the page looks into *Sent* before anyone can press again.
- After four days without an answer the button offers one reminder, in the same conversation, and never a second one.
- WhatsApp opens with the text written, and you press send yourself. Sending to strangers automatically is against WhatsApp's rules.

## With a Google Sheet

**1. Choose the Gmail account that will send.** Do not use technologiesblackwatch@gmail.com. Google advises against writing to people who did not sign up, and it can block an account when too many people mark its mail as spam. You do not want to lose your main address that way. The best choice is a Google Workspace mailbox on blackwatchtechnologies.in (the domain has no mailbox today). A separate Gmail account that has been in normal use for a few weeks also works.

**2. Make the sheet.** Sign in to Google Drive with the sending account. Upload `blackwatch-prospects.csv` and open it with Google Sheets.

**3. Add the script.** In the sheet choose Extensions, then Apps Script. Delete what is there, paste all of `Code.js` and save. Next to *Services* on the left press **+**, pick *Gmail API* and press *Add*. Go back to the sheet and reload it. A **BlackWatch** menu appears.

**4. Choose BlackWatch, then "1. Set up this sheet".** Google asks for permission and says it has not verified the app. That is normal for a script you added yourself: choose *Advanced*, then *Go to ... (unsafe)*, then *Allow*. If nothing happens after that, choose the menu item again.

**5. Fill in the yellow cells** on the Settings tab: your name, a postal address, and the email address for alerts.

**6. Choose "2. Prepare 10 messages to look at".** Nothing is sent. Read them on the Leads tab.

**7. Choose "3. Send me one as a test"** and look at it on your phone.

**8. Choose "4. Go live".** It checks everything once more and asks before it starts. From then on it runs by itself.

Three extras:
- **A link to the sample.** If you ever publish `demo/demo.html` somewhere, put its address next to *Demo page* on the Settings tab. Every message then links to it.
- **Get alerts on Telegram** sends the alerts to your phone as well.
- **Let Claude help write and read** adds a more personal first paragraph and suggests answers to replies. It needs an API key from platform.claude.com, which is billed per use. Everything works without it.

## Living with it

You get an alert when somebody answers, with their words, their phone number, a WhatsApp link and the sample they saw. Only a plain "no" or "stop" is filed away without an alert. Once you answer in the thread yourself, the alerts for it stop.

The Leads tab is your client list:

| Status | Meaning |
|---|---|
| Ready | Written, waiting for the company's working hours. Change it to `Skip` to leave someone out. |
| Sent, Followed up | Waiting for an answer. There is one follow-up after four days, then no more. |
| **INTERESTED** | Wants to talk, asks for a price, or wants to start. Call them. |
| Replied | Answered something else. Read it. |
| Not interested, No reply, Bounced | Closed. They are never written to again. |

To stop from your phone, change *Mode* on the Settings tab to `PAUSED`.

**What to expect.** The first list of 9,481 companies gave 1,600 leads, 1,134 of them in India. The sheet sends up to 25 emails a day, follow-ups included, so about 13 new companies hear from you each day and the list lasts four to five months. With the leads page you set the pace. Published averages for replies to cold email run from [0.5%](https://belkins.io/blog/cold-email-response-rates) to [3.4%](https://instantly.ai/cold-email-benchmark-report-2026) of the companies written to, which would be roughly 2 to 12 replies a month. Not every reply is a client. Your own numbers are on the Results tab.

## Rules it follows

- **It only repeats what a company says about itself.** The message quotes their website ("60+ Dealers") or names the towns of the addresses printed there. For the first list, 70 leads were compared with their website by hand: 67 were right, two websites did not open, and one was wrong (delivery areas taken for addresses), which is fixed.
- **Public listings are not proof.** They only suggest where to look. For about half of the companies we checked, their own website did not confirm the "branches" that listings show. Many belong to someone else with the same name.
- **Companies that already have a system are left alone:** those with a dealer, parent or customer login, an ERP address of their own or well-known school software. So are companies on the stock exchange, international ones, and anyone who asks for no offers.
- **It only writes where a first email is allowed:** India, the US, Australia, New Zealand, Singapore, and registered companies in the UK. The EU, Canada, the UAE and South Africa need consent first, so businesses there are never contacted. This is a careful reading of the rules, not legal advice.
- **India's rules change on 13 May 2027**, when the main duties of the data protection act (DPDP) start. The automation reminds you a month before. Ask a lawyer before you carry on after that date.
- **It protects the account.** It starts with 10 emails a day and adds 5 each week, writes only in working hours, and pauses itself if too many addresses do not work.
- **No automatic WhatsApp, Instagram or SMS.** [WhatsApp's rules](https://business.whatsapp.com/policy) only let a business write to people who gave their number and agreed to be contacted, and accounts that ignore this get restricted. Instead, every sample has a button that lets the company write to *you* on WhatsApp. After that you may answer there.
- **Samples are honest.** Each one says that it is a sample by BlackWatch and that all numbers are examples. It collects nothing and is hidden from search engines.

## A new list

```
pip install duckdb
python prospects/build_prospects.py --skip blackwatch-prospects.csv --out new.csv
```

This took about four minutes and 4.5 GB of memory when it was tested. It reads the newest release of [Overture Maps](https://overturemaps.org), which is open data that may be used commercially. Paste the rows below the last one on the Prospects tab. You can add companies of your own there too: name, kind, city, country and website are enough.

Keep these lists private, and never put them in a public repository.

## Changing the code

```
npm install
npm test                                           # runs against a pretend Google, nobody is contacted
npm run types                                      # checks every Google call against Google's definitions
node tests/dry-run.js blackwatch-prospects.csv 10  # reads real websites and prints the messages, sends nothing
```

After changing what counts as proof (`SIGNS` in `Code.js`), run the dry run and check by hand that each claim is true. Offers and prices are in `OFFERS`, the words for each trade in `KINDS`, and the messages in `compose`. They should match the BlackWatch website.
