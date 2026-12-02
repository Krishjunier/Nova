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
    print("Seeding Latest News posts with Image, Video, and Audio...")
    alice = User.objects.get(username='alice')
    bob = User.objects.get(username='bob')
    carol = User.objects.get(username='carol')
    admin = User.objects.get(username='admin')

    # Media 1: Image
    m_img1, _ = Media.objects.get_or_create(
        file='uploads/sample/quantum_tech_news.png',
        defaults={
            'uploader': alice,
            'media_type': 'image',
            'file_size': os.path.getsize('d:/x_rea/nexus/backend/media_files/uploads/sample/quantum_tech_news.png'),
            'width': 1200,
            'height': 675
        }
    )

    # Media 2: Video
    m_vid, _ = Media.objects.get_or_create(
        file='uploads/sample/sample_space_clip.mp4',
        defaults={
            'uploader': bob,
            'media_type': 'video',
            'file_size': os.path.getsize('d:/x_rea/nexus/backend/media_files/uploads/sample/sample_space_clip.mp4'),
            'width': 640,
            'height': 360
        }
    )

    # Media 3: Audio
    m_aud, _ = Media.objects.get_or_create(
        file='uploads/sample/nexus_news_briefing.wav',
        defaults={
            'uploader': carol,
            'media_type': 'audio',
            'file_size': os.path.getsize('d:/x_rea/nexus/backend/media_files/uploads/sample/nexus_news_briefing.wav')
        }
    )

    # Media 4: AI Image
    m_img2, _ = Media.objects.get_or_create(
        file='uploads/sample/ai_agents_news.png',
        defaults={
            'uploader': admin,
            'media_type': 'image',
            'file_size': os.path.getsize('d:/x_rea/nexus/backend/media_files/uploads/sample/ai_agents_news.png'),
            'width': 1200,
            'height': 675
        }
    )

    # Post 1: Quantum News (Image)
    p1, _ = Post.objects.get_or_create(
        author=alice,
        content="BREAKING TECH: Researchers announce a major quantum superconductivity milestone today! New topological qubit designs achieved a 100x reduction in logical error rates under room-pressure cryogenic benchmarks. Here is the architecture overview. ⚛️💻 #QuantumComputing #TechNews #Breakthrough #NEXUS",
    )
    p1.media.add(m_img1)

    # Post 2: Space Discovery (Video)
    p2, _ = Post.objects.get_or_create(
        author=bob,
        content="SPACE & SCIENCE DISCOVERY: High-resolution orbital telemetry confirmation received from Europa Clipper during its initial deployment maneuver! Check out the recorded capture sequence below. 🛰️✨ #SpaceNews #NASA #Science #Astrophysics #Astronomy",
    )
    p2.media.add(m_vid)

    # Post 3: Audio News (Audio)
    p3, _ = Post.objects.get_or_create(
        author=carol,
        content="NEXUS DAILY PODCAST / AUDIO BRIEFING (Nov 2026): Tune in to our 60-second audio summary on autonomous multi-agent workflows, frontier model evaluations, and the open-source developer roadmap. Listen to the track below! 🎙️🔊 #Podcast #AudioNews #AINews #TechAudio",
    )
    p3.media.add(m_aud)

    # Post 4: AI Frontier News (Image)
    p4, _ = Post.objects.get_or_create(
        author=admin,
        content="NEXUS GLOBAL DISPATCH: Frontier AI labs release comprehensive benchmarks on autonomous agent architectures. Key findings include massive efficiency gains in structured reasoning and multi-tool orchestration. 🌐📊 #ArtificialIntelligence #TechTrends #AINews #FutureOfWork",
    )
    p4.media.add(m_img2)

    # Process hashtags for all posts
    for post in [p1, p2, p3, p4]:
        words = post.content.split()
        for word in words:
            if word.startswith('#') and len(word) > 1:
                clean_tag = word[1:].lower().strip('.,!?')
                if clean_tag:
                    ht, _ = Hashtag.objects.get_or_create(name=clean_tag)
                    post.hashtags.add(ht)
                    ht.post_count = ht.posts.filter(is_deleted=False).count()
                    ht.save()

    print("News posts seeded successfully with Image, Video, and Audio!")

if __name__ == '__main__':
    run()
