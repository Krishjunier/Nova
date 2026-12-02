import pytest
from django.urls import reverse
from rest_framework import status
from apps.messaging.models import Conversation, Message

@pytest.mark.django_db
class TestScenarioEMessaging:
    def test_messaging_lifecycle_and_privacy(self, authenticated_client, authenticated_bob_client, test_user, test_user_bob):
        # Alice creates conversation with Bob
        create_res = authenticated_client.post(reverse('conversation-list-create'), {
            'recipient_username': test_user_bob.username,
            'initial_message': 'Hey Bob! Are you ready for NEXUS?'
        })
        assert create_res.status_code == status.HTTP_201_CREATED
        conv_id = create_res.data['id']

        # Bob lists conversations and sees it
        bob_list_res = authenticated_bob_client.get(reverse('conversation-list-create'))
        assert bob_list_res.status_code == status.HTTP_200_OK
        assert any(c['id'] == conv_id for c in bob_list_res.data)

        # Bob sends reply message
        msg_res = authenticated_bob_client.post(
            reverse('message-list-create', kwargs={'conversation_id': conv_id}),
            {'content': 'Yes Alice, excited to be here!'}
        )
        assert msg_res.status_code == status.HTTP_201_CREATED
        assert Message.objects.filter(conversation_id=conv_id).count() == 2
