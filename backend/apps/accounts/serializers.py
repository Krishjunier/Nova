from rest_framework import serializers
from django.contrib.auth import authenticate
from .models import User, Follow, FollowRequest

class UserSummarySerializer(serializers.ModelSerializer):
    is_following = serializers.SerializerMethodField()
    follows_you = serializers.SerializerMethodField()
    has_requested_follow = serializers.SerializerMethodField()
    is_self = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'display_name', 'bio', 'avatar',
            'avatar_image', 'avatar_config',
            'is_verified', 'is_private', 'is_following', 'follows_you',
            'has_requested_follow', 'is_self'
        ]

    def get_is_following(self, obj):
        if 'following_author_ids' in self.context:
            return obj.id in self.context['following_author_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return Follow.objects.filter(follower=request.user, following=obj).exists()

    def get_follows_you(self, obj):
        if 'follower_author_ids' in self.context:
            return obj.id in self.context['follower_author_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated or request.user.id == obj.id:
            return False
        return Follow.objects.filter(follower=obj, following=request.user).exists()

    def get_has_requested_follow(self, obj):
        if not obj.is_private:
            return False
        if 'requested_author_ids' in self.context:
            return obj.id in self.context['requested_author_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated or request.user.id == obj.id:
            return False
        return FollowRequest.objects.filter(requester=request.user, target=obj).exists()

    def get_is_self(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return request.user.id == obj.id

class FollowRequestSerializer(serializers.ModelSerializer):
    requester = UserSummarySerializer(read_only=True)
    class Meta:
        model = FollowRequest
        fields = ['id', 'requester', 'created_at']

class UserProfileSerializer(serializers.ModelSerializer):
    is_following = serializers.SerializerMethodField()
    is_self = serializers.SerializerMethodField()
    has_requested_follow = serializers.SerializerMethodField()
    can_view_posts = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'display_name', 'bio',
            'avatar', 'avatar_image', 'avatar_config', 'banner_image', 'website', 'location', 'date_of_birth',
            'preferred_language', 'timezone',
            'is_verified', 'is_private', 'follower_count', 'following_count',
            'post_count', 'name_change_count', 'former_names',
            'created_at', 'is_following', 'is_self',
            'has_requested_follow', 'can_view_posts'
        ]
        read_only_fields = [
            'id', 'email', 'follower_count', 'following_count',
            'post_count', 'name_change_count', 'former_names', 'created_at'
        ]

    def _validate_profile_image(self, file_obj, label: str):
        if not file_obj:
            return file_obj
        max_bytes = 5 * 1024 * 1024  # 5 MB
        if getattr(file_obj, 'size', 0) > max_bytes:
            raise serializers.ValidationError(f"{label} must be 5 MB or smaller.")
        allowed_types = {'image/jpeg', 'image/jpg', 'image/png', 'image/webp'}
        content_type = (getattr(file_obj, 'content_type', '') or '').lower()
        name = (getattr(file_obj, 'name', '') or '').lower()
        allowed_exts = ('.jpg', '.jpeg', '.png', '.webp')
        if content_type and content_type not in allowed_types:
            raise serializers.ValidationError(f"{label} must be a JPG, JPEG, PNG, or WebP image.")
        if name and not name.endswith(allowed_exts):
            raise serializers.ValidationError(f"{label} must be a JPG, JPEG, PNG, or WebP image.")
        try:
            from PIL import Image
            if hasattr(file_obj, 'seek'):
                file_obj.seek(0)
            img = Image.open(file_obj)
            img.verify()
            if (img.format or '').upper() not in {'JPEG', 'PNG', 'WEBP'}:
                raise serializers.ValidationError(f"{label} must be a valid JPG, PNG, or WebP image.")
            if hasattr(file_obj, 'seek'):
                file_obj.seek(0)
        except serializers.ValidationError:
            raise
        except Exception:
            raise serializers.ValidationError(f"{label} is not a valid or readable image file.")
        return file_obj

    def validate_avatar(self, value):
        return self._validate_profile_image(value, 'Profile picture')

    def validate_avatar_image(self, value):
        return self._validate_profile_image(value, '3D avatar image')

    def validate_banner_image(self, value):
        return self._validate_profile_image(value, 'Banner image')

    def validate_preferred_language(self, value):
        val = (value or '').strip().lower()
        if val not in {'en', 'ta', 'ru', 'hi', 'ar', 'ml'}:
            raise serializers.ValidationError("Unsupported language. Choose from: en, ta, ru, hi, ar, ml.")
        return val

    def to_internal_value(self, data):
        import json
        if hasattr(data, 'copy'):
            mutable = data.copy()
        else:
            mutable = dict(data)
        if mutable.get('date_of_birth') == '':
            mutable['date_of_birth'] = None
        if isinstance(mutable.get('avatar_config'), str):
            raw_cfg = mutable.get('avatar_config', '').strip()
            if not raw_cfg:
                mutable['avatar_config'] = '{}'
            elif not hasattr(data, 'getlist'):
                try:
                    mutable['avatar_config'] = json.loads(raw_cfg)
                except Exception:
                    pass
        return super().to_internal_value(mutable)

    def update(self, instance, validated_data):
        from datetime import datetime, timezone as dt_timezone
        request = self.context.get('request')
        if request:
            if str(request.data.get('remove_banner', '')).lower() == 'true':
                instance.banner_image = None
            if str(request.data.get('remove_avatar', '')).lower() == 'true':
                instance.avatar = None

        old_display = instance.display_name or ''
        old_username = instance.username or ''
        new_display = validated_data.get('display_name', old_display)
        new_username = validated_data.get('username', old_username)

        if new_display != old_display or new_username != old_username:
            history = list(instance.former_names or [])
            history.insert(0, {
                'display_name': old_display,
                'username': old_username,
                'changed_at': datetime.now(dt_timezone.utc).isoformat(),
            })
            instance.former_names = history[:10]
            instance.name_change_count = (instance.name_change_count or 0) + 1

        return super().update(instance, validated_data)

    def get_is_following(self, obj):
        if 'following_author_ids' in self.context:
            return obj.id in self.context['following_author_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return Follow.objects.filter(follower=request.user, following=obj).exists()

    def get_is_self(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return request.user.id == obj.id

    def get_has_requested_follow(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return FollowRequest.objects.filter(requester=request.user, target=obj).exists()

    def get_can_view_posts(self, obj):
        request = self.context.get('request')
        if not obj.is_private:
            return True
        if not request or not request.user.is_authenticated:
            return False
        if request.user.id == obj.id:
            return True
        return Follow.objects.filter(follower=request.user, following=obj).exists()


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    password_confirm = serializers.CharField(write_only=True)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    preferred_language = serializers.ChoiceField(
        choices=[('en', 'English'), ('ta', 'Tamil'), ('ru', 'Russian'), ('hi', 'Hindi'), ('ar', 'Arabic'), ('ml', 'Malayalam')],
        required=False,
        default='en',
    )

    class Meta:
        model = User
        fields = [
            'username', 'email', 'display_name', 'date_of_birth',
            'password', 'password_confirm', 'preferred_language'
        ]

    def to_internal_value(self, data):
        import json
        if hasattr(data, 'copy'):
            mutable = data.copy()
        else:
            mutable = dict(data)
        if mutable.get('date_of_birth') == '':
            mutable['date_of_birth'] = None
        if isinstance(mutable.get('avatar_config'), str):
            raw_cfg = mutable.get('avatar_config', '').strip()
            if not raw_cfg:
                mutable['avatar_config'] = '{}'
            elif not hasattr(data, 'getlist'):
                try:
                    mutable['avatar_config'] = json.loads(raw_cfg)
                except Exception:
                    pass
        return super().to_internal_value(mutable)

    def validate(self, attrs):
        if attrs['password'] != attrs['password_confirm']:
            raise serializers.ValidationError({"password_confirm": "Passwords do not match."})
        return attrs

    def create(self, validated_data):
        validated_data.pop('password_confirm')
        preferred_language = validated_data.pop('preferred_language', 'en') or 'en'
        date_of_birth = validated_data.pop('date_of_birth', None)
        user = User.objects.create_user(
            username=validated_data['username'].lower().strip(),
            email=validated_data['email'].lower().strip(),
            password=validated_data['password'],
            display_name=validated_data.get('display_name', '').strip() or validated_data['username'].strip(),
            preferred_language=preferred_language,
            date_of_birth=date_of_birth,
        )
        return user


class LoginSerializer(serializers.Serializer):
    username_or_email = serializers.CharField(required=False)
    username = serializers.CharField(required=False)
    email = serializers.CharField(required=False)
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        login_input = attrs.get('username_or_email') or attrs.get('username') or attrs.get('email')
        if not login_input:
            raise serializers.ValidationError("Username or email is required.")
        login_input = str(login_input).strip()
        password = attrs.get('password')

        user = None
        if '@' in login_input:
            user_obj = User.objects.filter(email__iexact=login_input).first()
            if user_obj:
                user = authenticate(username=user_obj.username, password=password)
        else:
            user_obj = User.objects.filter(username__iexact=login_input).first()
            if user_obj:
                user = authenticate(username=user_obj.username, password=password)
            else:
                user = authenticate(username=login_input, password=password)

        if not user:
            raise serializers.ValidationError("Invalid credentials provided.")
        if not user.is_active:
            raise serializers.ValidationError("Account is inactive.")

        attrs['user'] = user
        return attrs


class PasswordChangeSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)
    new_password_confirm = serializers.CharField(write_only=True)

    def validate(self, attrs):
        if attrs['new_password'] != attrs['new_password_confirm']:
            raise serializers.ValidationError({"new_password_confirm": "New passwords do not match."})
        return attrs


class FollowSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()

    class Meta:
        model = Follow
        fields = ['id', 'user', 'created_at']

    def get_user(self, obj):
        target = self.context.get('target', 'following')
        user = obj.following if target == 'following' else obj.follower
        return UserSummarySerializer(user, context=self.context).data
