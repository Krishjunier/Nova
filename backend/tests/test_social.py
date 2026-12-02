import pytest
from django.urls import reverse
from rest_framework import status
from apps.accounts.models import Follow
from apps.posts.models import Post
from apps.interactions.models import Like, Bookmark

@pytest.mark.django_db
class TestScenarioBSocialInteractions:
    def test_social_interaction_lifecycle(self, authenticated_bob_client, test_user, test_user_bob):
        # 1. Follow test_user (Alice) from Bob
        follow_url = reverse('follow-toggle', kwargs={'username': test_user.username})
        res_follow = authenticated_bob_client.post(follow_url)
        assert res_follow.status_code == status.HTTP_201_CREATED
        assert res_follow.data['following'] is True
        assert Follow.objects.filter(follower=test_user_bob, following=test_user).exists()

        # 2. Create post as Bob
        post_url = reverse('post-list-create')
        res_post = authenticated_bob_client.post(post_url, {'content': 'Hello from Bob! #social'})
        assert res_post.status_code == status.HTTP_201_CREATED
        post_id = res_post.data['id']
        assert Post.objects.filter(id=post_id).exists()

        # 3. Like the post
        like_url = reverse('like-toggle', kwargs={'post_id': post_id})
        res_like = authenticated_bob_client.post(like_url)
        assert res_like.status_code == status.HTTP_201_CREATED
        assert res_like.data['liked'] is True
        assert res_like.data['like_count'] == 1

        # 4. Unlike the post
        res_unlike = authenticated_bob_client.post(like_url)
        assert res_unlike.status_code == status.HTTP_200_OK
        assert res_unlike.data['liked'] is False
        assert res_unlike.data['like_count'] == 0

        # 5. Reply to the post
        reply_url = reverse('post-replies', kwargs={'post_id': post_id})
        res_reply = authenticated_bob_client.post(reply_url, {'content': 'Replying to myself!'})
        assert res_reply.status_code == status.HTTP_201_CREATED
        assert str(res_reply.data['parent_post']) == str(post_id)

        # 6. Repost
        repost_url = reverse('post-repost', kwargs={'post_id': post_id})
        res_repost = authenticated_bob_client.post(repost_url)
        assert res_repost.status_code == status.HTTP_201_CREATED
        assert res_repost.data['reposted'] is True

        # 7. Bookmark
        bookmark_url = reverse('bookmark-toggle', kwargs={'post_id': post_id})
        res_bm = authenticated_bob_client.post(bookmark_url)
        assert res_bm.status_code == status.HTTP_201_CREATED
        assert res_bm.data['bookmarked'] is True
        assert Bookmark.objects.filter(user=test_user_bob, post_id=post_id).exists()
