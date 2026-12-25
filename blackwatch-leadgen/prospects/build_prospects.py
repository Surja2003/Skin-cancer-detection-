"""Builds a list of businesses to contact, from every state of India and five other countries.

    pip install duckdb
    python build_prospects.py                                  # writes blackwatch-prospects.csv
    python build_prospects.py --skip old1.csv old2.csv         # a new list without anyone from earlier ones
    python build_prospects.py --india 5000 --abroad 0          # India only

Source: Overture Maps Places (overturemaps.org), open data under CDLA-Permissive-2.0 that may be used
commercially. The email addresses are the ones businesses publish themselves, mostly on their Facebook page.
Overture publishes a new release every month. Keep the resulting file private.
"""
import argparse
import csv
import os
import random
import re
import tempfile
import unicodedata
import urllib.request
from collections import Counter, defaultdict

import duckdb

HOST = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
HEAD = ["name", "kind", "city", "region", "country", "email", "phone", "website", "tz"]

# country: (west, south, east, north), least confidence that the place exists, phone code, digits after the code, read one in N
COUNTRIES = {
    "IN": ((68, 6.4, 97.6, 37.2), .75, "91", 10, 1),
    "US": ((-125, 24.4, -66.9, 49.4), .9, "1", 10, 8),
    "GB": ((-8.2, 49.8, 1.8, 60.9), .85, "44", 10, 3),
    "AU": ((112.9, -43.7, 153.7, -10.6), .85, "61", 9, 1),
    "NZ": ((166.3, -47.4, 178.6, -34.3), .8, "64", 0, 1),
    "SG": ((103.6, 1.15, 104.1, 1.48), .8, "65", 8, 1),
}
SHARE_ABROAD = {"US": .5, "AU": .2, "GB": .14, "NZ": .08, "SG": .08}

# Overture category -> kind of sample in demo.html. Categories whose sample would show the wrong things are left out.
KINDS = {
    "hotel": "hotel resort beach_resort lodging hostel lodge cottage service_apartment bed_and_breakfast inn holiday_rental_home",
    "restaurant": "restaurant indian_restaurant pizza_restaurant vegetarian_restaurant chinese_restaurant asian_restaurant seafood_restaurant theme_restaurant italian_restaurant "
                  "mexican_restaurant american_restaurant thai_restaurant cafe coffee_shop bakery dessert_shop ice_cream_shop fast_food_restaurant tea_room",
    "pharmacy": "pharmacy",
    "hardware": "hardware_store building_supply_store home_improvement_store",
    "grocery": "grocery_store organic_grocery_store convenience_store",
    "fashion": "clothing_store womens_clothing_store mens_clothing_store fashion_boutique childrens_clothing_store",
    "electronics": "mobile_phone_store electronics_store computer_store appliance_store",
    "furniture": "furniture_store mattress_store",
    "shop": "jewelry_store eyewear_store shoe_store flowers_and_gifts_store toy_store bookstore sporting_goods_store bike_store pet_store lighting_store home_goods_store",
    "clinic": "doctors_office hospital physical_therapy naturopathic_medicine dermatology orthopedics obstetrics_and_gynecology pediatric_clinic vision_or_eye_care_clinic optometry "
              "outpatient_care_facility laboratory_testing veterinarian fertility_clinic",
    "dental": "dental_clinic general_dentistry cosmetic_dentistry orthodontics pediatric_dentistry",
    "school": "school private_school elementary_school middle_school high_school preschool day_care_preschool",
    "coaching": "computer_coaching tutoring_service test_preparation vocational_and_technical_school language_school",
    "salon": "beauty_salon hair_salon nail_salon skin_care_and_makeup makeup_artist spa",
    "gym": "gym yoga_studio",
    "factory": "manufacturer industrial_equipment_manufacturer metal_fabricator textile_manufacturer plastic_manufacturer industrial_company machine_shop granite_supplier metal_supplier",
    "service": "interior_design contractor hvac_service electrician plumbing home_service painting solar_installation building_or_construction_service carpenter landscaping roofing pest_control_service",
    "auto": "automotive_repair auto_detailing tire_dealer_and_repair car_wash",
    "travel": "travel_service tour_operator travel_company",
    "events": "party_and_event_planning caterer wedding_planning",
}
KIND_OF = {category: kind for kind, names in KINDS.items() for category in names.split()}
# How often each kind is picked. Kinds with bigger budgets, or for which BlackWatch has software, come up more.
CYCLE = ("hotel restaurant factory school clinic hardware pharmacy dental hotel coaching salon furniture travel electronics gym events restaurant fashion factory service school grocery auto shop").split()

FREE_MAIL = set("gmail.com yahoo.com yahoo.co.in yahoo.in yahoo.co.uk yahoo.com.au yahoo.com.sg ymail.com rocketmail.com rediffmail.com hotmail.com hotmail.co.uk outlook.com outlook.in live.com live.in "
                "live.co.uk live.com.au msn.com icloud.com me.com aol.com protonmail.com proton.me zohomail.in btinternet.com bigpond.com optusnet.com.au xtra.co.nz sky.com comcast.net verizon.net "
                "att.net sbcglobal.net bellsouth.net cox.net charter.net singnet.com.sg vsnl.com vsnl.net".split())
# Many different businesses link to these, so sharing one does not mean two businesses are the same chain.
PLATFORM = re.compile(r"(instagram|facebook|fb|youtube|youtu|whatsapp|wa|google|goo|g|linktr|indiamart|justdial|jsdl|zomato|zoma|swiggy|linkedin|twitter|x|threads|t|telegram|tiktok|bit|tinyurl|share|forms|"
                      r"practo|amazon|meesho|flipkart|booking|tripadvisor|airbnb|blogspot|wixsite|weebly|wordpress|godaddysites|business|carrd|mydukaan|github|superprofile)\.[a-z.]+$")
BAD_NAME = re.compile(r"near me|\bbest\b|\btop ?\d|\bno\.? ?1\b|cheap|\bprice|www\.|https?|\.com\b|\.in\b|@|\d{6,}|for sale|\bjobs?\b|\bgroups?\b|communit|\bfans?\b|\bpage\b|official|memes|\bnews\b|closed|"
                      r"\bgovt?\b|government|kendriya|navodaya|municipal|zilla parishad|police|\barmy\b|\btemple\b|mandir|masjid|church|gurudwara|\btrust\b|\bngo\b|foundation|franchise|head office|test\b", re.I)
# Branches and dealers of these cannot order a website of their own.
CHAIN = re.compile(r"\b(castrol|honda|hero moto\w*|bajaj|tvs|maruti|hyundai|mahindra|tata|yamaha|suzuki|royal enfield|mrf|ceat|bridgestone|michelin|jk tyres?|samsung|sony|lg|vivo|oppo|realme|xiaomi|redmi|apple|lenovo|dell|"
                   r"philips|havells|bosch|siemens|whirlpool|croma|reliance|trends|jio|airtel|vodafone|bata|titan|tanishq|kalyan|malabar gold|raymond|jockey|peter england|allen solly|van heusen|levi'?s|nike|adidas|puma|reebok|"
                   r"skechers|pantaloons|zudio|lenskart|patanjali|dominos?|mcdonald'?s|kfc|subway|starbucks|cafe coffee day|pizza hut|burger king|lakme|vlcc|naturals|jawed habib|green trends|gold'?s gym|anytime fitness|snap fitness|"
                   r"cult ?fit|talwalkars|oyo|treebo|fabhotels?|zostel|kidzee|euro ?kids|bachpan|little millennium|podar|dps|delhi public school|ryan international|byju'?s?|aakash|allen career|fiitjee|aptech|niit|arena animation|"
                   r"apollo|medplus|sleepwell|kurl-?on|godrej|asian paints|berger|nerolac|ultratech|ambuja|holiday inn|best western|marriott|hilton|hyatt|radisson|ibis|supercuts|great clips|planet fitness|7-?eleven)\b", re.I)
SMALL_WORDS = {"and", "of", "the", "by", "in", "at", "for", "on", "to", "de", "di", "e", "o"}
INITIALS = {"ias", "iti", "led", "abc", "usa", "neet", "jee", "upsc", "cctv", "hvac"}
TYPO = re.compile(r"(gamil|gmai|gmial|gmil|gmal|gmaill|gmali|gnail|gmaik|gail|gemail|gmsil|gimail|gmail|yaho|yahooo|yhoo|yahoo|hotmai|hotmial|hotmal|hotmail|outlok|outloo|outlook|redifmail|rediffmai|rediff)\.[a-z.]+")


def cased(word, position, shouting):
    low = word.lower()
    if low in SMALL_WORDS:
        return low if position else word.capitalize()
    # SB, RK and KFC are initials and stay in capitals. SEA and INN are words.
    if shouting and (len(word) <= 2 or low in INITIALS or not re.search(r"[aeiouy]", low)):
        return word
    return low[:1].upper() + low[1:]


def clean_name(raw):
    """'HOTEL SEA VIEW | Best rooms in Puri' -> 'Hotel Sea View'. Returns '' when it is not usable in a letter."""
    s = unicodedata.normalize("NFKC", raw or "")
    s = "".join(ch if unicodedata.category(ch)[0] in "LMN" or ch in " &'’.-/|(),:" else " " for ch in s).replace("’", "'")
    s = re.split(r"\s*[|(:]\s*|\s+-+\s+|\s*,\s*", s.strip(" -.,/|&'"))[0]
    s = re.sub(r"\b(pvt|private)\b\.? *\b(ltd|limited)\b\.?|\b(llp|ltd|limited)\b\.?$", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" -.,/&'")
    if s.isupper() or s.islower():
        s = " ".join(cased(w, i, s.isupper()) for i, w in enumerate(s.split()))
    letters = sum(ch.isalpha() for ch in s)
    return s if 5 <= len(s) <= 42 and letters >= 4 and not BAD_NAME.search(s) and not CHAIN.search(raw) else ""


def clean_city(raw):
    s = re.sub(r"\s*\b(sub-?district|tahsil|tehsil|taluka?|mandal|municipality|district|cantonment|m ?corp)\b.*$|\s*-\s*[ivx]+\b.*$|\s*\(.*$", "", (raw or "").strip(), flags=re.I).strip(" -,")
    return s if 2 < len(s) <= 30 and not re.search(r"\d", s) else ""


def clean_phone(numbers, code, length):
    for n in numbers or []:
        d = re.sub(r"\D", "", n).lstrip("0")
        if length and len(d) == length:
            d = code + d
        if d.startswith(code) and (len(d) == len(code) + length if length else 9 <= len(d) <= 12):
            return d
    return ""


def clean_email(addresses):
    for a in addresses or []:
        a = a.strip().lower()
        domain = a.split("@")[-1]
        looks_right = re.fullmatch(r"[a-z0-9][a-z0-9._%+-]*@(?:[a-z0-9-]+\.)+[a-z]{2,}", a) and ".." not in a
        typo = domain not in FREE_MAIL and TYPO.fullmatch(domain)  # gamil.com or gmail.con would only bounce
        if looks_right and not typo and not re.match(r"(no-?reply|donotreply|abuse|postmaster|example|test|info@example)", a) and not re.search(r"\.(gov|nic|edu|ac|mil|k12)(\.|$)|\.gov\.|schools?\.nsw", domain):
            return a
    return ""


def site_host(url):
    m = re.match(r"(?:https?://)?(?:www\.|m\.)?([^/:?#]+)", (url or "").strip().lower())
    return m.group(1) if m else ""


def time_zone(country, lon, region):
    if country == "US":
        return "America/New_York" if lon > -86 else "America/Chicago" if lon > -102 else "America/Denver" if lon > -114.5 else "America/Los_Angeles"
    if country == "AU":
        return {"Western Australia": "Australia/Perth", "South Australia": "Australia/Adelaide", "Northern Territory": "Australia/Darwin", "Queensland": "Australia/Brisbane"}.get(region, "Australia/Sydney")
    return {"IN": "Asia/Kolkata", "GB": "Europe/London", "NZ": "Pacific/Auckland", "SG": "Asia/Singapore"}[country]


def listing(prefix, tag):
    xml = urllib.request.urlopen(f"{HOST}?list-type=2&delimiter=/&prefix={prefix}", timeout=60).read().decode()
    return re.findall(rf"<{tag}>({prefix}[^<]+)</{tag}>", xml)


def connect(folder):
    db = duckdb.connect(os.path.join(folder, "places.duckdb"))  # on disk, so an ordinary laptop has enough memory
    db.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET threads=8; SET memory_limit='3GB'")
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        db.execute("SET http_proxy=?", [re.sub(r"^https?://|/$", "", proxy)])
    if os.environ.get("SSL_CERT_FILE"):
        db.execute("SET ca_cert_file=?", [os.environ["SSL_CERT_FILE"]])
    return db


def load_areas(db, release, countries):
    """State borders. India has one area without a code: a second, disputed outline of Arunachal Pradesh."""
    files = [HOST + k for k in listing(f"{release}theme=divisions/type=division_area/", "Key")]
    db.execute(f"""CREATE TABLE area AS SELECT names."primary" AS region, country, bbox, geometry FROM read_parquet({files!r})
        WHERE subtype='region' AND class='land' AND (region IS NOT NULL OR country<>'IN') AND country IN ({",".join(f"'{c}'" for c in countries)})""")


def fetch(db, files, country):
    """Raw candidates: open, not part of a brand, with an email, a city and a category we have a sample for."""
    (west, south, east, north), confidence, _, _, one_in = COUNTRIES[country]
    db.execute(f"""CREATE OR REPLACE TABLE place AS SELECT id, names."primary" AS name, taxonomy."primary" AS category, confidence, emails, phones, websites[1] AS website,
        addresses[1].locality AS city, addresses[1].country AS country, bbox.xmin AS lon, bbox.ymin AS lat
        FROM read_parquet({files!r}) WHERE bbox.xmin BETWEEN {west} AND {east} AND bbox.ymin BETWEEN {south} AND {north} AND confidence>={confidence} AND len(emails)>0
        AND brand IS NULL AND coalesce(operating_status,'open')='open' AND addresses[1].country='{country}' AND hash(id)%{one_in}=0""")
    shared = {
        "email": dict(db.execute("SELECT lower(e), count(*) FROM (SELECT unnest(emails) e FROM place) GROUP BY 1 HAVING count(*)>1").fetchall()),
        "domain": dict(db.execute("SELECT split_part(lower(emails[1]),'@',2), count(*) FROM place GROUP BY 1 HAVING count(*)>3").fetchall()),
        "host": Counter(site_host(w) for (w,) in db.execute("SELECT website FROM place WHERE website IS NOT NULL").fetchall()),
    }
    wanted = ",".join(f"'{c}'" for c in KIND_OF)
    rows = db.execute(f"""SELECT p.*, a.region FROM place p JOIN area a ON a.country=p.country AND p.lon BETWEEN a.bbox.xmin AND a.bbox.xmax AND p.lat BETWEEN a.bbox.ymin AND a.bbox.ymax
        AND ST_Contains(a.geometry, ST_Point(p.lon, p.lat)) WHERE p.category IN ({wanted}) ORDER BY p.id""").fetchall()
    return [dict(zip([d[0] for d in db.description], r)) for r in rows], shared


def usable(rows, shared, skip):
    seen = set(skip)
    for r in rows:
        name, city, email = clean_name(r["name"]), clean_city(r["city"]), clean_email(r["emails"])
        domain, host = email.split("@")[-1], site_host(r["website"])
        chain = shared["email"].get(email, 1) > 1 or domain not in FREE_MAIL and domain in shared["domain"] or shared["host"][host] > 3 and not PLATFORM.search(host)
        if not (name and city and email) or chain or email in seen:
            continue
        own_site = bool(host) and not PLATFORM.search(host)
        if r["country"] == "GB" and not own_site:  # a British business must show a company registration on its website
            continue
        seen.add(email)
        _, _, code, length, _ = COUNTRIES[r["country"]]
        website = r["website"] if r["website"] and len(r["website"]) < 200 else ""
        yield {"name": name, "kind": KIND_OF[r["category"]], "city": city, "region": r["region"], "country": r["country"], "email": email, "phone": clean_phone(r["phones"], code, length),
               "website": website, "tz": time_zone(r["country"], r["lon"], r["region"]), "own": own_site, "rank": r["confidence"] + random.random() * .15 + (.05 if r["phones"] else 0)}


def pick(pool, how_many):
    """Takes turns through the kinds. Two in three have no website of their own, as those need one most."""
    shelves = defaultdict(list)
    for p in sorted(pool, key=lambda p: p["rank"]):
        shelves[p["kind"], p["own"]].append(p)
    chosen, turn, idle = [], 0, 0
    while len(chosen) < how_many and idle < len(CYCLE):
        kind, own = CYCLE[turn % len(CYCLE)], (turn // len(CYCLE) + turn) % 3 == 0
        turn += 1
        shelf = shelves[kind, own] or shelves[kind, not own]
        idle = 0 if shelf else idle + 1
        if shelf:
            chosen.append(shelf.pop())
    return chosen


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--india", type=int, default=9000, help="businesses from India (default 9000)")
    ap.add_argument("--abroad", type=int, default=3000, help="businesses from the US, UK, Australia, New Zealand and Singapore (default 3000)")
    ap.add_argument("--skip", nargs="*", default=[], help="earlier lists; nobody from them is picked again")
    ap.add_argument("--out", default="blackwatch-prospects.csv")
    args = ap.parse_args()
    random.seed(7)

    skip = {row["email"].lower() for path in args.skip for row in csv.DictReader(open(path, encoding="utf-8-sig"))}
    countries = (["IN"] if args.india else []) + (list(SHARE_ABROAD) if args.abroad else [])
    release = sorted(listing("release/", "Prefix"))[-1]
    print(f"Reading {release} for {', '.join(countries)}. This takes a few minutes.", flush=True)
    pool = {}
    with tempfile.TemporaryDirectory() as folder:
        db = connect(folder)
        load_areas(db, release, countries)
        files = [HOST + k for k in listing(f"{release}theme=places/type=place/", "Key")]
        for country in countries:
            pool[country] = defaultdict(list)
            for p in usable(*fetch(db, files, country), skip):
                pool[country][p["region"]].append(p)
            print(f"  {country}: {sum(map(len, pool[country].values()))} usable businesses", flush=True)
        db.close()

    chosen = []
    for country, regions in pool.items():
        total = args.india if country == "IN" else round(args.abroad * SHARE_ABROAD[country])
        weight = {r: len(v) ** .5 for r, v in regions.items()}  # small states still get a fair share
        for region, people in regions.items():
            chosen += pick(people, max(10, round(total * weight[region] / sum(weight.values()))))
    random.shuffle(chosen)  # every day's work covers different places and trades

    with open(args.out, "w", newline="", encoding="utf-8") as f:
        out = csv.DictWriter(f, HEAD, extrasaction="ignore")
        out.writeheader()
        out.writerows(chosen)
    print(f"{len(chosen)} businesses written to {args.out}")
    for country, n in Counter(p["country"] for p in chosen).most_common():
        print(f"  {country}: {n} from {len({p['region'] for p in chosen if p['country'] == country})} regions")


if __name__ == "__main__":
    main()
