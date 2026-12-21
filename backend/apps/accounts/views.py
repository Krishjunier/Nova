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
        res['is_new_user'] = is_new_user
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

            user = User.objects.create(
                username=username,
                email=email,
                display_name=display_name or username.capitalize(),
                is_active=True,
            )
            user.set_unusable_password()
            user.save()

        login(request, user)
        sync_mongo_user(user, is_online=True)

        profile_data = UserProfileSerializer(user, context={'request': request}).data
        res = dict(profile_data)
        res['user'] = profile_data
        res['is_new_user'] = is_new_user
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
            return self.request.user
        return get_object_or_404(User, username__iexact=username)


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
