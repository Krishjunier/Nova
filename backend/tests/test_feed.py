import pytest
from django.urls import reverse
from rest_framework import status
from apps.accounts.models import Follow
from apps.posts.models import Post

@pytest.mark.django_db
class TestScenarioCFeedAndSearch:
    def test_feed_and_search_flow(self, authenticated_client, test_user, test_user_bob):
        # Alice follows Bob
        Follow.objects.create(follower=test_user, following=test_user_bob)

        # Bob creates post
        Post.objects.create(author=test_user_bob, content='Bobs unique post about AI #tech')

        # Alice checks home feed
        feed_res = authenticated_client.get(reverse('feed-home'))
        assert feed_res.status_code == status.HTTP_200_OK
        results = feed_res.data.get('results', feed_res.data)
        assert any('Bobs unique post' in p['content'] for p in results)

        # Search for post
        search_res = authenticated_client.get(reverse('search') + '?q=unique&type=posts')
        assert search_res.status_code == status.HTTP_200_OK
        assert len(search_res.data['posts']) > 0

        # Search for user
        user_search_res = authenticated_client.get(reverse('search') + '?q=bob&type=people')
        assert user_search_res.status_code == status.HTTP_200_OK
        assert any(u['username'] == 'bob' for u in user_search_res.data['users'])
