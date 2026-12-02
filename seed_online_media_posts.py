import os
import sys

sys.path.insert(0, 'd:/x_rea/nexus/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
import django
django.setup()

from apps.accounts.models import User
from apps.posts.models import Post, Hashtag
from apps.media.models import Media

def run():
    print("🚀 Seeding Online Audio, Video, and Domain Posts...")

    alice = User.objects.get(username='alice')
    bob = User.objects.get(username='bob')
    carol = User.objects.get(username='carol')
    admin = User.objects.get(username='admin')

    posts_data = [
        {
            "author": alice,
            "content": "MARINE ROBOTICS & OCEAN EXPLORATION: Autonomous sub-surface gliders powered by thermal gradient engines map uncharted hydrothermal vent ecosystems at 4,000m depth. Watch the footage! 🌊🤖 #Robotics #OceanTech #AI #DeepSea #Engineering",
            "media_type": "video",
            "url": "https://vjs.zencdn.net/v/oceans.mp4",
        },
        {
            "author": bob,
            "content": "ASTRONOMY & DEEP SPACE: James Webb Space Telescope captures earliest known hyper-luminous quasar at redshift z=7.5, revealing unexpected rapid supermassive black hole seeding mechanisms. 🌌🔭 #SpaceNews #Astronomy #JWST #Cosmology #Astrophysics",
            "media_type": "image",
            "url": "https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=1200",
        },
        {
            "author": carol,
            "content": "GLOBAL HEALTH & BIOTECH PODCAST: Listen to the weekly 3-minute audio briefing on the newly approved CRISPR gene-editing therapies targeting sickle-cell disease and personalized oncological mRNA vaccines. 🧬🎙️ #BioTech #CRISPR #Medicine #Healthcare #GeneEditing",
            "media_type": "audio",
            "url": "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        },
        {
            "author": admin,
            "content": "ENERGY TRANSITION REPORT: Global installed grid-scale battery storage capacity grew by 140% year-over-year, enabling 24/7 continuous baseload delivery from offshore wind and solar corridors. ⚡🌱 #CleanEnergy #Sustainability #ClimateTech #Solar #WindPower",
            "media_type": "image",
            "url": "https://images.unsplash.com/photo-1466611653911-95081537e5b7?q=80&w=1200",
        },
        {
            "author": bob,
            "content": "ENTERTAINMENT & GRAPHICS TECH: Real-time neural rendering and procedural character animation demonstration running at 120 FPS. Check out the physics-based lighting simulation clip below! 🎬🐰 #CGI #3DAnimation #VFX #DigitalArt #TechArt",
            "media_type": "video",
            "url": "https://www.w3schools.com/html/mov_bbb.mp4",
        },
        {
            "author": carol,
            "content": "DESIGN & ARCHITECTURE INSIGHT: Biophilic modular timber high-rises with integrated greywater phytoremediation are transforming low-carbon municipal design. 🏛️🌿 #Architecture #Design #UrbanPlanning #SustainableDesign #ModernArchitecture",
            "media_type": "image",
            "url": "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?q=80&w=1200",
        },
        {
            "author": alice,
            "content": "EMBODIED AI UPDATE: Humanoid bipedal platforms demonstrate zero-shot generalization across 50 diverse mechanical assembly tasks with multi-modal vision-language-action foundation models. 🤖🦾 #ArtificialIntelligence #Robotics #Cybernetics #FutureTech",
            "media_type": "image",
            "url": "https://images.unsplash.com/photo-1485827404703-89b55fcc595e?q=80&w=1200",
        },
        {
            "author": admin,
            "content": "ESPORTS & GAMING CULTURE: World Championship finals draw over 80 million concurrent viewers as spatial holographic broadcasts roll out across arena venues. 🎮🏆 #Gaming #Esports #GameDev #VirtualWorlds #GamingCommunity",
            "media_type": "image",
            "url": "https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=1200",
        }
    ]

    for item in posts_data:
        # Create media
        media_obj, _ = Media.objects.get_or_create(
            external_url=item["url"],
            defaults={
                "uploader": item["author"],
                "media_type": item["media_type"],
                "file_size": 1024 * 1024
            }
        )

        # Create post
        post_obj, created = Post.objects.get_or_create(
            author=item["author"],
            content=item["content"]
        )
        post_obj.media.add(media_obj)

        # Process hashtags
        words = post_obj.content.split()
        for word in words:
            if word.startswith('#') and len(word) > 1:
                clean_tag = word[1:].lower().strip('.,!?')
                if clean_tag:
                    ht, _ = Hashtag.objects.get_or_create(name=clean_tag)
                    post_obj.hashtags.add(ht)
                    ht.post_count = ht.posts.filter(is_deleted=False).count()
                    ht.save()

    print("✅ All 8 cross-domain posts with online video, audio, and images seeded successfully!")

if __name__ == '__main__':
    run()
