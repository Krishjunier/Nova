import pytest
from django.urls import reverse
from rest_framework import status
from apps.accounts.models import User

@pytest.mark.django_db
class TestScenarioAAuthentication:
    def test_registration_with_invalid_data_shows_errors(self, api_client):
        # Missing fields
        response = api_client.post(reverse('register'), {})
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert 'username' in response.data
        assert 'email' in response.data
        assert 'password' in response.data

        # Mismatched passwords
        payload = {
            'username': 'baduser',
            'email': 'bad@example.com',
            'password': 'password123',
            'password_confirm': 'mismatch456',
        }
        res_mismatch = api_client.post(reverse('register'), payload)
        assert res_mismatch.status_code == status.HTTP_400_BAD_REQUEST
        assert 'password_confirm' in res_mismatch.data

    def test_registration_and_login_flow(self, api_client):
        # Register valid user
        payload = {
            'username': 'newuser',
            'email': 'newuser@example.com',
            'display_name': 'New User',
            'password': 'SecurePassword123!',
            'password_confirm': 'SecurePassword123!',
        }
        reg_res = api_client.post(reverse('register'), payload)
        assert reg_res.status_code == status.HTTP_201_CREATED
        assert User.objects.filter(username='newuser').exists()

        # Session check should show authenticated
        session_res = api_client.get(reverse('session-check'))
        assert session_res.status_code == status.HTTP_200_OK
        assert session_res.data['authenticated'] is True

        # Logout
        logout_res = api_client.post(reverse('logout'))
        assert logout_res.status_code == status.HTTP_200_OK

        # Session check now unauthenticated
        session_after = api_client.get(reverse('session-check'))
        assert session_after.data['authenticated'] is False

        # Login again
        login_res = api_client.post(reverse('login'), {
            'username_or_email': 'newuser@example.com',
            'password': 'SecurePassword123!'
        })
        assert login_res.status_code == status.HTTP_200_OK
        assert login_res.data['username'] == 'newuser'
