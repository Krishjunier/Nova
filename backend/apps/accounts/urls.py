from django.urls import path
from .views import (
    RegisterView, SendRegistrationOTPView, VerifyRegistrationOTPView, UsernameAvailabilityView,
    LoginView, LogoutView, SessionCheckView, CSRFTokenView,
    ProfileDetailView, FollowToggleView, FollowersListView, FollowingListView,
    PasswordChangeView, BlockToggleView, MuteToggleView, FirebaseAuthView,
    FollowRequestListView, FollowRequestActionView, FollowerRemoveView,
    Generate3DAvatarView,
)

urlpatterns = [
    path('csrf/', CSRFTokenView.as_view(), name='csrf-token'),
    path('register/', RegisterView.as_view(), name='register'),
    path('register/send-otp/', SendRegistrationOTPView.as_view(), name='register-send-otp'),
    path('register/verify-otp/', VerifyRegistrationOTPView.as_view(), name='register-verify-otp'),
    path('username-availability/', UsernameAvailabilityView.as_view(), name='username-availability'),
    path('login/', LoginView.as_view(), name='login'),
    path('firebase/', FirebaseAuthView.as_view(), name='firebase-auth'),
    path('logout/', LogoutView.as_view(), name='logout'),
    path('session/', SessionCheckView.as_view(), name='session-check'),
    path('password/change/', PasswordChangeView.as_view(), name='password-change'),
    path('avatar/generate/', Generate3DAvatarView.as_view(), name='generate-3d-avatar'),
    path('profile/<str:username>/', ProfileDetailView.as_view(), name='profile-detail'),
    path('profile/<str:username>/follow/', FollowToggleView.as_view(), name='follow-toggle'),
    path('profile/<str:username>/followers/', FollowersListView.as_view(), name='followers-list'),
    path('profile/<str:username>/following/', FollowingListView.as_view(), name='following-list'),
    path('profile/<str:username>/block/', BlockToggleView.as_view(), name='block-toggle'),
    path('profile/<str:username>/mute/', MuteToggleView.as_view(), name='mute-toggle'),
    path('follow-requests/', FollowRequestListView.as_view(), name='follow-requests-list'),
    path('follow-requests/<uuid:pk>/<str:action>/', FollowRequestActionView.as_view(), name='follow-request-action'),
    path('followers/<str:username>/remove/', FollowerRemoveView.as_view(), name='follower-remove'),
]
