"""Builds a list of companies that may need ERP setup, a data pipeline or a SaaS platform of their own.

    pip install duckdb
    python build_prospects.py                                  # writes blackwatch-prospects.csv
    python build_prospects.py --skip old1.csv old2.csv         # a new list without anyone from earlier ones
    python build_prospects.py --india 4000 --abroad 0          # India only

Two kinds of company go on the list, all with a website of their own:
  - companies whose name and website appear in public listings in 2 to 12 towns. These are only hints:
    many of the "branches" belong to somebody else with the same name, so Code.js goes by the company's own website
  - makers, distributors and carriers, which often have more addresses or a dealer network than a listing shows
Known brands and companies with one of the world's million most visited websites are left out. They have an ERP.

Source: Overture Maps Places (overturemaps.org), open data under CDLA-Permissive-2.0 that may be used
commercially. The email addresses are the ones companies publish themselves. Overture publishes a new release
every month. Keep the resulting file private.
"""
import argparse
import csv
import difflib
import io
import math
import os
import random
import re
import tempfile
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict

import duckdb

HOST = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
# The north-east, Sikkim, Ladakh and the islands have so few companies that any with a website of its own may go on the list.
REMOTE = {"IN": "lon>91.4 AND lat>21.9 OR lon BETWEEN 88 AND 88.95 AND lat>27.05 OR lon>75.8 AND lat>32.6 OR lat<14 AND (lon>92 OR lon<73.8)"}
FEW = 12
WELL_KNOWN = "https://tranco-list.eu/top-1m.csv.zip"
MOST_PLACES = 12
HEAD = ["name", "kind", "city", "region", "country", "email", "phone", "website", "tz", "places"]

# country: (west, south, east, north), least confidence that the place exists, phone code, digits after the code, read one in N
COUNTRIES = {
    "IN": ((68, 6.4, 97.6, 37.2), .75, "91", 10, 1),
    "US": ((-125, 24.4, -66.9, 49.4), .9, "1", 10, 8),
    "GB": ((-8.2, 49.8, 1.8, 60.9), .85, "44", 10, 3),
    "AU": ((112.9, -43.7, 153.7, -10.6), .85, "61", 9, 1),
    "NZ": ((166.3, -47.4, 178.6, -34.3), .8, "64", 0, 1),
    "SG": ((103.6, 1.15, 104.1, 1.48), .8, "65", 8, 1),
}
SHARE_ABROAD = {"US": .45, "AU": .35, "GB": .13, "NZ": .07}

# Overture category -> trade in demo.html. Trades without a fitting sample are left out.
KINDS = {
    "factory": "manufacturer industrial_equipment_manufacturer metal_fabricator steel_fabricator textile_manufacturer plastic_manufacturer rubber_and_plastics_manufacturer plastics_company industrial_company commercial_industrial "
               "machine_shop chemical_plant furniture_manufacturer appliance_manufacturer glass_manufacturer paper_mill jewelry_and_watches_manufacturer pharmaceutical_company automation_service",
    "distributor": "food_beverage_distributor wholesaler pharmaceutical_products_wholesaler computer_wholesaler hotel_supply_service electronic_equipment_supplier electronic_parts_supplier hydraulic_equipment_supplier "
                   "printing_equipment_supplier metal_supplier granite_supplier cement_supplier beauty_product_supplier b2b_surgical_appliances_and_supplies restaurant_equipment_and_supply medical_supply_store exporter",
    "logistics": "freight_and_cargo_service courier_and_delivery_service shipping_or_delivery_service shipping_center packing_service storage_facility freight_forwarding_agency",
    "pharmacy": "pharmacy",
    "hardware": "hardware_store building_supply_store home_improvement_store paint_store tile_store lumber_store electrical_supply_store kitchen_and_bath_store",
    "grocery": "grocery_store organic_grocery_store indian_grocery_store ethical_grocery_store food_and_beverage_store health_food_store dairy_store produce_store convenience_store superstore",
    "fashion": "clothing_store womens_clothing_store mens_clothing_store fashion_boutique childrens_clothing_store designer_clothing department_store fashion_and_apparel_store fashion_accessories_store traditional_clothing "
               "bridal_shop lingerie_store sportswear_store fabric_store clothing_company",
    "electronics": "mobile_phone_store electronics_store computer_store appliance_store camera_and_photography_store mobile_phone_repair electronics_repair_shop",
    "furniture": "furniture_store mattress_store home_decor_store",
    "shop": "jewelry_store watch_store eyewear_store sunglasses_store hearing_aid_store shoe_store flowers_and_gifts_store gift_shop cards_and_stationery_store cosmetics_and_fragrance_store beauty_supply_store toy_store bookstore "
            "sporting_goods_store bike_store pet_store lighting_store home_goods_store carpet_store kitchen_supply_store auto_parts_store battery_store nursery_and_gardening_store musical_instrument_store office_supply_store shopping",
    "restaurant": "restaurant indian_restaurant pizza_restaurant vegetarian_restaurant chinese_restaurant asian_restaurant asian_fusion_restaurant seafood_restaurant theme_restaurant italian_restaurant mexican_restaurant "
                  "american_restaurant thai_restaurant chicken_restaurant burger_restaurant barbecue_restaurant fast_food_restaurant cafe coffee_shop tea_room bakery patisserie_cake_shop dessert_shop ice_cream_shop gelato_shop "
                  "smoothie_juice_bar caterer",
    "hotel": "hotel resort beach_resort lodging hostel lodge service_apartment guest_house bed_and_breakfast holiday_rental_home campground cottage",
    "clinic": "doctors_office hospital physical_therapy naturopathic_medicine dermatology orthopedics obstetrics_and_gynecology pediatric_clinic vision_or_eye_care_clinic optometry outpatient_care_facility "
              "laboratory_testing b2b_clinical_lab diagnostic_imaging veterinarian fertility_clinic health_care dental_clinic general_dentistry cosmetic_dentistry orthodontics pediatric_dentistry surgery cardiology urology "
              "ear_nose_and_throat neurology oncology plastic_and_reconstructive_surgery homeopathy complementary_and_alternative_medicine home_health_care hair_replacement hair_loss_center ophthalmology audiology weight_loss_center",
    "school": "school private_school public_school elementary_school middle_school high_school preschool day_care_preschool college_university",
    "coaching": "computer_coaching tutoring_service test_preparation vocational_and_technical_school language_school educational_service educational_research_institute education specialty_school dance_studio music_school art_school "
                "nursing_school driving_school cosmetology_school career_counseling",
    "salon": "beauty_salon hair_salon nail_salon skin_care_and_makeup spa hair_stylist tattoo_and_piercing massage_therapy",
    "gym": "gym yoga_studio fitness_trainer sport_or_fitness_facility martial_arts_club",
    "auto": "automotive_repair automotive_service auto_detailing tire_dealer_and_repair tire_shop car_wash auto_body_shop motorcycle_repair",
    "travel": "travel_service tour_operator travel_company travel_agent passport_and_visa_service car_rental_service",
    "service": "interior_design contractor building_contractor hvac_service electrician plumbing home_service home_cleaning cleaning_service painting solar_installation building_or_construction_service engineering_service pest_control_service "
               "printing_service sign_making home_security security_systems fire_protection_service dry_cleaning water_purification_service b2b_water_treatment_service party_and_event_planning appliance_repair_service",
}
KIND_OF = {category: kind for kind, names in KINDS.items() for category in names.split()}
VAGUE = {"", "professional_service", "b2b_service", "b2b_business_management_service", "corporate_or_business_office", "e_commerce_service", "campus_building", "food_and_drink"}
MAKERS = [c for kind in ("factory", "distributor", "logistics") for c in KINDS[kind].split()]
# How often each trade is picked. Trades that depend most on stock, orders and fees come up more.
CYCLE = ("factory restaurant distributor pharmacy school hardware grocery hotel factory fashion coaching clinic electronics logistics shop factory restaurant furniture distributor auto service salon school travel gym").split()

FREE_MAIL = set("gmail.com yahoo.com yahoo.co.in yahoo.in yahoo.co.uk yahoo.com.au yahoo.com.sg ymail.com rocketmail.com rediffmail.com hotmail.com hotmail.co.uk outlook.com outlook.in live.com live.in "
                "live.co.uk live.com.au msn.com icloud.com me.com aol.com protonmail.com proton.me zohomail.in btinternet.com bigpond.com optusnet.com.au xtra.co.nz sky.com comcast.net verizon.net "
                "att.net sbcglobal.net bellsouth.net cox.net charter.net singnet.com.sg vsnl.com vsnl.net".split())
# Many different businesses link to these, so sharing one does not mean two businesses are the same chain.
PLATFORM = re.compile(r"(instagram|facebook|fb|youtube|youtu|whatsapp|wa|google|goo|g|linktr|indiamart|justdial|jsdl|zomato|zoma|swiggy|linkedin|twitter|x|threads|t|telegram|tiktok|bit|tinyurl|share|forms|"
                      r"practo|amazon|meesho|flipkart|booking|tripadvisor|airbnb|blogspot|wixsite|weebly|wordpress|godaddysites|business|carrd|mydukaan|github|superprofile)\.[a-z.]+$")
BAD_NAME = re.compile(r"near me|\bbest\b|\btop ?\d|\bno\.? ?1\b|cheap|\bprice|www\.|https?|\.com\b|\.in\b|@|\d{6,}|for sale|\bjobs?\b|\bfans?\b|\bpage\b|official|memes|\bnews\b|closed|franchise|head office|test\b", re.I)
NOT_OURS = re.compile(r"\bgovt?\b|government|kendriya|navodaya|municipal|zilla parishad|police|\barmy\b|\btemple\b|mandir|masjid|church|gurudwara|ashram|\bmission\b|swaminarayan|red cross|university|\btrust\b|\bngo\b|foundation|"
                      r"communit|\bbank\b|insurance|condom|casino|betting|firearm|\bguns?\b|cannabis|dispensary|\bvape|tobacco|hookah|assignment (help|writ)|essay|dissertation|\bsangh\b|samiti|\bsabha\b|\bsamaj\b", re.I)
# Big brands have an ERP, and their branches and dealers cannot choose one.
CHAIN = re.compile(r"\b(castrol|kia|toyota|nissan|renault|skoda|volkswagen|honda|hero moto\w*|bajaj|tvs|maruti|hyundai|mahindra|tata|yamaha|suzuki|royal enfield|mrf|ceat|bridgestone|michelin|jk tyres?|samsung|sony|lg|vivo|oppo|realme|xiaomi|redmi|apple|lenovo|dell|"
                   r"philips|havells|bosch|siemens|whirlpool|croma|reliance|trends|jio|airtel|vodafone|bata|titan|tanishq|kalyan|malabar gold|raymond|jockey|peter england|allen solly|van heusen|levi'?s|nike|adidas|puma|reebok|"
                   r"skechers|pantaloons|zudio|lenskart|patanjali|dominos?|mcdonald'?s|kfc|subway|starbucks|cafe coffee day|pizza hut|burger king|lakme|vlcc|naturals|jawed habib|green trends|gold'?s gym|anytime fitness|snap fitness|"
                   r"cult ?fit|talwalkars|oyo|treebo|fabhotels?|zostel|kidzee|euro ?kids|bachpan|little millennium|podar|dps|delhi public school|ryan international|byju'?s?|aakash|allen career|fiitjee|aptech|niit|arena animation|"
                   r"apollo|medplus|sleepwell|kurl-?on|godrej|asian paints|berger|nerolac|ultratech|ambuja|holiday inn|best western|marriott|hilton|hyatt|radisson|ibis|supercuts|great clips|planet fitness|7-?eleven)\b", re.I)
SMALL_WORDS = {"and", "of", "the", "by", "in", "at", "for", "on", "to", "de", "di", "e", "o"}
INITIALS = {"ias", "iti", "led", "abc", "usa", "neet", "jee", "upsc", "cctv", "hvac"}
TYPO = re.compile(r"(gamil|gmai|gmial|gmil|gmal|gmaill|gmali|gnail|gmaik|gail|gemail|gmsil|gimail|gmail|yaho|yahooo|yhoo|yahoo|hotmai|hotmial|hotmal|hotmail|outlok|outloo|outlook|redifmail|rediffmai|rediff)\.[a-z.]+")

# Words that many unrelated businesses share, so they prove nothing about a common owner.
COMMON = set("hotel hotels resort resorts restaurant cafe the new old sri shri shree sree saint school public international academy institute college coaching classes clinic hospital dental care store stores shop mart "
             "hardware enterprises traders trading industries industry engineering works company services solutions studio salon beauty parlour gym fitness furniture electronics mobile mobiles computer fashion boutique tours "
             "travels travel and pvt ltd private limited branch best royal grand city".split())
# One city, two names
SAME_CITY = {"new delhi": "Delhi", "gurgaon": "Gurugram", "bangalore": "Bengaluru", "bombay": "Mumbai", "calcutta": "Kolkata", "madras": "Chennai", "trivandrum": "Thiruvananthapuram", "cochin": "Kochi", "ernakulam": "Kochi",
             "calicut": "Kozhikode", "mysore": "Mysuru", "baroda": "Vadodara", "poona": "Pune", "allahabad": "Prayagraj", "banaras": "Varanasi", "vizag": "Visakhapatnam", "pondicherry": "Puducherry", "mangalore": "Mangaluru",
             "hubli": "Hubballi", "belgaum": "Belagavi", "gulbarga": "Kalaburagi", "shimoga": "Shivamogga", "tumkur": "Tumakuru", "trichy": "Tiruchirappalli", "trichur": "Thrissur", "alleppey": "Alappuzha", "quilon": "Kollam",
             "tanjore": "Thanjavur", "simla": "Shimla", "gauhati": "Guwahati"}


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


# Schools of government, and universities, do not decide on their own.
PUBLIC_HOST = re.compile(r"\.(gov|nic|ac|mil|edu|sch)(\.[a-z]{2})?$|\.gov\.")


def clean_city(raw):
    s = re.sub(r"\s*\b(sub-?district|tahsil|tehsil|taluka?|mandal|municipality|district|cantonment|m ?corp|city|rural|urban)\b.*$|\s*-\s*[ivx]+\b.*$|\s*\(.*$|,.*$", "", (raw or "").strip(), flags=re.I).strip(" -,;~")
    s = SAME_CITY.get(s.lower(), s)
    return s if 2 < len(s) <= 28 and not re.search(r"\d", s) else ""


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


def letters(s):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", (s or "").lower()))


def owner_word(name):
    """The first word that tells this business from others: 'The Karigari Restaurant' -> 'karigari'"""
    return next((w for w in (letters(w) for w in re.split(r"[\s&.,|/-]+", name or "")) if len(w) > 2 and w not in COMMON), "")


def fits(host, name):
    """Is the website theirs, or that of a booking site, a supplier or a head office?"""
    bare, words = letters(host.split(".")[0]), [letters(w) for w in re.split(r"[\s&.'-]+", name or "") if letters(w)]
    return any(len(w) > 3 and w in bare and w not in COMMON for w in words) or len(words) > 1 and words[0] + words[1] in bare or len(words) > 2 and bare.startswith("".join(w[0] for w in words))


def far(a, b):
    """Closer than 8 km, two entries are usually one place under the names of two villages."""
    return math.hypot((a["lon"] - b["lon"]) * math.cos(math.radians(a["lat"])) * 111.3, (a["lat"] - b["lat"]) * 110.6) > 8


def business_name(rows, host):
    """The name without the town: 'TIME Nashik' and 'TIME Salem' are both 'TIME'."""
    towns = {letters(w) for r in rows for w in f"{r['city']} {r['place']}".split()}
    towns |= {letters(w) for old, new in SAME_CITY.items() if letters(new) in towns for w in old.split()} | {"branch", "center", "centre"}
    spellings = defaultdict(Counter)
    for r in rows:
        words = r["clean"].split()
        while len(words) > 1 and letters(words[-1]) in towns and owner_word(" ".join(words[:-1])):
            words.pop()
        name = " ".join(words).strip(" -,&")
        if name:
            spellings[letters(name)][name] += 1
    if not spellings:
        return ""
    label = letters(host.split(".")[0])
    best = max(spellings, key=lambda k: (sum(spellings[k].values()), difflib.SequenceMatcher(None, k, label).ratio()))
    return max(spellings[best], key=lambda n: (spellings[best][n], -sum(w.isupper() for w in n.split())))


def best_email(rows, host):
    """Rather info@ than the address of one branch or of the careers desk."""
    towns = {letters(w) for r in rows for w in f"{r['city']} {r['place']}".split() if len(w) > 3}

    def value(mail):
        user = letters(mail.split("@")[0])
        return 2 * mail.endswith("@" + host) + bool(re.match(r"(info|contact|office|admin|hello|mail|enquir|sales|director|owner|md\b|ceo)", user)) \
            - 2 * any(t in user for t in towns) - 3 * bool(re.match(r"(hr|career|job|recruit|complain|grievance|support|billing|account|noreply)", user))
    mails = [m for m in dict.fromkeys(clean_email([r["email"]]) for r in rows if r["email"]) if m]
    return max(mails, key=value) if mails else ""


def well_known():
    """Websites among the million most visited. Without the list the build still works, with more big names in it."""
    try:
        with zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(WELL_KNOWN, timeout=60).read())) as z:
            return {line.split(",", 1)[1].strip() for line in io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8")}
    except OSError as e:
        print(f"  The list of well-known websites could not be read ({e}), so big names may slip in.")
        return set()


def registered(host):
    """shop.example.co.in -> example.co.in"""
    parts = host.split(".")
    return ".".join(parts[-3:] if len(parts) > 2 and len(parts[-1]) == 2 and parts[-2] in ("co", "com", "net", "org", "gen", "ind", "firm", "ac", "edu", "gov") else parts[-2:])


def fetch(db, files, country):
    """Places grouped by their website, or by the domain of their email address. In big countries, one website in N."""
    (west, south, east, north), confidence, _, _, one_in = COUNTRIES[country]
    db.execute(f"""CREATE OR REPLACE TABLE raw AS SELECT names."primary" AS name, brand IS NOT NULL AS branded, taxonomy."primary" AS category, confidence, lower(emails[1]) AS email, phones[1] AS phone,
        addresses[1].locality AS city, bbox.xmin AS lon, bbox.ymin AS lat, regexp_extract(lower(websites[1]), '^(?:https?://)?(?:www\\.|m\\.)?([^/:?#]+)', 1) AS site, split_part(lower(emails[1]), '@', 2) AS mail
        FROM read_parquet({files!r}) WHERE bbox.xmin BETWEEN {west} AND {east} AND bbox.ymin BETWEEN {south} AND {north} AND confidence>={confidence} AND (len(emails)>0 OR len(websites)>0)
        AND coalesce(operating_status,'open')='open' AND addresses[1].country='{country}' AND addresses[1].locality IS NOT NULL""")
    hosts = [h for (h,) in db.execute("SELECT site FROM raw UNION SELECT mail FROM raw").fetchall() if h and "." in h and not PLATFORM.search(h) and h not in FREE_MAIL and not TYPO.fullmatch(h) and not PUBLIC_HOST.search(h)]
    db.execute("CREATE OR REPLACE TABLE own AS SELECT unnest(?::VARCHAR[]) AS host", [hosts])
    rows = db.execute(f"""WITH k AS (SELECT raw.*, coalesce(a.host, b.host) AS host FROM raw LEFT JOIN own a ON a.host=raw.site LEFT JOIN own b ON b.host=raw.mail),
        n AS (SELECT *, ({REMOTE.get(country, "false")}) AS remote, count(*) OVER (PARTITION BY host) AS n, bool_or(branded) OVER (PARTITION BY host) AS brand FROM k WHERE host IS NOT NULL AND hash(host)%{one_in}=0)
        SELECT * FROM n WHERE NOT brand AND (n BETWEEN 2 AND 60 OR category IN ({",".join(f"'{c}'" for c in MAKERS)}) OR remote) ORDER BY host, confidence DESC, name""").fetchall()
    heads = [d[0] for d in db.description]
    groups = defaultdict(list)
    for r in rows:
        r = dict(zip(heads, r))
        groups[r["host"]].append(r)
    return groups


def companies(groups, country, skip, states):
    _, _, code, length, _ = COUNTRIES[country]
    seen = set(skip)
    for host, rows in groups.items():
        words = Counter(owner_word(r["name"]) for r in rows if owner_word(r["name"]))
        if not words or any(CHAIN.search(r["name"]) or NOT_OURS.search(r["name"]) for r in rows) or len({clean_city(r["city"]) for r in rows}) > MOST_PLACES:
            continue
        rows = [r for r in rows if owner_word(r["name"]) == words.most_common(1)[0][0]]
        places = []
        for r in rows:
            r["place"], r["number"], r["clean"] = clean_city(r["city"]), clean_phone([r["phone"]] if r["phone"] else [], code, length), clean_name(r["name"])
            if r["place"] and r["place"].lower() not in states and (r["category"] in KIND_OF or (r["category"] or "") in VAGUE) and all(far(r, o) and r["place"] != o["place"] for o in places):
                places.append(r)
        kinds, named = Counter(KIND_OF[r["category"]] for r in rows if r["category"] in KIND_OF), [r for r in rows if r["clean"]]
        if not places or not named or not kinds or not fits(host, rows[0]["name"]):
            continue
        kind = kinds.most_common(1)[0][0]
        maker = kind in ("factory", "distributor", "logistics") and country not in ("GB", "NZ")  # there a website alone rarely proves branches
        if len(places) == 1 and not maker and not rows[0]["remote"]:
            continue
        email, name = best_email(rows, host), business_name(named, host) if len(places) > 1 else named[0]["clean"]
        if not name or email in seen or host in seen:
            continue
        seen.update(x for x in (email, host) if x)
        first = next((r for r in places if email and (r["email"] or "") == email), places[0])
        places.sort(key=lambda r: r is not first)
        yield {"name": name, "kind": kind, "city": first["place"], "country": country, "email": email, "phone": first["number"] or next((r["number"] for r in rows if r["number"]), ""), "website": "http://" + host,
               "places": "; ".join(r["place"] for r in places), "lon": first["lon"], "lat": first["lat"], "own": len(places) > 1, "spare": len(places) == 1 and not maker,
               "rank": first["confidence"] + (.2 if email else 0) + min(len(places), 6) * .05 + random.random() * .1}


def add_regions(db, found):
    """Which state each company is in, from the borders."""
    db.execute("CREATE OR REPLACE TABLE spot AS SELECT unnest(?::INTEGER[]) AS i, unnest(?::DOUBLE[]) AS lon, unnest(?::DOUBLE[]) AS lat, unnest(?::VARCHAR[]) AS country",
               [list(range(len(found))), [c["lon"] for c in found], [c["lat"] for c in found], [c["country"] for c in found]])
    where = dict(db.execute("SELECT i, any_value(region) FROM spot JOIN area a USING (country) WHERE lon BETWEEN a.bbox.xmin AND a.bbox.xmax AND lat BETWEEN a.bbox.ymin AND a.bbox.ymax AND ST_Contains(a.geometry, ST_Point(lon, lat)) GROUP BY i").fetchall())
    for i, c in enumerate(found):
        c["region"] = where.get(i, "")
        c["tz"] = time_zone(c["country"], c["lon"], c["region"])
    return [c for c in found if c["region"]]


def pick(pool, how_many):
    """Three companies listed in several towns, then one maker, taking turns through the trades."""
    def in_turns(companies):
        shelves, out = defaultdict(list), []
        for c in sorted(companies, key=lambda c: c["rank"]):
            shelves[c["kind"]].append(c)
        while any(shelves.values()):
            out += [shelves[kind].pop() for kind in CYCLE if shelves[kind]]
        return out
    several, makers, chosen = in_turns(c for c in pool if c["own"]), in_turns(c for c in pool if not c["own"] and not c["spare"]), []
    while len(chosen) < how_many and (several or makers):
        chosen += several[:3] + makers[:1]
        several, makers = several[3:], makers[1:]
    return chosen[:how_many] + in_turns(c for c in pool if c["spare"])[:max(0, FEW - len(chosen))]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--india", type=int, default=7000, help="companies from India (default 7000)")
    ap.add_argument("--abroad", type=int, default=2500, help="companies from the US, Australia, the UK and New Zealand (default 2500)")
    ap.add_argument("--skip", nargs="*", default=[], help="earlier lists; nobody from them is picked again")
    ap.add_argument("--out", default="blackwatch-prospects.csv")
    args = ap.parse_args()
    random.seed(7)

    famous = well_known()
    skip = {v for path in args.skip for row in csv.DictReader(open(path, encoding="utf-8-sig")) for v in (row["email"].lower(), site_host(row["website"])) if v and not PLATFORM.search(v)}
    countries = (["IN"] if args.india else []) + (list(SHARE_ABROAD) if args.abroad else [])
    release = sorted(listing("release/", "Prefix"))[-1]
    print(f"Reading {release} for {', '.join(countries)}. This takes a few minutes.", flush=True)
    chosen = []
    with tempfile.TemporaryDirectory() as folder:
        db = connect(folder)
        load_areas(db, release, countries)
        files = [HOST + k for k in listing(f"{release}theme=places/type=place/", "Key")]
        for country in countries:
            regions = defaultdict(list)
            states = {r.lower() for (r,) in db.execute("SELECT DISTINCT region FROM area WHERE country=?", [country]).fetchall() if r} - {"goa", "delhi", "chandigarh", "puducherry", "new york", "washington", "singapore"}
            for c in add_regions(db, [c for c in companies(fetch(db, files, country), country, skip, states) if registered(site_host(c["website"])) not in famous and (c["email"].split("@")[-1] in FREE_MAIL or registered(c["email"].split("@")[-1]) not in famous)]):
                regions[c["region"]].append(c)
            left, taken = args.india if country == "IN" else round(args.abroad * SHARE_ABROAD[country]), []
            size = {r: sum(not c["spare"] for c in found) ** .5 for r, found in regions.items()}
            ranked = sorted(regions, key=size.get)  # from the smallest state up, so that what a small state cannot fill goes to the others
            for i, r in enumerate(ranked):
                got = pick(regions[r], min(left, max(FEW, round(left * size[r] / max(1, sum(size[o] for o in ranked[i:]))))))
                left -= len(got)
                taken += got
            chosen += taken
            skip |= {v for c in taken for v in (c["email"], site_host(c["website"])) if v}  # a company with offices in two countries is listed once
            print(f"  {country}: {len(taken)} from {len(regions)} regions, {sum(c['own'] for c in taken)} of them listed in several towns, out of {sum(map(len, regions.values()))} found", flush=True)
        db.close()
    random.shuffle(chosen)  # every day's work covers different places and trades

    with open(args.out, "w", newline="", encoding="utf-8") as f:
        out = csv.DictWriter(f, HEAD, extrasaction="ignore")
        out.writeheader()
        out.writerows(chosen)
    print(f"{len(chosen)} companies written to {args.out}")


if __name__ == "__main__":
    main()
