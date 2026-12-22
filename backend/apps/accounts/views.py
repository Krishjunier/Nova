from django.conf import settings
from django.contrib.auth import login, logout
from django.db.models import Q
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from rest_framework import generics, status, views, permissions
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response

from .models import User, Follow, FollowRequest, Block, Mute, EmailVerificationOTP
from .serializers import (
    RegisterSerializer, LoginSerializer, UserProfileSerializer,
    UserSummarySerializer, PasswordChangeSerializer, FollowSerializer,
    FollowRequestSerializer
)
from .permissions import IsOwnerOrReadOnly


class CsrfExemptSessionAuthentication(SessionAuthentication):
    """CSRF exemption for public auth entry/exit endpoints (login, register, logout)."""
    def enforce_csrf(self, request):
        return


def sync_mongo_user(user, is_online=True):
    """Synchronize user identity mirror into MongoDB users collection."""
    try:
        from apps.messaging.mongodb_client import get_db
        db = get_db()
        db['users'].update_one(
            {'username': user.username.lower()},
            {
                '$set': {
                    'user_id': str(user.id),
                    'username': user.username,
                    'email': user.email,
                    'display_name': user.display_name or user.username,
                    'is_online': is_online,
                }
            },
            upsert=True
        )
    except Exception:
        pass


class CSRFTokenView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        token = get_token(request)
        return Response({'csrfToken': token})


class RegisterView(generics.CreateAPIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    permission_classes = [permissions.AllowAny]
    serializer_class = RegisterSerializer

    def post(self, request, *args, **kwargs):
        verification_token = request.data.get('verification_token')
        email = (request.data.get('email') or '').strip().lower()
        if verification_token:
            otp_ok = EmailVerificationOTP.objects.filter(
                email__iexact=email,
                verification_token=verification_token,
                verified=True,
            ).exists()
            if not otp_ok:
                return Response(
                    {'error': 'Email verification has expired or is invalid. Please verify your email again.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        if verification_token:
            EmailVerificationOTP.objects.filter(email__iexact=email).delete()
        login(request, user)
        sync_mongo_user(user, is_online=True)
        profile_data = UserProfileSerializer(user, context={'request': request}).data
        res = dict(profile_data)
        res['user'] = profile_data
        return Response(res, status=status.HTTP_201_CREATED)


class SendRegistrationOTPView(views.APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        import random
        from datetime import timedelta
        from django.utils import timezone
        from django.core.validators import validate_email
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.contrib.auth.hashers import make_password
        from django.core.mail import send_mail

        email = (request.data.get('email') or '').strip().lower()
        if not email:
            return Response({'error': 'Email address is required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_email(email)
        except DjangoValidationError:
            return Response({'error': 'Please enter a valid email address.'}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(email__iexact=email).exists():
            return Response({'error': 'An account with this email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        recent = EmailVerificationOTP.objects.filter(email__iexact=email).order_by('-created_at').first()
        if recent and (now - recent.created_at).total_seconds() < 30:
            wait = int(30 - (now - recent.created_at).total_seconds())
            return Response(
                {'error': f'Please wait {max(1, wait)}s before requesting another code.', 'retry_after': max(1, wait)},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        code = f"{random.randint(0, 999999):06d}"
        EmailVerificationOTP.objects.create(
            email=email,
            code_hash=make_password(code),
            expires_at=now + timedelta(minutes=10),
        )

        email_backend = getattr(settings, 'EMAIL_BACKEND', '')
        email_host = getattr(settings, 'EMAIL_HOST', '')
        smtp_configured = (
            email_backend == 'django.core.mail.backends.smtp.EmailBackend'
            and bool(email_host)
            and email_host != 'localhost'
        )
        email_sent = False
        if smtp_configured:
            try:
                send_mail(
                    subject='Your NOVA verification code',
                    message=f'Your NOVA verification code is: {code}\n\nThis code expires in 10 minutes.',
                    from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@nova.app'),
                    recipient_list=[email],
                    fail_silently=False,
                )
                email_sent = True
            except Exception:
                email_sent = False

        payload = {
            'detail': 'Verification code sent to your email.' if email_sent else 'Verification code generated.',
            'email_sent': email_sent,
            'expires_in_seconds': 600,
        }
        if not email_sent:
            payload['preview_otp'] = code
        return Response(payload, status=status.HTTP_200_OK)


class VerifyRegistrationOTPView(views.APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from django.utils import timezone
        from django.contrib.auth.hashers import check_password

        email = (request.data.get('email') or '').strip().lower()
        otp = (request.data.get('otp') or '').strip()
        if not email or not otp:
            return Response({'error': 'Email and verification code are required.'}, status=status.HTTP_400_BAD_REQUEST)

        record = EmailVerificationOTP.objects.filter(email__iexact=email).order_by('-created_at').first()
        if not record:
            return Response({'error': 'No verification code found. Please request a new one.'}, status=status.HTTP_400_BAD_REQUEST)
        if record.expires_at <= timezone.now():
            return Response({'error': 'Verification code has expired. Please request a new one.'}, status=status.HTTP_400_BAD_REQUEST)
        if record.attempts >= 5:
            return Response({'error': 'Too many failed attempts. Please request a new verification code.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        if not check_password(otp, record.code_hash):
            record.attempts += 1
            record.save(update_fields=['attempts'])
            remaining = max(0, 5 - record.attempts)
            return Response(
                {'error': f'Invalid verification code. {remaining} attempt(s) remaining.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        record.verified = True
        record.save(update_fields=['verified'])
        return Response(
            {
                'verified': True,
                'verification_token': str(record.verification_token),
            },
            status=status.HTTP_200_OK,
        )


class UsernameAvailabilityView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import re
        import random

        raw_username = (request.query_params.get('username') or '').strip().lower()
        display_name = (request.query_params.get('display_name') or '').strip()

        available = False
        valid = bool(re.match(r'^[a-zA-Z0-9_]{3,30}$', raw_username))
        if valid:
            available = not User.objects.filter(username__iexact=raw_username).exists()

        seed = re.sub(r'[^a-z0-9_]', '', (raw_username or display_name.lower().replace(' ', '_')))
        seed = (seed or 'nova_user')[:18]
        suggestions = []
        candidates = [
            seed if len(seed) >= 3 else f"{seed}_nova",
            f"{seed}_{random.randint(10, 99)}",
            f"{seed}_official",
            f"real_{seed}"[:24],
            f"{seed}_{random.randint(100, 999)}",
        ]
        for cand in candidates:
            if len(cand) >= 3 and cand not in suggestions and not User.objects.filter(username__iexact=cand).exists():
                suggestions.append(cand)
            if len(suggestions) >= 4:
                break

        return Response({
            'username': raw_username,
            'valid': valid,
            'available': available,
            'suggestions': suggestions,
        })


class LoginView(views.APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data['user']
        login(request, user)
        sync_mongo_user(user, is_online=True)
        profile_data = UserProfileSerializer(user, context={'request': request}).data
        res = dict(profile_data)
        res['user'] = profile_data
        res['is_new_user'] = False
        return Response(res, status=status.HTTP_200_OK)


class FirebaseAuthView(views.APIView):
    authentication_classes = [CsrfExemptSessionAuthentication]
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        import re
        email = request.data.get('email', '').strip().lower()
        display_name = request.data.get('displayName', '').strip()
        photo_url = request.data.get('photoURL', '')
        uid = request.data.get('uid', '')

        if not email:
            return Response({'error': 'Email is required from Firebase authentication.'}, status=status.HTTP_400_BAD_REQUEST)

        # Find or create user
        user = User.objects.filter(email__iexact=email).first()
        is_new_user = False
        if not user:
            is_new_user = True
            base_username = re.sub(r'[^a-zA-Z0-9_]', '', email.split('@')[0])[:20] or 'user'
            username = base_username
            counter = 1
            while User.objects.filter(username__iexact=username).exists():
                username = f"{base_username[:15]}_{counter}"
                counter += 1

            user = User.objects.create_user(
                username=username,
                email=email,
                password=None,
                display_name=display_name or username.capitalize(),
                is_active=True,
            )

        login(request, user)
        sync_mongo_user(user, is_online=True)

        profile_data = UserProfileSerializer(user, context={'request': request}).data
        res = dict(profile_data)
        res['user'] = profile_data
        res['is_new_user'] = False
        return Response(res, status=status.HTTP_200_OK)


class LogoutView(views.APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        if request.user.is_authenticated:
            sync_mongo_user(request.user, is_online=False)
            logout(request)
        else:
            try:
                request.session.flush()
            except Exception:
                pass
        response = Response({'message': 'Logged out successfully.'}, status=status.HTTP_200_OK)
        response.delete_cookie(settings.SESSION_COOKIE_NAME, path='/')
        response.delete_cookie(settings.CSRF_COOKIE_NAME, path='/')
        return response


class SessionCheckView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if request.user.is_authenticated:
            data = UserProfileSerializer(request.user, context={'request': request}).data
            return Response({'authenticated': True, 'isAuthenticated': True, 'user': data})
        return Response({'authenticated': False, 'isAuthenticated': False, 'user': None})


class ProfileDetailView(generics.RetrieveUpdateAPIView):
    queryset = User.objects.all()
    serializer_class = UserProfileSerializer
    permission_classes = [IsOwnerOrReadOnly]
    lookup_field = 'username'

    def get_object(self):
        username = self.kwargs.get('username')
        if username == 'me' and self.request.user.is_authenticated:
            obj = self.request.user
        else:
            obj = get_object_or_404(User, username__iexact=username)
        self.check_object_permissions(self.request, obj)
        return obj


class FollowToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, username):
        target_user = get_object_or_404(User, username__iexact=username)
        if target_user == request.user:
            return Response({'error': 'You cannot follow yourself.'}, status=status.HTTP_400_BAD_REQUEST)

        # Check if either user has blocked the other
        if Block.objects.filter(blocker=target_user, blocked=request.user).exists() or \
           Block.objects.filter(blocker=request.user, blocked=target_user).exists():
            return Response({'error': 'You cannot follow this user.'}, status=status.HTTP_403_FORBIDDEN)

        # If already following -> unfollow
        existing_follow = Follow.objects.filter(follower=request.user, following=target_user).first()
        if existing_follow:
            existing_follow.delete()
            return Response({
                'following': False,
                'requested': False,
                'status': 'unfollowed',
                'follower_count': target_user.followers_set.count()
            }, status=status.HTTP_200_OK)

        # If target user has a private account
        if target_user.is_private:
            # Check if follow request already exists -> cancel it
            existing_req = FollowRequest.objects.filter(requester=request.user, target=target_user).first()
            if existing_req:
                existing_req.delete()
                return Response({
                    'following': False,
                    'requested': False,
                    'status': 'request_cancelled',
                    'follower_count': target_user.followers_set.count()
                }, status=status.HTTP_200_OK)
            else:
                # Create follow request
                FollowRequest.objects.create(requester=request.user, target=target_user)
                return Response({
                    'following': False,
                    'requested': True,
                    'status': 'requested',
                    'follower_count': target_user.followers_set.count()
                }, status=status.HTTP_201_CREATED)

        # Public account -> follow directly
        Follow.objects.create(follower=request.user, following=target_user)
        return Response({
            'following': True,
            'requested': False,
            'status': 'following',
            'follower_count': target_user.followers_set.count()
        }, status=status.HTTP_201_CREATED)


class FollowRequestListView(generics.ListAPIView):
    serializer_class = FollowRequestSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return FollowRequest.objects.filter(target=self.request.user).select_related('requester')


class FollowRequestActionView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, action):
        follow_req = get_object_or_404(FollowRequest, id=pk, target=request.user)
        if action == 'accept':
            Follow.objects.get_or_create(follower=follow_req.requester, following=request.user)
            follow_req.delete()
            return Response({'status': 'accepted', 'follower_count': request.user.followers_set.count()}, status=status.HTTP_200_OK)
        elif action == 'reject':
            follow_req.delete()
            return Response({'status': 'rejected'}, status=status.HTTP_200_OK)
        return Response({'error': 'Invalid action'}, status=status.HTTP_400_BAD_REQUEST)


class FollowerRemoveView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, username):
        target_user = get_object_or_404(User, username__iexact=username)
        # Remove target_user from my followers
        Follow.objects.filter(follower=target_user, following=request.user).delete()
        return Response({'removed': True, 'follower_count': request.user.followers_set.count()}, status=status.HTTP_200_OK)


class _BaseFollowListView(generics.ListAPIView):
    """Shared base for followers and following lists with privacy, block, search, and N+1-safe context."""
    serializer_class = FollowSerializer
    permission_classes = [permissions.AllowAny]
    target_relation = 'follower'  # 'follower' or 'following'

    def _get_target_user(self):
        if not hasattr(self, '_cached_target_user'):
            username = self.kwargs.get('username')
            self._cached_target_user = get_object_or_404(User, username__iexact=username)
        return self._cached_target_user

    def list(self, request, *args, **kwargs):
        target_user = self._get_target_user()
        if request.user.is_authenticated and request.user.id != target_user.id:
            if (
                Block.objects.filter(blocker=target_user, blocked=request.user).exists()
                or Block.objects.filter(blocker=request.user, blocked=target_user).exists()
            ):
                return Response(
                    {'error': 'You do not have permission to view this user.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        if target_user.is_private:
            is_allowed = request.user.is_authenticated and (
                request.user.id == target_user.id
                or Follow.objects.filter(follower=request.user, following=target_user).exists()
            )
            if not is_allowed:
                return Response(
                    {'error': 'This account is private.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        return super().list(request, *args, **kwargs)

    def get_queryset(self):
        target_user = self._get_target_user()
        rel = self.target_relation
        filter_kwargs = {'following': target_user} if rel == 'follower' else {'follower': target_user}
        qs = Follow.objects.filter(**filter_kwargs).select_related(rel).order_by('-created_at')

        if self.request.user.is_authenticated:
            blocked_ids = set(
                Block.objects.filter(blocker=self.request.user).values_list('blocked_id', flat=True)
            )
            blocked_by_ids = set(
                Block.objects.filter(blocked=self.request.user).values_list('blocker_id', flat=True)
            )
            excluded_ids = blocked_ids | blocked_by_ids
            if excluded_ids:
                qs = qs.exclude(**{f'{rel}_id__in': excluded_ids})

        q = (self.request.query_params.get('q') or self.request.query_params.get('search') or '').strip()
        if q:
            qs = qs.filter(
                Q(**{f'{rel}__username__icontains': q})
                | Q(**{f'{rel}__display_name__icontains': q})
            )
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['target'] = self.target_relation
        user = self.request.user
        if user.is_authenticated:
            ctx['following_author_ids'] = set(
                Follow.objects.filter(follower=user).values_list('following_id', flat=True)
            )
            ctx['follower_author_ids'] = set(
                Follow.objects.filter(following=user).values_list('follower_id', flat=True)
            )
            ctx['requested_author_ids'] = set(
                FollowRequest.objects.filter(requester=user).values_list('target_id', flat=True)
            )
        return ctx


class FollowersListView(_BaseFollowListView):
    target_relation = 'follower'


class FollowingListView(_BaseFollowListView):
    target_relation = 'following'


class PasswordChangeView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data['old_password']):
            return Response({'old_password': 'Incorrect old password.'}, status=status.HTTP_400_BAD_REQUEST)

        request.user.set_password(serializer.validated_data['new_password'])
        request.user.save()
        login(request, request.user)
        return Response({'message': 'Password changed successfully.'}, status=status.HTTP_200_OK)


class BlockToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, username):
        target_user = get_object_or_404(User, username__iexact=username)
        if target_user == request.user:
            return Response({'error': 'You cannot block yourself.'}, status=status.HTTP_400_BAD_REQUEST)

        block_obj, created = Block.objects.get_or_create(blocker=request.user, blocked=target_user)
        if not created:
            block_obj.delete()
            return Response({'blocked': False}, status=status.HTTP_200_OK)

        # Remove mutual follows
        Follow.objects.filter(follower=request.user, following=target_user).delete()
        Follow.objects.filter(follower=target_user, following=request.user).delete()

        return Response({'blocked': True}, status=status.HTTP_201_CREATED)


class MuteToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, username):
        target_user = get_object_or_404(User, username__iexact=username)
        if target_user == request.user:
            return Response({'error': 'You cannot mute yourself.'}, status=status.HTTP_400_BAD_REQUEST)

        mute_obj, created = Mute.objects.get_or_create(muter=request.user, muted=target_user)
        if not created:
            mute_obj.delete()
            return Response({'muted': False}, status=status.HTTP_200_OK)
        return Response({'muted': True}, status=status.HTTP_201_CREATED)


_AVATAR_GEN_DAILY_LIMIT = 5
_AVATAR_GEN_FALLBACK_COUNTS: dict[str, int] = {}
_MODEL_COOLDOWNS: dict[str, float] = {}


def _is_model_in_cooldown(model: str) -> int:
    import time
    from django.core.cache import cache
    key = f"avatar_model_cd:{model}"
    try:
        exp = cache.get(key)
        if exp and float(exp) > time.time():
            return max(1, int(float(exp) - time.time()))
    except Exception:
        pass
    exp_local = _MODEL_COOLDOWNS.get(model, 0.0)
    if exp_local > time.time():
        return max(1, int(exp_local - time.time()))
    return 0


def _set_model_cooldown(model: str, seconds: int) -> None:
    import time
    from django.core.cache import cache
    ttl = max(5, min(int(seconds), 3600))
    exp = time.time() + ttl
    _MODEL_COOLDOWNS[model] = exp
    try:
        cache.set(f"avatar_model_cd:{model}", exp, timeout=ttl)
    except Exception:
        pass


def _parse_gemini_quota_info(resp) -> tuple[str, int, bool]:
    """
    Returns (short_message, retry_after_seconds, is_daily_or_zero_tier).
    """
    import re
    retry_after = 0
    is_daily = False
    detail = ""
    hdr = resp.headers.get('Retry-After')
    if hdr and str(hdr).strip().isdigit():
        retry_after = int(str(hdr).strip())
    try:
        err = resp.json().get('error', {})
        detail = str(err.get('message') or '')
        for d in err.get('details') or []:
            dtype = str(d.get('@type') or '')
            if 'RetryInfo' in dtype and d.get('retryDelay'):
                m = re.search(r'(\d+)', str(d.get('retryDelay')))
                if m:
                    retry_after = max(retry_after, int(m.group(1)))
            if 'QuotaFailure' in dtype:
                for v in d.get('violations') or []:
                    qid = str(v.get('quotaId') or '')
                    if 'PerDay' in qid or 'FreeTier' in qid or v.get('quotaValue') == '0':
                        is_daily = True
        if 'limit: 0' in detail or 'PerDay' in detail or 'free_tier' in detail.lower():
            is_daily = True
    except Exception:
        pass
    if is_daily:
        retry_after = max(retry_after, 900)  # 15 min cooldown for exhausted daily/free-tier quota
    elif retry_after <= 0:
        retry_after = 30
    return (detail[:180] if detail else f"Gemini ({resp.status_code})"), retry_after, is_daily


def _build_3d_avatar_prompt(style: str, backdrop: str, expression: str) -> str:
    style_map = {
        'casual': 'modern purple or neutral casual hoodie',
        'streetwear': 'stylish urban streetwear jacket with clean layered tee',
        'formal': 'tailored smart blazer over a crisp shirt',
        'sporty': 'sleek athletic zip-up jacket',
        'cyberpunk': 'futuristic neon-accented techwear jacket',
    }
    pose_map = {
        'wave_hi': 'friendly upper-body portrait waving one hand warmly toward the camera with a bright smile',
        'smile': 'friendly upper-body portrait with a warm confident smile',
        'cool': 'friendly upper-body portrait with a subtle confident smirk and relaxed head tilt',
    }
    style_desc = style_map.get((style or 'casual').lower(), style_map['casual'])
    pose_desc = pose_map.get((expression or 'wave_hi').lower(), pose_map['wave_hi'])
    backdrop_desc = (backdrop or 'NOVA Purple gradient').strip()
    return (
        "Create a polished 3D stylized avatar portrait of the person in the reference photo, "
        "in the style of Instagram and Meta 3D avatars (Pixar-like smooth 3D sculpt, expressive glossy eyes, "
        "soft studio rim lighting, clean subsurface skin shading). "
        "Preserve their exact facial structure, skin tone, hairstyle, facial hair, and glasses if worn. "
        f"Pose: {pose_desc}. Outfit: {style_desc}. "
        f"Background: clean solid/soft-gradient {backdrop_desc}. "
        "Centered composition, 1:1 square, no text, no watermarks."
    )


def generate_3d_avatar_image(
    photo_bytes: bytes,
    photo_mime: str,
    style: str = 'casual',
    backdrop: str = 'NOVA Purple',
    expression: str = 'wave_hi',
) -> tuple[bytes, str, str]:
    """
    Generates an Instagram/Meta-style 3D avatar PNG from a reference selfie/photo.
    Returns (image_bytes, mime_type, provider_name).
    """
    import base64
    import os
    import requests

    prompt = _build_3d_avatar_prompt(style, backdrop, expression)
    gemini_key = (os.getenv('GEMINI_API_KEY') or '').strip()
    fal_key = (os.getenv('FAL_KEY') or '').strip()
    hf_token = (os.getenv('HF_TOKEN') or '').strip()
    openai_key = (os.getenv('OPENAI_API_KEY') or '').strip()

    if not gemini_key and not fal_key and not hf_token and not openai_key:
        raise LookupError("ai_provider_unconfigured")

    last_err: Exception | None = None
    last_retry_after = 0

    if gemini_key:
        models_to_try = [
            os.getenv('GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image'),
            'gemini-3.1-flash-image-preview',
        ]
        for model in dict.fromkeys(models_to_try):
            cd = _is_model_in_cooldown(model)
            if cd > 0:
                last_retry_after = max(last_retry_after, cd)
                last_err = PermissionError(f"Gemini quota cooldown active ({cd}s remaining).")
                continue

            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
            payload = {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {
                                "inlineData": {
                                    "mimeType": photo_mime or "image/jpeg",
                                    "data": base64.b64encode(photo_bytes).decode('ascii'),
                                }
                            },
                        ]
                    }
                ],
                "generationConfig": {
                    "responseModalities": ["IMAGE"],
                },
            }
            try:
                resp = requests.post(url, json=payload, timeout=45)
            except requests.Timeout:
                _set_model_cooldown(model, 15)
                last_err = TimeoutError("Gemini image API timed out.")
                continue
            except requests.RequestException:
                _set_model_cooldown(model, 15)
                last_err = RuntimeError("Gemini image API connection failed.")
                continue

            if not resp.ok:
                detail, retry_after, is_daily = _parse_gemini_quota_info(resp)
                if resp.status_code == 429:
                    _set_model_cooldown(model, retry_after)
                    last_retry_after = max(last_retry_after, retry_after)
                    last_err = PermissionError(
                        "AI image generation is temporarily unavailable because the image provider's quota has been exceeded."
                    )
                    continue
                if resp.status_code in (500, 502, 503):
                    _set_model_cooldown(model, 20)
                last_err = RuntimeError(f"Gemini ({resp.status_code}): {detail}")
                continue

            data = resp.json()
            candidates = data.get('candidates') or []
            for cand in candidates:
                parts = (cand.get('content') or {}).get('parts') or []
                for part in parts:
                    inline = part.get('inlineData') or part.get('inline_data')
                    if inline and inline.get('data'):
                        raw = base64.b64decode(inline['data'])
                        mime = inline.get('mimeType') or inline.get('mime_type') or 'image/png'
                        return raw, mime, 'gemini'
            last_err = RuntimeError("Gemini did not return an image.")

    # 2. Qwen/Qwen-Image-Edit-2511 (via fal.ai FAL_KEY or Hugging Face Inference Providers HF_TOKEN)
    if fal_key or hf_token:
        qwen_model_key = 'qwen-image-edit-2511'
        cd = _is_model_in_cooldown(qwen_model_key)
        if cd > 0:
            last_err = PermissionError(f"Qwen Image Edit cooldown active ({cd}s remaining).")
        else:
            qwen_prompt = (
                "Transform the person in the provided reference photograph into a polished, high-quality "
                "stylized 3D character avatar (Pixar/Instagram 3D sculpt, smooth realistic materials, "
                "soft studio lighting). Preserve recognizable facial characteristics, face shape, skin tone, "
                "hairstyle, facial hair, and glasses if worn. "
                f"Style and pose: {style}, {expression.replace('_', ' ')}, clean {backdrop} background. "
                "Centered head-and-shoulders square composition suitable for a social media profile."
            )
            data_uri = f"data:{photo_mime or 'image/jpeg'};base64,{base64.b64encode(photo_bytes).decode('ascii')}"
            qwen_payload = {
                "prompt": qwen_prompt,
                "image_urls": [data_uri],
                "image_size": "square_hd",
                "num_inference_steps": 28,
                "true_cfg_scale": 4.0,
            }
            if fal_key:
                qwen_url = "https://fal.run/fal-ai/qwen-image-edit-2511"
                qwen_headers = {"Authorization": f"Key {fal_key}", "Content-Type": "application/json"}
            else:
                qwen_url = "https://router.huggingface.co/fal-ai/fal-ai/qwen-image-edit-2511"
                qwen_headers = {"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"}

            try:
                resp = requests.post(qwen_url, json=qwen_payload, headers=qwen_headers, timeout=60)
                if not resp.ok:
                    if resp.status_code == 429:
                        _set_model_cooldown(qwen_model_key, 120)
                        last_err = PermissionError("AI image generation quota exceeded on Qwen Image Edit.")
                    elif resp.status_code in (401, 403):
                        _set_model_cooldown(qwen_model_key, 300)
                        last_err = RuntimeError("Qwen Image Edit authentication failed.")
                    elif resp.status_code == 404:
                        _set_model_cooldown(qwen_model_key, 300)
                        last_err = RuntimeError("Qwen Image Edit model unavailable.")
                    else:
                        _set_model_cooldown(qwen_model_key, 20)
                        last_err = RuntimeError(f"Qwen Image Edit error ({resp.status_code}).")
                else:
                    ct = (resp.headers.get('Content-Type') or '').lower()
                    if ct.startswith('image/'):
                        return resp.content, ct.split(';')[0], 'qwen'
                    qdata = resp.json()
                    images = qdata.get('images') or []
                    if images and images[0].get('url'):
                        img_resp = requests.get(images[0]['url'], timeout=30)
                        if img_resp.ok:
                            img_ct = (img_resp.headers.get('Content-Type') or 'image/png').split(';')[0]
                            return img_resp.content, img_ct, 'qwen'
                    last_err = RuntimeError("Qwen Image Edit did not return an image.")
            except requests.Timeout:
                _set_model_cooldown(qwen_model_key, 20)
                last_err = TimeoutError("Qwen Image Edit timed out.")
            except requests.RequestException:
                _set_model_cooldown(qwen_model_key, 20)
                last_err = RuntimeError("Qwen Image Edit connection failed.")

    if openai_key:
        try:
            resp = requests.post(
                "https://api.openai.com/v1/images/edits",
                headers={"Authorization": f"Bearer {openai_key}"},
                data={
                    "model": "gpt-image-1",
                    "prompt": prompt,
                    "size": "1024x1024",
                },
                files={"image": ("reference.jpg", photo_bytes, photo_mime or "image/jpeg")},
                timeout=60,
            )
            if not resp.ok:
                err_msg = f"OpenAI image API error ({resp.status_code})"
                try:
                    detail = resp.json().get('error', {}).get('message')
                    if detail:
                        err_msg = f"OpenAI ({resp.status_code}): {detail[:180]}"
                except Exception:
                    pass
                if resp.status_code == 429:
                    last_err = PermissionError(err_msg)
                else:
                    last_err = RuntimeError(err_msg)
            else:
                data = resp.json()
                items = data.get('data') or []
                if items and items[0].get('b64_json'):
                    return base64.b64decode(items[0]['b64_json']), 'image/png', 'openai'
                last_err = RuntimeError("OpenAI did not return an image.")
        except requests.Timeout:
            last_err = TimeoutError("OpenAI image API timed out.")
        except requests.RequestException:
            last_err = RuntimeError("OpenAI image API connection failed.")

    if last_err:
        raise last_err
    raise LookupError("ai_provider_unconfigured")


class Generate3DAvatarView(views.APIView):
    """
    POST /api/accounts/avatar/generate/
    Generates an Instagram/Meta-style 3D avatar preview from an uploaded selfie
    or the user's current profile picture.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        import base64
        import os
        from datetime import datetime, timezone as dt_timezone
        from django.core.cache import cache
        from rest_framework.parsers import MultiPartParser, FormParser, JSONParser

        day_key = datetime.now(dt_timezone.utc).strftime('%Y-%m-%d')
        rate_key = f"avatar_gen:{request.user.id}:{day_key}"

        try:
            used_today = int(cache.get(rate_key) or 0)
        except Exception:
            used_today = _AVATAR_GEN_FALLBACK_COUNTS.get(rate_key, 0)

        if used_today >= _AVATAR_GEN_DAILY_LIMIT:
            return Response(
                {
                    'error': f'Daily limit of {_AVATAR_GEN_DAILY_LIMIT} AI 3D avatar generations reached. Try again tomorrow or use the 3D Customizer.',
                    'remaining_today': 0,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        photo_file = request.FILES.get('photo')
        photo_bytes = None
        photo_mime = 'image/jpeg'

        if photo_file:
            if getattr(photo_file, 'size', 0) > 5 * 1024 * 1024:
                return Response({'error': 'Reference photo must be 5 MB or smaller.'}, status=status.HTTP_400_BAD_REQUEST)
            photo_mime = (getattr(photo_file, 'content_type', '') or 'image/jpeg').lower()
            if photo_mime not in ('image/jpeg', 'image/jpg', 'image/png', 'image/webp'):
                return Response({'error': 'Reference photo must be JPG, PNG, or WebP.'}, status=status.HTTP_400_BAD_REQUEST)
            if photo_mime == 'image/jpg':
                photo_mime = 'image/jpeg'
            photo_bytes = photo_file.read()
            try:
                import io
                from PIL import Image
                img = Image.open(io.BytesIO(photo_bytes))
                img.verify()
                if (img.format or '').upper() not in {'JPEG', 'PNG', 'WEBP'}:
                    return Response({'error': 'Uploaded file is not a valid JPG, PNG, or WebP image.'}, status=status.HTTP_400_BAD_REQUEST)
            except Exception:
                return Response({'error': 'Uploaded file is corrupted or not a valid image.'}, status=status.HTTP_400_BAD_REQUEST)
        elif request.user.avatar:
            try:
                with request.user.avatar.open('rb') as f:
                    photo_bytes = f.read()
                name_lower = (request.user.avatar.name or '').lower()
                if name_lower.endswith('.png'):
                    photo_mime = 'image/png'
                elif name_lower.endswith('.webp'):
                    photo_mime = 'image/webp'
            except Exception:
                photo_bytes = None

        if not photo_bytes:
            return Response(
                {'error': 'Please upload or capture a photo, or set a profile picture first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        style = str(request.data.get('style') or 'casual')
        backdrop = str(request.data.get('backdrop') or 'NOVA Purple')
        expression = str(request.data.get('expression') or 'wave_hi')

        inflight_key = f"avatar_gen_inflight:{request.user.id}"
        try:
            if not cache.add(inflight_key, '1', timeout=60):
                return Response(
                    {'error': 'An avatar generation is already in progress. Please wait a moment.'},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
        except Exception:
            pass

        try:
            img_bytes, img_mime, provider = generate_3d_avatar_image(
                photo_bytes=photo_bytes,
                photo_mime=photo_mime,
                style=style,
                backdrop=backdrop,
                expression=expression,
            )
        except LookupError:
            return Response(
                {
                    'error': 'AI 3D Avatar generation is not configured on this server (missing GEMINI_API_KEY or OPENAI_API_KEY). Use the 3D Customizer tab instead.',
                    'code': 'ai_provider_unconfigured',
                    'openai_configured': bool(os.getenv('OPENAI_API_KEY', '').strip()),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except PermissionError as exc:
            return Response(
                {
                    'error': "AI image generation is temporarily unavailable because the image provider's quota has been exceeded.",
                    'code': 'ai_quota_exceeded',
                    'retry_after': 60,
                    'openai_configured': bool(os.getenv('OPENAI_API_KEY', '').strip()),
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        except TimeoutError as exc:
            return Response(
                {'error': f'{exc} Please try again or use the 3D Customizer tab.'},
                status=status.HTTP_504_GATEWAY_TIMEOUT,
            )
        except Exception as exc:
            return Response(
                {'error': 'AI image generation is temporarily unavailable. Please try again or switch to the 3D Customizer.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        finally:
            try:
                cache.delete(inflight_key)
            except Exception:
                pass

        new_count = used_today + 1
        try:
            cache.set(rate_key, new_count, timeout=86400)
        except Exception:
            _AVATAR_GEN_FALLBACK_COUNTS[rate_key] = new_count

        b64 = base64.b64encode(img_bytes).decode('ascii')
        return Response(
            {
                'image_data_url': f'data:{img_mime};base64,{b64}',
                'provider': provider,
                'remaining_today': max(0, _AVATAR_GEN_DAILY_LIMIT - new_count),
            },
            status=status.HTTP_200_OK,
        )
