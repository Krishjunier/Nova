from django.core.management.base import BaseCommand
from apps.feed.bot import publish_bot_news

class Command(BaseCommand):
    help = 'Runs the NEXUS Gemini AI World News Bot to fetch and publish viral stories with video, audio, and images.'

    def add_arguments(self, parser):
        parser.add_argument('--count', type=int, default=2, help='Number of news posts to generate and publish')

    def handle(self, *args, **options):
        count = options['count']
        self.stdout.write(f"Initiating NEXUS Gemini AI World News Bot (count={count})...")
        posts = publish_bot_news(count=count)
        self.stdout.write(self.style.SUCCESS(f"Successfully published {len(posts)} posts!"))
        for p in posts:
            self.stdout.write(f"- {p.content[:60]}... ({p.media.count()} media items)")
