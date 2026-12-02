import pytest
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.posts.models import Post

@pytest.fixture
def api_client():
    return APIClient()

@pytest.fixture
def test_user(db):
    return User.objects.create_user(
        username='alice',
        email='alice@example.com',
        password='password123',
        display_name='Alice Wonderland'
    )

@pytest.fixture
def test_user_bob(db):
    return User.objects.create_user(
        username='bob',
        email='bob@example.com',
        password='password123',
        display_name='Bob Builder'
    )

@pytest.fixture
def authenticated_client(test_user):
    client = APIClient()
    client.force_login(test_user)
    return client

@pytest.fixture
def authenticated_bob_client(test_user_bob):
    client = APIClient()
    client.force_login(test_user_bob)
    return client

@pytest.fixture
def sample_post(db, test_user):
    return Post.objects.create(
        author=test_user,
        content='Hello world from Alice! #welcome #nexus'
    )
