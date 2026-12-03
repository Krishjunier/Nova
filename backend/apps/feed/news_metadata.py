"""
Standardized global country, region, category, language, and editorial label metadata
for NEXUS AI PULSE.
"""

def _iso_flag(code: str) -> str:
    """Return the regional-indicator emoji flag for a 2-letter ISO 3166-1 code."""
    if code == "GL" or len(code) != 2 or not code.isalpha():
        return "🌍"
    return "".join(chr(0x1F1E6 + ord(c) - ord("A")) for c in code.upper())


_ISO_COUNTRIES: list[tuple[str, str, str]] = [
    ("AF", "Afghanistan", "Asia"),
    ("AX", "Åland Islands", "Europe"),
    ("AL", "Albania", "Europe"),
    ("DZ", "Algeria", "Africa"),
    ("AS", "American Samoa", "Oceania"),
    ("AD", "Andorra", "Europe"),
    ("AO", "Angola", "Africa"),
    ("AI", "Anguilla", "Latin America"),
    ("AQ", "Antarctica", "Global"),
    ("AG", "Antigua & Barbuda", "Latin America"),
    ("AR", "Argentina", "Latin America"),
    ("AM", "Armenia", "Asia"),
    ("AW", "Aruba", "Latin America"),
    ("AU", "Australia", "Oceania"),
    ("AT", "Austria", "Europe"),
    ("AZ", "Azerbaijan", "Asia"),
    ("BS", "Bahamas", "Latin America"),
    ("BH", "Bahrain", "Middle East"),
    ("BD", "Bangladesh", "Asia"),
    ("BB", "Barbados", "Latin America"),
    ("BY", "Belarus", "Europe"),
    ("BE", "Belgium", "Europe"),
    ("BZ", "Belize", "Latin America"),
    ("BJ", "Benin", "Africa"),
    ("BM", "Bermuda", "North America"),
    ("BT", "Bhutan", "Asia"),
    ("BO", "Bolivia", "Latin America"),
    ("BA", "Bosnia & Herzegovina", "Europe"),
    ("BW", "Botswana", "Africa"),
    ("BV", "Bouvet Island", "Global"),
    ("BR", "Brazil", "Latin America"),
    ("IO", "British Indian Ocean Territory", "Asia"),
    ("VG", "British Virgin Islands", "Latin America"),
    ("BN", "Brunei", "Asia"),
    ("BG", "Bulgaria", "Europe"),
    ("BF", "Burkina Faso", "Africa"),
    ("BI", "Burundi", "Africa"),
    ("KH", "Cambodia", "Asia"),
    ("CM", "Cameroon", "Africa"),
    ("CA", "Canada", "North America"),
    ("CV", "Cape Verde", "Africa"),
    ("BQ", "Caribbean Netherlands", "Latin America"),
    ("KY", "Cayman Islands", "Latin America"),
    ("CF", "Central African Republic", "Africa"),
    ("TD", "Chad", "Africa"),
    ("CL", "Chile", "Latin America"),
    ("CN", "China", "Asia"),
    ("CX", "Christmas Island", "Oceania"),
    ("CC", "Cocos (Keeling) Islands", "Oceania"),
    ("CO", "Colombia", "Latin America"),
    ("KM", "Comoros", "Africa"),
    ("CG", "Congo - Brazzaville", "Africa"),
    ("CD", "Congo - Kinshasa", "Africa"),
    ("CK", "Cook Islands", "Oceania"),
    ("CR", "Costa Rica", "Latin America"),
    ("CI", "Côte d'Ivoire", "Africa"),
    ("HR", "Croatia", "Europe"),
    ("CU", "Cuba", "Latin America"),
    ("CW", "Curaçao", "Latin America"),
    ("CY", "Cyprus", "Europe"),
    ("CZ", "Czechia", "Europe"),
    ("DK", "Denmark", "Europe"),
    ("DJ", "Djibouti", "Africa"),
    ("DM", "Dominica", "Latin America"),
    ("DO", "Dominican Republic", "Latin America"),
    ("EC", "Ecuador", "Latin America"),
    ("EG", "Egypt", "Africa"),
    ("SV", "El Salvador", "Latin America"),
    ("GQ", "Equatorial Guinea", "Africa"),
    ("ER", "Eritrea", "Africa"),
    ("EE", "Estonia", "Europe"),
    ("SZ", "Eswatini", "Africa"),
    ("ET", "Ethiopia", "Africa"),
    ("FK", "Falkland Islands", "Latin America"),
    ("FO", "Faroe Islands", "Europe"),
    ("FJ", "Fiji", "Oceania"),
    ("FI", "Finland", "Europe"),
    ("FR", "France", "Europe"),
    ("GF", "French Guiana", "Latin America"),
    ("PF", "French Polynesia", "Oceania"),
    ("TF", "French Southern Territories", "Global"),
    ("GA", "Gabon", "Africa"),
    ("GM", "Gambia", "Africa"),
    ("GE", "Georgia", "Europe"),
    ("DE", "Germany", "Europe"),
    ("GH", "Ghana", "Africa"),
    ("GI", "Gibraltar", "Europe"),
    ("GR", "Greece", "Europe"),
    ("GD", "Grenada", "Latin America"),
    ("GP", "Guadeloupe", "Latin America"),
    ("GU", "Guam", "Oceania"),
    ("GT", "Guatemala", "Latin America"),
    ("GG", "Guernsey", "Europe"),
    ("GN", "Guinea", "Africa"),
    ("GW", "Guinea-Bissau", "Africa"),
    ("GY", "Guyana", "Latin America"),
    ("HT", "Haiti", "Latin America"),
    ("HM", "Heard & McDonald Islands", "Oceania"),
    ("HN", "Honduras", "Latin America"),
    ("HK", "Hong Kong", "Asia"),
    ("HU", "Hungary", "Europe"),
    ("IS", "Iceland", "Europe"),
    ("IN", "India", "Asia"),
    ("ID", "Indonesia", "Asia"),
    ("IR", "Iran", "Middle East"),
    ("IQ", "Iraq", "Middle East"),
    ("IE", "Ireland", "Europe"),
    ("IM", "Isle of Man", "Europe"),
    ("IL", "Israel", "Middle East"),
    ("IT", "Italy", "Europe"),
    ("JM", "Jamaica", "Latin America"),
    ("JP", "Japan", "Asia"),
    ("JE", "Jersey", "Europe"),
    ("JO", "Jordan", "Middle East"),
    ("KZ", "Kazakhstan", "Asia"),
    ("KE", "Kenya", "Africa"),
    ("KI", "Kiribati", "Oceania"),
    ("KW", "Kuwait", "Middle East"),
    ("KG", "Kyrgyzstan", "Asia"),
    ("LA", "Laos", "Asia"),
    ("LV", "Latvia", "Europe"),
    ("LB", "Lebanon", "Middle East"),
    ("LS", "Lesotho", "Africa"),
    ("LR", "Liberia", "Africa"),
    ("LY", "Libya", "Africa"),
    ("LI", "Liechtenstein", "Europe"),
    ("LT", "Lithuania", "Europe"),
    ("LU", "Luxembourg", "Europe"),
    ("MO", "Macao", "Asia"),
    ("MG", "Madagascar", "Africa"),
    ("MW", "Malawi", "Africa"),
    ("MY", "Malaysia", "Asia"),
    ("MV", "Maldives", "Asia"),
    ("ML", "Mali", "Africa"),
    ("MT", "Malta", "Europe"),
    ("MH", "Marshall Islands", "Oceania"),
    ("MQ", "Martinique", "Latin America"),
    ("MR", "Mauritania", "Africa"),
    ("MU", "Mauritius", "Africa"),
    ("YT", "Mayotte", "Africa"),
    ("MX", "Mexico", "Latin America"),
    ("FM", "Micronesia", "Oceania"),
    ("MD", "Moldova", "Europe"),
    ("MC", "Monaco", "Europe"),
    ("MN", "Mongolia", "Asia"),
    ("ME", "Montenegro", "Europe"),
    ("MS", "Montserrat", "Latin America"),
    ("MA", "Morocco", "Africa"),
    ("MZ", "Mozambique", "Africa"),
    ("MM", "Myanmar (Burma)", "Asia"),
    ("NA", "Namibia", "Africa"),
    ("NR", "Nauru", "Oceania"),
    ("NP", "Nepal", "Asia"),
    ("NL", "Netherlands", "Europe"),
    ("NC", "New Caledonia", "Oceania"),
    ("NZ", "New Zealand", "Oceania"),
    ("NI", "Nicaragua", "Latin America"),
    ("NE", "Niger", "Africa"),
    ("NG", "Nigeria", "Africa"),
    ("NU", "Niue", "Oceania"),
    ("NF", "Norfolk Island", "Oceania"),
    ("KP", "North Korea", "Asia"),
    ("MK", "North Macedonia", "Europe"),
    ("MP", "Northern Mariana Islands", "Oceania"),
    ("NO", "Norway", "Europe"),
    ("OM", "Oman", "Middle East"),
    ("PK", "Pakistan", "Asia"),
    ("PW", "Palau", "Oceania"),
    ("PS", "Palestinian Territories", "Middle East"),
    ("PA", "Panama", "Latin America"),
    ("PG", "Papua New Guinea", "Oceania"),
    ("PY", "Paraguay", "Latin America"),
    ("PE", "Peru", "Latin America"),
    ("PH", "Philippines", "Asia"),
    ("PN", "Pitcairn Islands", "Oceania"),
    ("PL", "Poland", "Europe"),
    ("PT", "Portugal", "Europe"),
    ("PR", "Puerto Rico", "Latin America"),
    ("QA", "Qatar", "Middle East"),
    ("RE", "Réunion", "Africa"),
    ("RO", "Romania", "Europe"),
    ("RU", "Russia", "Europe"),
    ("RW", "Rwanda", "Africa"),
    ("WS", "Samoa", "Oceania"),
    ("SM", "San Marino", "Europe"),
    ("ST", "São Tomé & Príncipe", "Africa"),
    ("SA", "Saudi Arabia", "Middle East"),
    ("SN", "Senegal", "Africa"),
    ("RS", "Serbia", "Europe"),
    ("SC", "Seychelles", "Africa"),
    ("SL", "Sierra Leone", "Africa"),
    ("SG", "Singapore", "Asia"),
    ("SX", "Sint Maarten", "Latin America"),
    ("SK", "Slovakia", "Europe"),
    ("SI", "Slovenia", "Europe"),
    ("SB", "Solomon Islands", "Oceania"),
    ("SO", "Somalia", "Africa"),
    ("ZA", "South Africa", "Africa"),
    ("GS", "South Georgia & South Sandwich Islands", "Global"),
    ("KR", "South Korea", "Asia"),
    ("SS", "South Sudan", "Africa"),
    ("ES", "Spain", "Europe"),
    ("LK", "Sri Lanka", "Asia"),
    ("BL", "St. Barthélemy", "Latin America"),
    ("SH", "St. Helena", "Africa"),
    ("KN", "St. Kitts & Nevis", "Latin America"),
    ("LC", "St. Lucia", "Latin America"),
    ("MF", "St. Martin", "Latin America"),
    ("PM", "St. Pierre & Miquelon", "North America"),
    ("VC", "St. Vincent & Grenadines", "Latin America"),
    ("SD", "Sudan", "Africa"),
    ("SR", "Suriname", "Latin America"),
    ("SJ", "Svalbard & Jan Mayen", "Europe"),
    ("SE", "Sweden", "Europe"),
    ("CH", "Switzerland", "Europe"),
    ("SY", "Syria", "Middle East"),
    ("TW", "Taiwan", "Asia"),
    ("TJ", "Tajikistan", "Asia"),
    ("TZ", "Tanzania", "Africa"),
    ("TH", "Thailand", "Asia"),
    ("TL", "Timor-Leste", "Asia"),
    ("TG", "Togo", "Africa"),
    ("TK", "Tokelau", "Oceania"),
    ("TO", "Tonga", "Oceania"),
    ("TT", "Trinidad & Tobago", "Latin America"),
    ("TN", "Tunisia", "Africa"),
    ("TR", "Turkey", "Middle East"),
    ("TM", "Turkmenistan", "Asia"),
    ("TC", "Turks & Caicos Islands", "Latin America"),
    ("TV", "Tuvalu", "Oceania"),
    ("UM", "U.S. Outlying Islands", "Oceania"),
    ("VI", "U.S. Virgin Islands", "Latin America"),
    ("UG", "Uganda", "Africa"),
    ("UA", "Ukraine", "Europe"),
    ("AE", "United Arab Emirates", "Middle East"),
    ("GB", "United Kingdom", "Europe"),
    ("US", "United States", "North America"),
    ("UY", "Uruguay", "Latin America"),
    ("UZ", "Uzbekistan", "Asia"),
    ("VU", "Vanuatu", "Oceania"),
    ("VA", "Vatican City", "Europe"),
    ("VE", "Venezuela", "Latin America"),
    ("VN", "Vietnam", "Asia"),
    ("WF", "Wallis & Futuna", "Oceania"),
    ("EH", "Western Sahara", "Africa"),
    ("YE", "Yemen", "Middle East"),
    ("ZM", "Zambia", "Africa"),
    ("ZW", "Zimbabwe", "Africa"),
    ("GL", "Global", "Global"),
]

COUNTRIES = [
    {"code": code, "name": name, "region": region, "flag": _iso_flag(code)}
    for code, name, region in sorted(
        (c for c in _ISO_COUNTRIES if c[0] != "GL"),
        key=lambda c: __import__("unicodedata").normalize("NFKD", c[1]).encode("ascii", "ignore").decode("ascii").lower(),
    )
] + [
    {"code": "GL", "name": "Global", "region": "Global", "flag": "🌍"}
]

COUNTRY_BY_CODE = {c["code"]: c for c in COUNTRIES}
COUNTRY_BY_NAME = {c["name"].lower(): c for c in COUNTRIES}

REGIONS = [
    "Global",
    "North America",
    "Europe",
    "Asia",
    "Middle East",
    "Africa",
    "Latin America",
    "Oceania",
]

CATEGORIES = [
    {
        "slug": "world",
        "name": "World News",
        "subcategory": "International Affairs",
        "subcategories": ["International Affairs", "Global Conflicts", "Diplomacy", "United Nations", "Humanitarian"],
        "keywords": ["world", "global", "united nations", "summit", "treaty", "diplomatic", "foreign", "embassy", "bilateral"],
    },
    {
        "slug": "politics",
        "name": "Politics",
        "subcategory": "Government & Policy",
        "subcategories": ["Elections", "Government", "Parliament", "Public Policy", "International Relations"],
        "keywords": ["election", "parliament", "senate", "president", "prime minister", "minister", "policy", "government", "vote", "congress", "cabinet", "ballot", "campaign"],
    },
    {
        "slug": "sports",
        "name": "Sports",
        "subcategory": "Global Sports",
        "subcategories": ["Football", "Cricket", "Basketball", "Tennis", "Formula 1", "Motorsport", "Badminton", "Hockey", "Kabaddi", "Volleyball", "Olympics", "Esports"],
        "keywords": ["football", "soccer", "premier league", "la liga", "champions league", "serie a", "bundesliga", "ligue 1", "fifa", "uefa", "cricket", "ipl", "wicket", "innings", "test match", "nba", "basketball", "tennis", "atp", "wta", "grand slam", "badminton", "hockey", "kabaddi", "volleyball", "formula 1", "f1", "motogp", "olympics", "paralympics", "goal", "striker", "goalkeeper", "coach", "tournament", "championship", "match", "transfer"],
    },
    {
        "slug": "entertainment",
        "name": "Entertainment",
        "subcategory": "Movies, Music & OTT",
        "subcategories": ["Movies", "Music", "Celebrities", "OTT", "Television", "Hollywood", "Bollywood", "Film Festivals"],
        "keywords": ["movie", "film", "cinema", "box office", "music", "album", "concert", "actor", "actress", "celebrity", "streaming", "netflix", "ott", "television", "hollywood", "bollywood", "trailer", "grammy", "oscar", "emmy"],
    },
    {
        "slug": "education",
        "name": "Education",
        "subcategory": "Universities & Exams",
        "subcategories": ["Schools", "Universities", "Competitive Exams", "Scholarships", "Admissions", "Research", "Education Policy"],
        "keywords": ["university", "school", "college", "student", "education", "curriculum", "campus", "scholarship", "exam", "examination", "admission", "tuition", "degree", "teacher", "literacy"],
    },
    {
        "slug": "environment",
        "name": "Environment",
        "subcategory": "Climate & Wildlife",
        "subcategories": ["Climate Change", "Wildlife", "Pollution", "Conservation", "Natural Disasters", "Renewable Energy"],
        "keywords": ["climate", "carbon", "emissions", "renewable", "solar", "wind power", "forest", "deforestation", "ocean", "wildlife", "endangered", "conservation", "pollution", "biodiversity", "glacier", "sustainability"],
    },
    {
        "slug": "defence",
        "name": "Defence",
        "subcategory": "Military & Security",
        "subcategories": ["Military Developments", "Defence Technology", "Military Exercises", "Aerospace", "Naval", "Cybersecurity"],
        "keywords": ["military", "defence", "defense", "nato", "pentagon", "missile", "navy", "army", "air force", "warship", "troops", "brigade", "fighter jet", "procurement", "ceasefire", "national security"],
    },
    {
        "slug": "crime_law",
        "name": "Crime & Law",
        "subcategory": "Courts & Investigations",
        "subcategories": ["Crime Reports", "Court Judgments", "Police Investigations", "Cybercrime", "Legislation", "Constitutional Affairs"],
        "keywords": ["court", "judge", "lawsuit", "police", "trial", "verdict", "supreme court", "antitrust", "arrest", "indicted", "prosecutor", "conviction", "prison", "cybercrime", "fraud", "investigation", "legislation"],
    },
    {
        "slug": "weather",
        "name": "Weather",
        "subcategory": "Forecasts & Alerts",
        "subcategories": ["Current Conditions", "Forecasts", "Cyclones", "Floods", "Heatwaves", "Heavy Rainfall", "Snowstorms", "Droughts"],
        "keywords": ["weather", "forecast", "storm", "hurricane", "cyclone", "typhoon", "tornado", "flood", "heatwave", "rainfall", "monsoon", "snowstorm", "blizzard", "drought", "meteorological", "temperature"],
    },
    {
        "slug": "technology",
        "name": "Technology & AI",
        "subcategory": "Software, AI & Hardware",
        "subcategories": ["Software", "Cybersecurity", "Cloud Computing", "Semiconductors", "Gadgets", "Startups"],
        "keywords": ["tech", "technology", "software", "chip", "semiconductor", "cloud", "cybersecurity", "apple", "google", "microsoft", "quantum", "smartphone", "gadget", "startup", "data center"],
    },
    {
        "slug": "ai",
        "name": "AI",
        "subcategory": "Artificial Intelligence",
        "subcategories": ["Generative AI", "LLMs", "Machine Learning", "AI Agents", "AI Policy"],
        "keywords": ["artificial intelligence", "llm", "generative ai", "openai", "gemini", "claude", "neural network", "machine learning", "deep learning", "chatgpt", "ai model"],
    },
    {
        "slug": "automation",
        "name": "Automation & Robotics",
        "subcategory": "Autonomous Systems & Robotics",
        "subcategories": ["Industrial Automation", "Humanoid Robots", "Autonomous Systems", "Manufacturing Tech", "AI Agents"],
        "keywords": ["robotics", "robot", "humanoid", "automation", "autonomous", "drone", "manufacturing", "factory", "industrial", "actuator"],
    },
    {
        "slug": "travel",
        "name": "Travel & Tourism",
        "subcategory": "Aviation & Destinations",
        "subcategories": ["Tourism", "Destinations", "Airlines", "Airports", "Hotels", "Travel Advisories", "Visas"],
        "keywords": ["airline", "flight", "airport", "tourism", "tourist", "hotel", "resort", "visa", "travel", "destination", "cruise", "aviation", "passenger", "passport"],
    },
    {
        "slug": "gaming",
        "name": "Gaming & Esports",
        "subcategory": "PC, Console & Esports",
        "subcategories": ["PC Gaming", "Console Gaming", "Mobile Gaming", "Esports", "Game Launches", "Gaming Hardware"],
        "keywords": ["video game", "gaming", "esports", "playstation", "xbox", "nintendo", "steam", "console", "pc game", "gamer", "dlc", "rpg", "gpu", "twitch"],
    },
    {
        "slug": "agriculture",
        "name": "Agriculture",
        "subcategory": "Farming & Markets",
        "subcategories": ["Crop Production", "Farming", "Agricultural Markets", "Commodity Prices", "Monsoon", "Irrigation", "AgriTech"],
        "keywords": ["farm", "farmer", "farming", "crop", "grain", "agriculture", "agricultural", "harvest", "wheat", "rice", "maize", "irrigation", "fertilizer", "livestock", "dairy", "food supply"],
    },
    {
        "slug": "lifestyle",
        "name": "Lifestyle",
        "subcategory": "Culture, Food & Wellness",
        "subcategories": ["Wellness", "Fitness", "Relationships", "Fashion", "Food", "Culture", "Architecture"],
        "keywords": ["fashion", "design", "recipe", "cuisine", "wellness", "fitness", "lifestyle", "architecture", "parenting", "relationship", "yoga", "nutrition", "dining"],
    },
    {
        "slug": "business",
        "name": "Business",
        "subcategory": "Companies & Startups",
        "subcategories": ["Companies", "Startups", "Mergers & Acquisitions", "Leadership", "Retail", "Industry"],
        "keywords": ["business", "startup", "company", "ceo", "merger", "acquisition", "enterprise", "revenue", "corporate", "earnings", "ipo", "venture capital", "supply chain"],
    },
    {
        "slug": "finance",
        "name": "Finance",
        "subcategory": "Markets & Economy",
        "subcategories": ["Stock Markets", "Central Banks", "Economy", "Banking", "Cryptocurrency"],
        "keywords": ["stock", "market", "bank", "inflation", "federal reserve", "interest rate", "crypto", "bitcoin", "economy", "gdp", "investor", "bond", "currency", "imf"],
    },
    {
        "slug": "automotive",
        "name": "Automobile & Mobility",
        "subcategory": "EVs & Automotive",
        "subcategories": ["Cars", "Motorcycles", "Electric Vehicles", "Autonomous Vehicles", "Mobility"],
        "keywords": ["electric vehicle", "tesla", "car", "automaker", "carmaker", "automobile", "automotive", "motorcycle", "suv", "battery", "charging", "sedan", "self-driving"],
    },
    {
        "slug": "science",
        "name": "Science & Space",
        "subcategory": "Research & Space",
        "subcategories": ["Space Exploration", "NASA", "ISRO", "Astronomy", "Physics", "Biotechnology"],
        "keywords": ["nasa", "esa", "isro", "space", "rocket", "satellite", "telescope", "research", "study", "scientist", "physics", "biology", "astronomy", "orbit", "exoplanet", "mars"],
    },
    {
        "slug": "health",
        "name": "Health & Medicine",
        "subcategory": "Medicine & Public Health",
        "subcategories": ["Healthcare", "Medical Research", "Public Health", "Hospitals", "Pharmaceuticals", "Outbreaks"],
        "keywords": ["health", "medical", "hospital", "vaccine", "disease", "who", "cancer", "biotech", "clinical", "patient", "doctor", "drug", "fda", "outbreak", "pandemic"],
    },
    {
        "slug": "human_stories",
        "name": "Human Stories & Disasters",
        "subcategory": "Humanitarian & Rescue",
        "subcategories": ["Rescue Operations", "Accidents", "Missing Persons", "Humanitarian Crises", "Earthquakes", "Community"],
        "keywords": ["rescue", "missing person", "tragedy", "humanitarian", "survivor", "earthquake", "landslide", "crash", "fatalities", "evacuation", "relief", "refugee", "memorial"],
    },
    {
        "slug": "awards",
        "name": "Awards & Events",
        "subcategory": "Ceremonies & Festivals",
        "subcategories": ["International Awards", "Cultural Festivals", "Global Events", "Conferences", "Exhibitions"],
        "keywords": ["award", "ceremony", "nobel", "pulitzer", "festival", "expo", "parade", "celebration", "honour", "honor", "winner", "laureate"],
    },
]

CATEGORY_BY_SLUG = {c["slug"]: c for c in CATEGORIES}

SPORTS_COMPETITIONS = [
    {"code": "eng.1", "name": "English Premier League", "sport": "football", "country": "GB", "gender": "men"},
    {"code": "esp.1", "name": "La Liga", "sport": "football", "country": "ES", "gender": "men"},
    {"code": "ita.1", "name": "Serie A", "sport": "football", "country": "IT", "gender": "men"},
    {"code": "ger.1", "name": "Bundesliga", "sport": "football", "country": "DE", "gender": "men"},
    {"code": "fra.1", "name": "Ligue 1", "sport": "football", "country": "FR", "gender": "men"},
    {"code": "uefa.champions", "name": "UEFA Champions League", "sport": "football", "country": "GL", "gender": "men"},
    {"code": "uefa.europa", "name": "UEFA Europa League", "sport": "football", "country": "GL", "gender": "men"},
    {"code": "eng.w.1", "name": "Women's Super League", "sport": "football", "country": "GB", "gender": "women"},
    {"code": "usa.1", "name": "MLS", "sport": "football", "country": "US", "gender": "men"},
    {"code": "ksa.1", "name": "Saudi Pro League", "sport": "football", "country": "SA", "gender": "men"},
    {"code": "ind.1", "name": "Indian Super League", "sport": "football", "country": "IN", "gender": "men"},
    {"code": "fifa.world", "name": "FIFA World Cup", "sport": "football", "country": "GL", "gender": "men"},
    {"code": "cricket", "name": "International & Franchise Cricket", "sport": "cricket", "country": "GL", "gender": "mixed"},
    {"code": "nba", "name": "NBA", "sport": "basketball", "country": "US", "gender": "men"},
    {"code": "atp", "name": "ATP Tour", "sport": "tennis", "country": "GL", "gender": "men"},
    {"code": "f1", "name": "Formula 1", "sport": "motorsport", "country": "GL", "gender": "mixed"},
]

EDITORIAL_LABELS = [
    "Breaking",
    "Trending",
    "Developing",
    "Analysis",
    "Opinion",
    "Fact-check",
    "Live Updates",
]

LANGUAGES = [
    {"code": "en", "name": "English"},
    {"code": "ta", "name": "Tamil (தமிழ்)"},
    {"code": "hi", "name": "Hindi (हिन्दी)"},
    {"code": "te", "name": "Telugu (తెలుగు)"},
    {"code": "ja", "name": "Japanese (日本語)"},
    {"code": "fr", "name": "French (Français)"},
    {"code": "de", "name": "German (Deutsch)"},
    {"code": "es", "name": "Spanish (Español)"},
    {"code": "ar", "name": "Arabic (العربية)"},
    {"code": "pt", "name": "Portuguese (Português)"},
    {"code": "ko", "name": "Korean (한국어)"},
    {"code": "zh", "name": "Chinese (中文)"},
]

LANGUAGE_BY_CODE = {l["code"]: l for l in LANGUAGES}


def detect_country_and_region(text: str, hint_country: str = "") -> tuple[str, str, str]:
    """Return (country_code, country_name, region)."""
    if hint_country:
        up = hint_country.strip().upper()
        if up in COUNTRY_BY_CODE:
            c = COUNTRY_BY_CODE[up]
            return c["code"], c["name"], c["region"]
        low = hint_country.strip().lower()
        if low in COUNTRY_BY_NAME:
            c = COUNTRY_BY_NAME[low]
            return c["code"], c["name"], c["region"]

    low_text = f" {text.lower()} "
    country_hints = {
        "US": ["united states", "u.s.", "washington", "white house", "new york", "california", "pentagon"],
        "IN": ["india", "new delhi", "mumbai", "bengaluru", "chennai", "isro"],
        "GB": ["uk", "britain", "united kingdom", "london", "bbc", "downing street"],
        "DE": ["germany", "berlin", "frankfurt", "munich", "deutsche welle"],
        "FR": ["france", "paris", "macron"],
        "JP": ["japan", "tokyo", "nikkei"],
        "CN": ["china", "beijing", "shanghai"],
        "AE": ["uae", "dubai", "abu dhabi"],
        "QA": ["qatar", "doha", "al jazeera"],
        "AU": ["australia", "sydney", "canberra"],
        "CA": ["canada", "ottawa", "toronto"],
        "BR": ["brazil", "brasilia", "sao paulo"],
        "UA": ["ukraine", "kyiv"],
        "SG": ["singapore"],
        "KR": ["south korea", "seoul"],
    }
    for code, words in country_hints.items():
        if any(w in low_text for w in words):
            c = COUNTRY_BY_CODE[code]
            return c["code"], c["name"], c["region"]

    return "GL", "Global", "Global"


_SPORTS_SUBCATEGORY_KEYWORDS = [
    ("Cricket", ["cricket", "ipl", "bcci", "wicket", "innings", "test match", "t20", "odi"]),
    ("Football", ["football", "soccer", "premier league", "la liga", "champions league", "serie a", "bundesliga", "ligue 1", "fifa", "uefa", "mls", "striker", "goalkeeper"]),
    ("Basketball", ["nba", "wnba", "basketball", "euroleague"]),
    ("Tennis", ["tennis", "atp", "wta", "wimbledon", "us open", "french open", "australian open", "grand slam"]),
    ("Formula 1", ["formula 1", "f1", "grand prix", "verstappen", "hamilton", "ferrari"]),
    ("Motorsport", ["motogp", "nascar", "indycar", "rally", "motorsport"]),
    ("Badminton", ["badminton", "bwf", "shuttlecock"]),
    ("Hockey", ["hockey", "nhl", "fih"]),
    ("Kabaddi", ["kabaddi", "pro kabaddi"]),
    ("Volleyball", ["volleyball"]),
    ("Olympics", ["olympics", "olympic", "paralympic", "ioc"]),
    ("Esports", ["esports", "esport"]),
]


def _detect_subcategory(slug: str, low_text: str, default_sub: str) -> str:
    if slug == "sports":
        for sub_name, kws in _SPORTS_SUBCATEGORY_KEYWORDS:
            if any(kw in low_text for kw in kws):
                return sub_name
    return default_sub


def classify_category_rich(text: str, hint_category: str = "") -> tuple[str, str, str, list[str], float]:
    """
    Classify an article into (primary_slug, primary_name, subcategory, secondary_slugs, confidence).
    Generic wire hints like 'world' allow keyword scoring to promote specialized topics.
    """
    low = f" {(text or '').lower()} "
    hint_slug = ""
    if hint_category:
        cand = hint_category.strip().lower().replace(" & ", "_").replace(" ", "_")
        alias_map = {
            "tech": "technology",
            "automobiles": "automotive",
            "travel_tourism": "travel",
            "gaming_esports": "gaming",
            "business_finance": "business",
            "science_space": "science",
            "health_medicine": "health",
            "automation_robotics": "automation",
            "awards_events": "awards",
        }
        cand = alias_map.get(cand, cand)
        if cand in CATEGORY_BY_SLUG:
            hint_slug = cand

    scores: list[tuple[int, dict]] = []
    for cat in CATEGORIES:
        hits = 0
        for kw in cat["keywords"]:
            if len(kw) <= 3:
                if f" {kw} " in low:
                    hits += 1
            elif kw in low:
                hits += 1
        if hits > 0 and cat["slug"] != "world":
            scores.append((hits, cat))

    scores.sort(key=lambda x: x[0], reverse=True)

    if hint_slug and hint_slug != "world":
        primary_cat = CATEGORY_BY_SLUG[hint_slug]
        secondary = [c["slug"] for _, c in scores if c["slug"] != hint_slug][:3]
        confidence = min(0.98, 0.78 + 0.05 * (scores[0][0] if scores else 1))
    elif scores:
        primary_cat = scores[0][1]
        secondary = [c["slug"] for _, c in scores[1:4] if c["slug"] != primary_cat["slug"]]
        confidence = min(0.95, 0.65 + 0.08 * scores[0][0])
    else:
        primary_cat = CATEGORY_BY_SLUG["world"]
        secondary = []
        confidence = 0.6

    subcat = _detect_subcategory(primary_cat["slug"], low, primary_cat["subcategory"])
    return primary_cat["slug"], primary_cat["name"], subcat, secondary, round(confidence, 2)


def classify_category(text: str, hint_category: str = "") -> tuple[str, str, str]:
    """Return (category_slug, category_name, subcategory)."""
    slug, name, subcat, _, _ = classify_category_rich(text, hint_category)
    return slug, name, subcat


def classify_editorial_labels(text: str, category_name: str, is_breaking: bool, is_trending: bool) -> list[str]:
    """Generate structured editorial labels without conflating them with verification."""
    labels = [category_name]
    low = text.lower()
    if is_breaking:
        labels.append("Breaking")
    if is_trending:
        labels.append("Trending")
    if any(w in low for w in ["developing", "latest", "update"]):
        labels.append("Developing")
    if any(w in low for w in ["analysis", "explainer", "why it matters", "deep dive"]):
        labels.append("Analysis")
    if any(w in low for w in ["opinion", "editorial", "commentary"]):
        labels.append("Opinion")
    if any(w in low for w in ["fact check", "fact-check", "debunk", "verify"]):
        labels.append("Fact-check")
    if any(w in low for w in ["live", "minute-by-minute"]):
        labels.append("Live Updates")
    # Deduplicate preserving order
    seen = set()
    return [x for x in labels if not (x in seen or seen.add(x))]
