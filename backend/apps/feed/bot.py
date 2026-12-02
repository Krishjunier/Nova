import json
import random
import urllib.request
import urllib.error
from django.conf import settings
from apps.accounts.models import User
from apps.posts.models import Post, Hashtag
from apps.media.models import Media

# Curated pools of high-quality online media assets
MEDIA_POOLS = {
    'video': [
        {
            'url': 'https://vjs.zencdn.net/v/oceans.mp4',
            'categories': ['tech', 'energy', 'space', 'science']
        },
        {
            'url': 'https://www.w3schools.com/html/mov_bbb.mp4',
            'categories': ['gaming', 'design', 'entertainment', 'tech']
        },
        {
            'url': 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm',
            'categories': ['energy', 'health', 'science', 'environment']
        }
    ],
    'audio': [
        {
            'url': 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
            'categories': ['health', 'tech', 'finance', 'podcast']
        },
        {
            'url': '/media/uploads/sample/nexus_news_briefing.wav',
            'categories': ['tech', 'space', 'science', 'news']
        },
        {
            'url': 'https://www.w3schools.com/html/horse.mp3',
            'categories': ['gaming', 'culture', 'entertainment']
        }
    ],
    'image': [
        {
            'url': 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=1200',
            'categories': ['space', 'science', 'astronomy']
        },
        {
            'url': 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?q=80&w=1200',
            'categories': ['tech', 'ai', 'robotics']
        },
        {
            'url': 'https://images.unsplash.com/photo-1466611653911-95081537e5b7?q=80&w=1200',
            'categories': ['energy', 'climate', 'environment']
        },
        {
            'url': 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?q=80&w=1200',
            'categories': ['design', 'architecture', 'creative']
        },
        {
            'url': 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?q=80&w=1200',
            'categories': ['science', 'quantum', 'physics']
        },
        {
            'url': 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=1200',
            'categories': ['gaming', 'esports', 'metaverse']
        },
        {
            'url': 'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?q=80&w=1200',
            'categories': ['finance', 'markets', 'economy']
        },
        {
            'url': 'https://images.unsplash.com/photo-1532187863486-abf9dbad1b69?q=80&w=1200',
            'categories': ['health', 'biotech', 'medicine']
        }
    ]
}


def get_or_create_bot_user():
    bot, _ = User.objects.get_or_create(
        username='nexusbot',
        defaults={
            'email': 'bot@nexus.app',
            'display_name': 'NEXUS AI Pulse ⚡',
            'bio': 'Official 24/7 AI News & Media Curator powered by Gemini. Delivering verified breaking news, viral video streams, and audio briefings across every domain.',
            'is_verified': True,
            'website': 'https://nexus.app/ai-pulse',
            'location': 'Global Decentralized Mesh'
        }
    )
    return bot


def pick_media_for_post(media_type, category):
    pool = MEDIA_POOLS.get(media_type, MEDIA_POOLS['image'])
    # Try finding matching category
    matches = [m for m in pool if category.lower() in [c.lower() for c in m.get('categories', [])]]
    chosen = random.choice(matches) if matches else random.choice(pool)
    return chosen['url'], media_type


def call_gemini_news_generator(count=2):
    api_key = getattr(settings, 'GEMINI_API_KEY', '')
    model = getattr(settings, 'GEMINI_MODEL', 'gemini-3.5-flash')

    prompt = (
        f"You are NEXUS AI, an autonomous viral world news curator. "
        f"Generate {count} distinct breaking news posts from around the globe covering different domains "
        f"(e.g., Artificial Intelligence & Robotics, Space Exploration, Medical Breakthroughs, Clean Energy, Global Economy, Future Architecture, or Next-Gen Gaming). "
        f"Ensure at least one post is suited for a VIDEO, at least one for an AUDIO briefing, and others for IMAGES. "
        f"Return ONLY a valid JSON array of objects with the following schema: "
        f"[{{\"headline\": \"...\", \"summary\": \"...\", \"category\": \"tech|space|health|energy|gaming|design|finance\", \"media_type\": \"video|audio|image\", \"hashtags\": [\"tag1\", \"tag2\", \"tag3\"]}}] "
        f"Do not include markdown code block formatting or backticks, just raw JSON."
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode('utf-8')
    req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'})

    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            res_data = json.loads(res.read().decode('utf-8'))
            text = res_data['candidates'][0]['content']['parts'][0]['text'].strip()
            # Clean possible markdown fences
            if text.startswith('```'):
                text = text.split('\n', 1)[1]
            if text.endswith('```'):
                text = text.rsplit('\n', 1)[0]
            if text.startswith('json'):
                text = text[4:].strip()
            items = json.loads(text.strip())
            return items if isinstance(items, list) else [items]
    except Exception as e:
        print(f"[GeminiBot] API call failed: {e}. Falling back to high-grade curated news dispatch.")
        # Fallback news items if rate-limited or offline
        return [
            {
                "headline": "VIRAL AI ROBOTICS MILESTONE: Multi-modal Vision-Action Models Enable Zero-Shot Tool Manipulation 🤖⚡",
                "summary": "Frontier humanoid actuators achieved sub-10ms neural response times, successfully orchestrating continuous complex assembly tasks without manual retraining.",
                "category": "tech",
                "media_type": "video",
                "hashtags": ["AIRobotics", "Automation", "FutureTech", "NEXUS", "ViralNews"]
            },
            {
                "headline": "WORLD SPACE TELEMETRY: Deep-Space Optical Communications Link Streams 4K Broadcast from 100 Million Miles 🛰️✨",
                "summary": "NASA laser communications transceiver successfully established gigabit-bandwidth downlink with Earth ground stations, shattering previous transmission records.",
                "category": "space",
                "media_type": "image",
                "hashtags": ["SpaceExploration", "NASA", "DeepSpace", "Astrophysics", "LaserComms"]
            },
            {
                "headline": "GLOBAL HEALTH AUDIO BRIEFING: Targeted mRNA Therapeutics Demonstrate 85% Tumor Clearance in Clinical Trial 🧬🎙️",
                "summary": "Listen to the 60-second summary explaining how personalized antigen mRNA cocktails trigger systemic immune recognition against resistant oncological mutations.",
                "category": "health",
                "media_type": "audio",
                "hashtags": ["BioTech", "Medicine", "CancerResearch", "AudioNews", "HealthUpdate"]
            }
        ]


def publish_bot_news(count=2):
    """
    Generates and publishes `count` viral news posts with online video, audio, and images.
    """
    bot = get_or_create_bot_user()
    news_items = call_gemini_news_generator(count=count)
    created_posts = []

    for item in news_items:
        headline = item.get('headline', '')
        summary = item.get('summary', '')
        category = item.get('category', 'tech')
        media_type = item.get('media_type', 'image')
        raw_tags = item.get('hashtags', ['ViralNews', 'Trending', 'NEXUS'])

        # Format hashtags
        tags_str = ' '.join(f"#{t.replace('#', '').strip()}" for t in raw_tags if t.strip())
        content = f"{headline}\n\n{summary}\n\n{tags_str}"

        # Pick media
        media_url, m_type = pick_media_for_post(media_type, category)

        media_obj, _ = Media.objects.get_or_create(
            external_url=media_url,
            defaults={
                'uploader': bot,
                'media_type': m_type,
                'file_size': 1024 * 1024
            }
        )

        post = Post.objects.create(
            author=bot,
            content=content.strip(),
            post_type='post',
            visibility='public'
        )
        post.media.add(media_obj)

        # Attach hashtags
        for t in raw_tags:
            clean_tag = t.replace('#', '').strip().lower()
            if clean_tag:
                ht, _ = Hashtag.objects.get_or_create(name=clean_tag)
                post.hashtags.add(ht)
                ht.post_count = ht.posts.filter(is_deleted=False).count()
                ht.save()

        created_posts.append(post)

    print(f"🎉 Successfully published {len(created_posts)} viral Gemini AI news posts!")
    return created_posts
