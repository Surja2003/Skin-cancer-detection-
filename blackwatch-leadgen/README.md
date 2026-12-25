# BlackWatch lead automation

Finds businesses that need what BlackWatch sells, checks what each one lacks, makes a personal sample for it, emails it, watches for replies, and alerts you when someone wants a meeting, a price or to buy.

It runs inside a Google Sheet, so there is no server, no monthly cost and nothing to keep switched on.

| File | What it is |
|---|---|
| `Code.js` | The automation. You paste it into the Google Sheet once. |
| `demo/demo.html` | The sample page. One page serves every business: the link carries their name, city and type. |
| `prospects/build_prospects.py` | Makes a new list of businesses when you want one. |
| `blackwatch-prospects.csv` | The first list: 12,006 businesses, from all 36 states and union territories of India and five other countries. It is not in this repository, because it holds real contact details. |

## Set it up

**1. Choose the Gmail account that will send.** Do not use technologiesblackwatch@gmail.com. Google advises against writing to people who did not sign up, and it can block an account when too many people mark its mail as spam. You do not want to lose your main address that way. The best choice is a Google Workspace mailbox on blackwatchtechnologies.in (the domain has no mailbox today). A separate Gmail account that has been in normal use for a few weeks also works.

**2. Publish the sample page.** Copy `demo/demo.html` into the `public/` folder of the BlackWatch website repository and push. Then open
`https://www.blackwatchtechnologies.in/demo.html?n=Hotel+Sagar+Kinara&k=hotel&c=Puri` and check that you see the sample.

**3. Make the sheet.** Sign in to Google Drive with the sending account. Upload `blackwatch-prospects.csv` and open it with Google Sheets.

**4. Add the script.** In the sheet choose Extensions, then Apps Script. Delete what is there, paste all of `Code.js` and save. Next to *Services* on the left press **+**, pick *Gmail API* and press *Add*. Go back to the sheet and reload it. A **BlackWatch** menu appears.

**5. Choose BlackWatch, then "1. Set up this sheet".** Google asks for permission and says it has not verified the app. That is normal for a script you added yourself: choose *Advanced*, then *Go to ... (unsafe)*, then *Allow*. If nothing happens after that, choose the menu item again.

**6. Fill in the yellow cells** on the Settings tab: your name, a postal address, and the email address for alerts.

**7. Choose "2. Prepare 10 messages to look at".** Nothing is sent. Read them on the Leads tab and open a few samples.

**8. Choose "3. Send me one as a test"** and look at it on your phone.

**9. Choose "4. Go live".** It checks everything once more and asks before it starts. From then on it runs by itself.

Two extras in the same menu:
- **Get alerts on Telegram** sends the alerts to your phone as well.
- **Let Claude help write and read** adds a more personal first paragraph and suggests answers to replies. It needs an API key from platform.claude.com, which is billed per use. Everything works without it.

## Living with it

You get an alert when somebody answers, with their words, their phone number, a WhatsApp link and the sample they saw. Only a plain "no" or "stop" is filed away without an alert. Once you answer in the thread yourself, the alerts for it stop.

The Leads tab is your client list:

| Status | Meaning |
|---|---|
| Ready | Written, waiting for the business's working hours. Change it to `Skip` to leave someone out. |
| Sent, Followed up | Waiting for an answer. There is one follow-up after four days, then no more. |
| **INTERESTED** | Wants to talk, asks for a price, or wants to start. Call them. |
| Replied | Answered something else. Read it. |
| Not interested, No reply, Bounced | Closed. They are never written to again. |

To stop from your phone, change *Mode* on the Settings tab to `PAUSED`.

**What to expect.** In a trial on 98 businesses from the list, 49 had something worth writing about. At 25 emails a day, follow-ups included, about 13 new businesses hear from you each day, so the list lasts more than a year. Published averages for replies to cold email run from [0.5%](https://belkins.io/blog/cold-email-response-rates) to [3.4%](https://instantly.ai/cold-email-benchmark-report-2026) of the businesses written to, which would be roughly 2 to 12 replies a month. Not every reply is a client. Your own numbers are on the Results tab.

## Rules it follows

- **It only says what it can prove.** Its claims were compared with what a phone browser shows on real websites. Three kinds of claim were wrong too often and were removed. In the last round, on 258 websites it had never seen, all 46 claims that could be checked again were right and 7 could not be checked.
- **A good website is left alone.** Nobody is contacted without a reason.
- **It only writes where a first email is allowed:** India, the US, Australia, New Zealand, Singapore, and registered companies in the UK. The EU, Canada, the UAE and South Africa need consent first, so businesses there are never contacted. This is a careful reading of the rules, not legal advice.
- **India's rules change on 13 May 2027**, when the main duties of the data protection act (DPDP) start. The automation reminds you a month before. Ask a lawyer before you carry on after that date.
- **It protects the account.** It starts with 10 emails a day and adds 5 each week, writes only in working hours, and pauses itself if too many addresses do not work.
- **No automatic WhatsApp, Instagram or SMS.** [WhatsApp's rules](https://business.whatsapp.com/policy) only let a business write to people who gave their number and agreed to be contacted, and accounts that ignore this get restricted. Instead, every sample has a button that lets the business write to *you* on WhatsApp. After that you may answer there.
- **Samples are honest.** Each one says it is a sample by BlackWatch and not the official website, collects nothing, and is hidden from search engines.

## A new list

```
pip install duckdb
python prospects/build_prospects.py --skip blackwatch-prospects.csv --out new.csv
```

This took four minutes and 4.4 GB of memory when it was tested. It reads the newest release of [Overture Maps](https://overturemaps.org), which is open data that may be used commercially. Paste the rows below the last one on the Prospects tab. You can add businesses of your own there too: name, kind, city, country and email or website are enough.

Keep these lists private, and never put them in a public repository.

## Changing the code

```
npm install
npm test                                           # runs against a pretend Google, nobody is contacted
npm run types                                      # checks every Google call against Google's definitions
node tests/dry-run.js blackwatch-prospects.csv 10  # judges real websites and prints the messages, sends nothing
```

After changing what counts as a fault (`ISSUES` in `Code.js`), run the dry run and check by hand that each claim is true. Prices and services are in `KINDS`, `SOFTWARE` and `compose` in `Code.js`, and should match the BlackWatch website.
