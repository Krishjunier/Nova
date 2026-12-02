import os
import sys
from datetime import datetime, timezone, timedelta

# Ensure settings are loaded
backend_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, backend_dir)
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')

from apps.messaging.mongodb_client import (
    get_db,
    get_or_create_conversation,
    save_message,
    vote_poll,
    rsvp_event,
    add_reaction,
)

def seed_rich_2way_conversation():
    print("Connecting to MongoDB Atlas cluster...")
    db = get_db()
    print("Database handle obtained. Initializing 2-way conversation between Alice and Bob...")

    alice = {
        'id': 'alice-id',
        'username': 'alice',
        'display_name': 'Alice Walker 🚀',
        'avatar': 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=250',
    }

    bob = {
        'id': 'bob-id',
        'username': 'bob',
        'display_name': 'Bob Vance ⚡',
        'avatar': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=250',
    }

    # Clean old demo conversation if any
    db['conversations'].delete_many({'participants': {'$all': ['alice', 'bob']}})
    conv = get_or_create_conversation('alice', 'bob', alice, bob)
    conv_id = conv['id']
    print(f"Conversation initialized with ID: {conv_id}")

    # Clean old messages for this conversation
    db['messages'].delete_many({'conversation_id': conv_id})

    # Message 1: Text message from Alice
    save_message(
        conv_id=conv_id,
        sender=alice,
        content="Hey Bob! Welcome to the new NEXUS multi-media messaging hub. Did you see the latest robotics release?",
        msg_type='text'
    )

    # Message 2: Text message + Emojis from Bob
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="Hey Alice! 👋 Absolutely mind-blowing stuff 🔥🤖! I've been testing all the new attachment capabilities.",
        msg_type='text'
    )

    # Message 3: Image attachment from Alice
    save_message(
        conv_id=conv_id,
        sender=alice,
        content="Check out this ultra high-res capture of the new robotic laboratory in Zurich:",
        msg_type='image',
        attachments=[{
            'type': 'image',
            'url': 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?q=80&w=1200',
            'title': 'Autonomous Robotics Lab',
            'data': {'aspect_ratio': '16:9'}
        }]
    )

    # Message 4: GIF attachment from Bob
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="That lab setup looks unreal! 🤯",
        msg_type='gif',
        attachments=[{
            'type': 'gif',
            'url': 'https://media.giphy.com/media/26tn3334mVoVClhop/giphy.gif',
            'title': 'Mind Blown GIF',
            'data': {'width': 480, 'height': 270}
        }]
    )

    # Message 5: Video attachment from Alice (with X-style player support)
    save_message(
        conv_id=conv_id,
        sender=alice,
        content="Here is the live deployment test video. Audio is synced and player auto-pauses when you scroll:",
        msg_type='video',
        attachments=[{
            'type': 'video',
            'url': 'https://vjs.zencdn.net/v/oceans.mp4',
            'title': 'Ocean Robotics Mission Test',
            'data': {'duration': 46, 'resolution': '1080p'}
        }]
    )

    # Message 6: Voice Note / Audio attachment from Bob (with X-style waveform audio player)
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="Listen to this quick audio briefing from our engineering sync:",
        msg_type='audio',
        attachments=[{
            'type': 'audio',
            'url': 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
            'title': 'Voice Note: Engineering Sprint Briefing (01:45)',
            'data': {'duration': 105, 'codec': 'mp3'}
        }]
    )

    # Message 7: Single Choice Interactive Poll from Alice
    poll_msg = save_message(
        conv_id=conv_id,
        sender=alice,
        content="Single-choice team vote before we lock in the Q1 roadmap:",
        msg_type='poll',
        metadata={
            'question': "Which framework architecture should we prioritize for Phase 2?",
            'is_multiple_choice': False,
            'poll_type': 'single',
            'options': [
                {'id': 'opt1', 'text': 'Real-time WebSocket & MongoDB Atlas Stream', 'votes': 3, 'voters': ['alice', 'carol', 'dave']},
                {'id': 'opt2', 'text': 'GraphQL Subscriptions & Redis Pub/Sub', 'votes': 1, 'voters': ['bob']},
                {'id': 'opt3', 'text': 'Hybrid Edge Workers (Cloudflare / Vercel)', 'votes': 0, 'voters': []},
            ],
            'total_votes': 4
        }
    )

    # Message 7b: Multiple Choice Poll from Bob
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="Multiple-choice poll for device verification testing:",
        msg_type='poll',
        metadata={
            'question': "Which device attachments should we test together? (Select all that apply)",
            'is_multiple_choice': True,
            'poll_type': 'multiple',
            'options': [
                {'id': 'opt_m1', 'text': '🎥 Videos uploaded directly from device', 'votes': 2, 'voters': ['alice', 'bob']},
                {'id': 'opt_m2', 'text': '🎙️ Audio & voice recordings from device', 'votes': 2, 'voters': ['alice', 'bob']},
                {'id': 'opt_m3', 'text': '📄 Technical documents & PDFs from device', 'votes': 1, 'voters': ['alice']},
                {'id': 'opt_m4', 'text': '😀 Diverse multi-category emoji reactions', 'votes': 2, 'voters': ['alice', 'bob']},
            ],
            'total_votes': 7
        }
    )

    # Message 8: Event invitation from Bob
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="I also scheduled our product keynote and tech showcase:",
        msg_type='event',
        metadata={
            'title': 'NEXUS Global Tech Summit 2026',
            'date': 'Friday, Dec 12, 2026',
            'time': '10:00 AM - 1:00 PM EST',
            'location': 'Metropolitan Convention Hall & Live Stream',
            'cover_image': 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?q=80&w=1200',
            'rsvps': {
                'going': ['alice', 'bob'],
                'maybe': ['carol'],
                'declined': []
            }
        }
    )

    # Message 9: Location Share from Alice
    save_message(
        conv_id=conv_id,
        sender=alice,
        content="Here is the venue coordinates and address for our team dinner tonight:",
        msg_type='location',
        metadata={
            'name': 'The Skyline Terrace & Bistro',
            'address': '550 5th Avenue, New York, NY 10036',
            'latitude': 40.7580,
            'longitude': -73.9855,
            'map_preview': 'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?q=80&w=800'
        }
    )

    # Message 10: Contact Share from Bob
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="Here is the direct contact for our lead backend engineer:",
        msg_type='contact',
        metadata={
            'name': 'Elena Rostova',
            'role': 'Principal Distributed Systems Engineer',
            'phone': '+1 (555) 382-9104',
            'email': 'elena@nexus.network',
            'username': 'erostova',
            'avatar': 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=250'
        }
    )

    # Message 11: Document / File attachment from Alice
    save_message(
        conv_id=conv_id,
        sender=alice,
        content="Attached is the full technical whitepaper and system benchmark report:",
        msg_type='document',
        attachments=[{
            'type': 'document',
            'url': 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
            'title': 'NEXUS_Architecture_v2.4_Final.pdf',
            'data': {'file_size': '3.4 MB', 'format': 'PDF Document'}
        }]
    )

    # Message 12: AI Generated Image from Bob (using AI prompt)
    save_message(
        conv_id=conv_id,
        sender=bob,
        content="I prompted Gemini / Imagen to generate a cyberpunk concept for our mascot:",
        msg_type='ai_image',
        attachments=[{
            'type': 'ai_image',
            'url': 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1200',
            'title': 'Cybernetic Quantum Orb Mascot',
            'data': {
                'prompt': 'Futuristic holographic geometric orb floating in neon cyberspace, 8k resolution, raytracing',
                'model': 'Gemini 3.5 Flash / Imagen Vision',
                'generated_by': 'bob'
            }
        }]
    )

    # Message 13: Emojis and quick reactions from Alice
    last_msg = save_message(
        conv_id=conv_id,
        sender=alice,
        content="This 2-way conversation has everything: video, audio, images, emojis, polls, events, location, contacts, documents, and AI images! 🚀✨🎉",
        msg_type='text'
    )
    add_reaction(conv_id, last_msg['id'], '🔥', 'bob')
    add_reaction(conv_id, last_msg['id'], '❤️', 'alice')
    add_reaction(conv_id, last_msg['id'], '🚀', 'bob')

    total_msgs = db['messages'].count_documents({'conversation_id': conv_id})
    print(f"SUCCESS! Created 2-way conversation in MongoDB with {total_msgs} messages & all attachment types.")
    return conv_id

if __name__ == '__main__':
    seed_rich_2way_conversation()
