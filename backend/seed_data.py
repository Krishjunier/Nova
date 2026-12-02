import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
django.setup()

from apps.accounts.models import User, Follow
from apps.posts.models import Post, Hashtag
from apps.interactions.models import Like
from apps.communities.models import Community, CommunityMember
from apps.messaging.models import Conversation, ConversationParticipant, Message

def seed():
    print("Seeding initial data...")
    # Create demo admin user
    admin, created = User.objects.get_or_create(
        username='admin',
        defaults={
            'email': 'admin@nexus.app',
            'display_name': 'NEXUS Staff',
            'bio': 'Official NEXUS system administrator account.',
            'is_staff': True,
            'is_superuser': True,
            'is_verified': True,
        }
    )
    if created:
        admin.set_password('AdminPass123!')
        admin.save()
        print("Created admin user.")

    # Create demo creators
    alice, _ = User.objects.get_or_create(
        username='alice',
        defaults={
            'email': 'alice@example.com',
            'display_name': 'Alice Zhang',
            'bio': 'Designing the next generation of social applications. 🌌 AI & UI/UX explorer.',
            'location': 'San Francisco, CA',
            'website': 'https://nexus.app',
            'is_verified': True,
        }
    )
    alice.set_password('password123')
    alice.save()

    bob, _ = User.objects.get_or_create(
        username='bob',
        defaults={
            'email': 'bob@example.com',
            'display_name': 'Bob Miller',
            'bio': 'Full-stack builder. Working on distributed real-time systems. #tech #code',
            'location': 'Seattle, WA',
            'website': 'https://github.com',
        }
    )
    bob.set_password('password123')
    bob.save()

    carol, _ = User.objects.get_or_create(
        username='carol',
        defaults={
            'email': 'carol@example.com',
            'display_name': 'Carol Danvers',
            'bio': 'Exploring design systems, creative coding, and community architectures.',
            'location': 'Austin, TX',
        }
    )
    carol.set_password('password123')
    carol.save()

    # Follow relationships
    Follow.objects.get_or_create(follower=alice, following=bob)
    Follow.objects.get_or_create(follower=alice, following=carol)
    Follow.objects.get_or_create(follower=bob, following=alice)
    Follow.objects.get_or_create(follower=carol, following=alice)

    # Initial posts
    p1, _ = Post.objects.get_or_create(
        author=alice,
        content="Welcome to NEXUS! 🚀 We've designed a clean, fast, and modern space for creators and communities. Tell us what you think! #welcome #nexus #launch"
    )

    p2, _ = Post.objects.get_or_create(
        author=bob,
        content="Testing out the real-time capabilities with Django Channels and WebSockets. Latency is looking ultra-low! ⚡ #tech #realtime #webdev"
    )

    p3, _ = Post.objects.get_or_create(
        author=carol,
        content="The typography and dark mode in NEXUS feel incredible. Violet accent token (#6C47FF) gives it such a distinct identity. 💜 #design #uiux"
    )

    # Likes
    Like.objects.get_or_create(user=bob, post=p1)
    Like.objects.get_or_create(user=carol, post=p1)
    Like.objects.get_or_create(user=alice, post=p2)

    # Communities
    c1, _ = Community.objects.get_or_create(
        name="Design & Creative",
        defaults={
            'slug': 'design-and-creative',
            'description': 'A space for UI/UX designers, artists, and creative technologists.',
            'creator': alice
        }
    )
    CommunityMember.objects.get_or_create(community=c1, user=alice, defaults={'role': 'admin'})
    CommunityMember.objects.get_or_create(community=c1, user=carol, defaults={'role': 'member'})

    c2, _ = Community.objects.get_or_create(
        name="Engineering & Code",
        defaults={
            'slug': 'engineering-and-code',
            'description': 'Discussions on full-stack web, Python, TypeScript, and distributed systems.',
            'creator': bob
        }
    )
    CommunityMember.objects.get_or_create(community=c2, user=bob, defaults={'role': 'admin'})
    CommunityMember.objects.get_or_create(community=c2, user=alice, defaults={'role': 'member'})

    # Direct Messaging Conversations & History
    def get_or_create_dm(u1, u2):
        conv = Conversation.objects.filter(participants__user=u1).filter(participants__user=u2).first()
        if not conv:
            conv = Conversation.objects.create()
            ConversationParticipant.objects.create(conversation=conv, user=u1)
            ConversationParticipant.objects.create(conversation=conv, user=u2)
        return conv

    # 1. Alice & Bob
    conv_ab = get_or_create_dm(alice, bob)
    if not conv_ab.messages.exists():
        Message.objects.create(conversation=conv_ab, sender=alice, content="Hey Bob! How is the real-time WebSocket setup going on NEXUS?")
        Message.objects.create(conversation=conv_ab, sender=bob, content="Going great! Daphne + Channels is handling low-latency subscriptions smoothly. ⚡")
        Message.objects.create(conversation=conv_ab, sender=alice, content="Awesome! Let's test media attachments and typing indicators next.")
        Message.objects.create(conversation=conv_ab, sender=bob, content="Sounds good, ready when you are! 🚀")

    # 2. Alice & Carol
    conv_ac = get_or_create_dm(alice, carol)
    if not conv_ac.messages.exists():
        Message.objects.create(conversation=conv_ac, sender=carol, content="Hi Alice! Love the new violet design theme (#6C47FF) on NEXUS. 💜")
        Message.objects.create(conversation=conv_ac, sender=alice, content="Thanks Carol! We're also refining the dark mode contrast for accessible reading.")
        Message.objects.create(conversation=conv_ac, sender=carol, content="Looks super crisp, especially on mobile!")

    # 3. Bob & Carol
    conv_bc = get_or_create_dm(bob, carol)
    if not conv_bc.messages.exists():
        Message.objects.create(conversation=conv_bc, sender=carol, content="Hey Bob, did you see the new community spaces feature?")
        Message.objects.create(conversation=conv_bc, sender=bob, content="Yes! I just created the 'Engineering & Code' community! Join in when you get a chance.")
        Message.objects.create(conversation=conv_bc, sender=carol, content="Joined! Looking forward to sharing our architecture notes.")

    print("Seeding completed successfully!")

if __name__ == '__main__':
    seed()
