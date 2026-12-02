import re

HASHTAG_REGEX = re.compile(r'#(\w+)', re.UNICODE)

def extract_hashtags(text: str) -> list[str]:
    if not text:
        return []
    matches = HASHTAG_REGEX.findall(text)
    return list(dict.fromkeys([tag.lower() for tag in matches]))
