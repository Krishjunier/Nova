import pytest
from django.urls import reverse
from rest_framework import status
from apps.accounts.models import Follow
from apps.notifications.models import Notification

@pytest.mark.django_db
class TestScenarioDNotifications:
    def test_notification_creation_and_read(self, authenticated_bob_client, authenticated_client, test_user, test_user_bob):
        # Bob follows Alice
        follow_url = reverse('follow-toggle', kwargs={'username': test_user.username})
        authenticated_bob_client.post(follow_url)

        # Notification should exist for Alice
        notifs = Notification.objects.filter(recipient=test_user)
        assert notifs.count() == 1
        notif = notifs.first()
        assert notif.notification_type == 'follow'
        assert notif.sender == test_user_bob
        assert notif.is_read is False

        # Alice checks notifications
        list_res = authenticated_client.get(reverse('notification-list'))
        assert list_res.status_code == status.HTTP_200_OK

        # Alice marks as read
        read_url = reverse('notification-read', kwargs={'pk': notif.id})
        read_res = authenticated_client.post(read_url)
        assert read_res.status_code == status.HTTP_200_OK
        notif.refresh_from_db()
        assert notif.is_read is True
