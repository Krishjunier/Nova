"""
Standardized global country, region, category, language, and editorial label metadata
for NEXUS AI PULSE.
"""

COUNTRIES = [
    {"code": "US", "name": "United States", "region": "North America", "flag": "🇺🇸"},
    {"code": "CA", "name": "Canada", "region": "North America", "flag": "🇨🇦"},
    {"code": "MX", "name": "Mexico", "region": "Latin America", "flag": "🇲🇽"},
    {"code": "BR", "name": "Brazil", "region": "Latin America", "flag": "🇧🇷"},
    {"code": "AR", "name": "Argentina", "region": "Latin America", "flag": "🇦🇷"},
    {"code": "CO", "name": "Colombia", "region": "Latin America", "flag": "🇨🇴"},
    {"code": "GB", "name": "United Kingdom", "region": "Europe", "flag": "🇬🇧"},
    {"code": "DE", "name": "Germany", "region": "Europe", "flag": "🇩🇪"},
    {"code": "FR", "name": "France", "region": "Europe", "flag": "🇫🇷"},
    {"code": "IT", "name": "Italy", "region": "Europe", "flag": "🇮🇹"},
    {"code": "ES", "name": "Spain", "region": "Europe", "flag": "🇪🇸"},
    {"code": "NL", "name": "Netherlands", "region": "Europe", "flag": "🇳🇱"},
    {"code": "SE", "name": "Sweden", "region": "Europe", "flag": "🇸🇪"},
    {"code": "CH", "name": "Switzerland", "region": "Europe", "flag": "🇨🇭"},
    {"code": "UA", "name": "Ukraine", "region": "Europe", "flag": "🇺🇦"},
    {"code": "PL", "name": "Poland", "region": "Europe", "flag": "🇵🇱"},
    {"code": "IN", "name": "India", "region": "Asia", "flag": "🇮🇳"},
    {"code": "JP", "name": "Japan", "region": "Asia", "flag": "🇯🇵"},
    {"code": "CN", "name": "China", "region": "Asia", "flag": "🇨🇳"},
    {"code": "KR", "name": "South Korea", "region": "Asia", "flag": "🇰🇷"},
    {"code": "SG", "name": "Singapore", "region": "Asia", "flag": "🇸🇬"},
    {"code": "ID", "name": "Indonesia", "region": "Asia", "flag": "🇮🇩"},
    {"code": "PK", "name": "Pakistan", "region": "Asia", "flag": "🇵🇰"},
    {"code": "VN", "name": "Vietnam", "region": "Asia", "flag": "🇻🇳"},
    {"code": "AE", "name": "United Arab Emirates", "region": "Middle East", "flag": "🇦🇪"},
    {"code": "SA", "name": "Saudi Arabia", "region": "Middle East", "flag": "🇸🇦"},
    {"code": "QA", "name": "Qatar", "region": "Middle East", "flag": "🇶🇦"},
    {"code": "IL", "name": "Israel", "region": "Middle East", "flag": "🇮🇱"},
    {"code": "TR", "name": "Turkey", "region": "Middle East", "flag": "🇹🇷"},
    {"code": "ZA", "name": "South Africa", "region": "Africa", "flag": "🇿🇦"},
    {"code": "NG", "name": "Nigeria", "region": "Africa", "flag": "🇳🇬"},
    {"code": "KE", "name": "Kenya", "region": "Africa", "flag": "🇰🇪"},
    {"code": "EG", "name": "Egypt", "region": "Africa", "flag": "🇪🇬"},
    {"code": "AU", "name": "Australia", "region": "Oceania", "flag": "🇦🇺"},
    {"code": "NZ", "name": "New Zealand", "region": "Oceania", "flag": "🇳🇿"},
    {"code": "GL", "name": "Global", "region": "Global", "flag": "🌍"},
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
    {"slug": "world", "name": "World", "subcategory": "International Affairs", "keywords": ["world", "global", "un", "summit", "treaty", "diplomatic", "foreign"]},
    {"slug": "politics", "name": "Politics", "subcategory": "Government & Policy", "keywords": ["election", "parliament", "senate", "president", "minister", "policy", "government", "vote", "congress"]},
    {"slug": "business", "name": "Business", "subcategory": "Companies & Startups", "keywords": ["startup", "company", "ceo", "merger", "acquisition", "enterprise", "revenue", "corporate"]},
    {"slug": "finance", "name": "Finance", "subcategory": "Markets & Economy", "keywords": ["stock", "market", "bank", "inflation", "fed", "crypto", "economy", "gdp", "rate", "investor"]},
    {"slug": "technology", "name": "Technology", "subcategory": "Software & Hardware", "keywords": ["tech", "software", "chip", "semiconductor", "cloud", "cyber", "apple", "google", "microsoft", "quantum"]},
    {"slug": "ai", "name": "AI", "subcategory": "Artificial Intelligence", "keywords": ["ai", "artificial intelligence", "llm", "generative", "openai", "gemini", "model", "neural", "robotics"]},
    {"slug": "science", "name": "Science", "subcategory": "Research & Space", "keywords": ["nasa", "space", "research", "study", "scientist", "physics", "biology", "astronomy", "orbit"]},
    {"slug": "health", "name": "Health", "subcategory": "Medicine & Public Health", "keywords": ["health", "medical", "hospital", "vaccine", "disease", "who", "cancer", "biotech", "clinical"]},
    {"slug": "sports", "name": "Sports", "subcategory": "Global Sports", "keywords": ["football", "soccer", "cricket", "nba", "olympics", "tennis", "championship", "match", "fifa", "f1"]},
    {"slug": "entertainment", "name": "Entertainment", "subcategory": "Film, Music & Culture", "keywords": ["movie", "film", "music", "award", "oscar", "album", "actor", "streaming", "netflix"]},
    {"slug": "education", "name": "Education", "subcategory": "Universities & Learning", "keywords": ["university", "school", "student", "education", "curriculum", "campus", "scholarship"]},
    {"slug": "environment", "name": "Environment", "subcategory": "Climate & Energy", "keywords": ["climate", "carbon", "renewable", "solar", "emissions", "forest", "ocean", "sustainability"]},
    {"slug": "defence", "name": "Defence", "subcategory": "Military & Security", "keywords": ["military", "defence", "defense", "nato", "security", "missile", "navy", "army"]},
    {"slug": "crime_law", "name": "Crime & Law", "subcategory": "Courts & Justice", "keywords": ["court", "judge", "lawsuit", "police", "trial", "verdict", "supreme court", "antitrust"]},
    {"slug": "weather", "name": "Weather", "subcategory": "Climate Events & Alerts", "keywords": ["storm", "hurricane", "flood", "earthquake", "heatwave", "wildfire", "cyclone", "weather"]},
    {"slug": "automotive", "name": "Automotive", "subcategory": "EVs & Mobility", "keywords": ["ev", "electric vehicle", "tesla", "car", "auto", "battery", "autonomous"]},
    {"slug": "travel", "name": "Travel", "subcategory": "Aviation & Tourism", "keywords": ["airline", "flight", "airport", "tourism", "hotel", "visa", "travel"]},
    {"slug": "gaming", "name": "Gaming", "subcategory": "Games & Esports", "keywords": ["game", "gaming", "esports", "playstation", "xbox", "nintendo", "steam"]},
    {"slug": "agriculture", "name": "Agriculture", "subcategory": "Food & Farming", "keywords": ["farm", "crop", "grain", "agriculture", "harvest", "food supply", "wheat"]},
    {"slug": "lifestyle", "name": "Lifestyle", "subcategory": "Culture & Living", "keywords": ["fashion", "design", "food", "wellness", "lifestyle", "architecture"]},
]

CATEGORY_BY_SLUG = {c["slug"]: c for c in CATEGORIES}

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


def classify_category(text: str, hint_category: str = "") -> tuple[str, str, str]:
    """Return (category_slug, category_name, subcategory)."""
    if hint_category:
        slug = hint_category.strip().lower().replace(" & ", "_").replace(" ", "_")
        if slug in CATEGORY_BY_SLUG:
            c = CATEGORY_BY_SLUG[slug]
            return c["slug"], c["name"], c["subcategory"]

    low = text.lower()
    best_cat = CATEGORY_BY_SLUG["world"]
    best_hits = 0
    for cat in CATEGORIES:
        hits = sum(1 for kw in cat["keywords"] if kw in low)
        if hits > best_hits:
            best_hits = hits
            best_cat = cat
    return best_cat["slug"], best_cat["name"], best_cat["subcategory"]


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
