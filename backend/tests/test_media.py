import pytest
from django.urls import reverse
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status

@pytest.mark.django_db
class TestScenarioFMedia:
    def test_media_upload_validation(self, authenticated_client):
        # Valid image upload
        small_image = (
            b'\x47\x49\x46\x38\x39\x61\x01\x00\x01\x00\x80\x00\x00\x05\x04\x04'
            b'\x00\x00\x00\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x44'
            b'\x01\x00\x3b'
        )
        file = SimpleUploadedFile("test.gif", small_image, content_type="image/gif")
        res = authenticated_client.post(reverse('media-upload'), {'file': file}, format='multipart')
        assert res.status_code == status.HTTP_201_CREATED
        assert 'url' in res.data
        assert res.data['media_type'] == 'gif'

        # Invalid file type
        invalid_file = SimpleUploadedFile("script.sh", b"echo evil", content_type="text/x-shellscript")
        res_invalid = authenticated_client.post(reverse('media-upload'), {'file': invalid_file}, format='multipart')
        assert res_invalid.status_code == status.HTTP_400_BAD_REQUEST
