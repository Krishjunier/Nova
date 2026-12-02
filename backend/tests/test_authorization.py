import pytest
from django.urls import reverse
from rest_framework import status
from apps.posts.models import Post
from apps.lists.models import UserList
from apps.messaging.models import Conversation, ConversationParticipant

@pytest.mark.django_db
class TestScenarioGAuthorizationAndPrivacy:
    def test_cannot_delete_another_users_post(self, authenticated_bob_client, sample_post):
        # Alice owns sample_post. Bob attempts to delete it.
        delete_url = reverse('post-detail', kwargs={'pk': sample_post.id})
        res = authenticated_bob_client.delete(delete_url)
        assert res.status_code == status.HTTP_403_FORBIDDEN
        sample_post.refresh_from_db()
        assert sample_post.is_deleted is False

    def test_cannot_access_unrelated_private_conversation(self, authenticated_client, test_user_bob):
        # Conversation between Bob and another user
        conv = Conversation.objects.create()
        ConversationParticipant.objects.create(conversation=conv, user=test_user_bob)

        # Alice attempts to view it
        detail_url = reverse('conversation-detail', kwargs={'pk': conv.id})
        res = authenticated_client.get(detail_url)
        assert res.status_code == status.HTTP_403_FORBIDDEN

    def test_private_list_forbidden_to_others(self, authenticated_client, test_user_bob):
        # Bob creates private list
        private_list = UserList.objects.create(
            owner=test_user_bob,
            name="Bob Secret List",
            is_private=True
        )

        # Alice attempts to access its feed
        feed_url = reverse('list-feed', kwargs={'pk': private_list.id})
        res = authenticated_client.get(feed_url)
        assert res.status_code == status.HTTP_403_FORBIDDEN
