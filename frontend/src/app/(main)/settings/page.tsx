'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { UserAvatar } from '@/components/user/UserAvatar';
import { api } from '@/lib/api';
import { SUPPORTED_LANGUAGES, useI18n } from '@/lib/i18n';
import { Shield, Bell, Moon, KeyRound, LogOut, CheckCircle2, UserCheck, UserX, Users, Globe } from 'lucide-react';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { user, logout, setUser } = useAuthStore();
  const { lang, t, setAppLanguage } = useI18n();
  const [isSavingLang, setIsSavingLang] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const [privateAccount, setPrivateAccount] = useState(user?.is_private || false);
  const [dmPrivacy, setDmPrivacy] = useState(true);

  // Pending Follow Requests (Like Instagram / X)
  const { data: followRequestsData, refetch: refetchRequests } = useQuery({
    queryKey: ['follow-requests'],
    queryFn: async () => {
      const res = await api.get('/api/accounts/follow-requests/');
      return res.data?.results || (Array.isArray(res.data) ? res.data : []);
    },
    enabled: !!user,
  });
  const followRequests = Array.isArray(followRequestsData) ? followRequestsData : [];

  // Notification Preferences
  const { data: notifPrefsData } = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: async () => {
      const res = await api.get('/api/notifications/preferences/');
      return res.data;
    },
    enabled: !!user,
  });

  const [prefs, setPrefs] = useState<any>({
    messages: true,
    requests: true,
    reactions: true,
    replies: true,
    follows: true,
    push: true,
  });

  useEffect(() => {
    if (notifPrefsData) {
      setPrefs((prev: any) => ({ ...prev, ...notifPrefsData }));
    }
  }, [notifPrefsData]);

  const handleTogglePref = async (key: string, val: boolean) => {
    const next = { ...prefs, [key]: val };
    setPrefs(next);
    try {
      await api.patch('/api/notifications/preferences/', { [key]: val });
      toast.success('Preferences updated');
    } catch {
      toast.error('Failed to update preference');
      setPrefs(prefs);
    }
  };

  // Presence Privacy Settings (NOVA 2.1)
  const { data: presenceSettingsData } = useQuery({
    queryKey: ['presence-settings'],
    queryFn: async () => {
      const res = await api.get('/api/messaging/presence/settings/');
      return res.data;
    },
    enabled: !!user,
  });

  const [presenceSettings, setPresenceSettings] = useState({
    show_online_status: true,
    show_last_seen: true,
  });

  useEffect(() => {
    if (presenceSettingsData) {
      setPresenceSettings(presenceSettingsData);
    }
  }, [presenceSettingsData]);

  const handleTogglePresenceSetting = async (key: 'show_online_status' | 'show_last_seen', val: boolean) => {
    const next = { ...presenceSettings, [key]: val };
    setPresenceSettings(next);
    try {
      await api.patch('/api/messaging/presence/settings/', { [key]: val });
      toast.success('Presence privacy updated');
    } catch {
      toast.error('Failed to update presence setting');
      setPresenceSettings(presenceSettings);
    }
  };

  const handleTogglePrivate = async (val: boolean) => {
    setPrivateAccount(val);
    try {
      await api.patch('/api/accounts/profile/me/', { is_private: val });
      if (user) {
        setUser({ ...user, is_private: val });
      }
      toast.success(val ? 'Account is now Private (requests required)' : 'Account is now Public');
    } catch {
      toast.error('Failed to update privacy setting');
      setPrivateAccount(!val);
    }
  };

  const handleAcceptRequest = async (id: string, requesterName: string) => {
    try {
      await api.post(`/api/accounts/follow-requests/${id}/accept/`);
      toast.success(`Accepted follow request from @${requesterName}`);
      refetchRequests();
    } catch {
      toast.error('Failed to accept request');
    }
  };

  const handleRejectRequest = async (id: string) => {
    try {
      await api.post(`/api/accounts/follow-requests/${id}/reject/`);
      toast.info('Follow request removed');
      refetchRequests();
    } catch {
      toast.error('Failed to remove request');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== newPasswordConfirm) {
      setPasswordError('New passwords do not match.');
      return;
    }

    try {
      await api.post('/api/accounts/password/change/', {
        old_password: oldPassword,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      });
      setPasswordSuccess(true);
      setPasswordError('');
      setOldPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
    } catch (err: any) {
      setPasswordError(err?.response?.data?.old_password || 'Failed to change password.');
    }
  };

  const handleLanguageChange = async (nextLang: string) => {
    setIsSavingLang(true);
    try {
      await setAppLanguage(nextLang);
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-overview'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-sports'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-weather'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-briefing'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-article'] });
      toast.success(t('settings.language_saved'));
    } catch {
      toast.error(t('settings.language_error'));
    } finally {
      setIsSavingLang(false);
    }
  };

  return (
    <div className="p-4 max-w-xl mx-auto space-y-8">
      <header className="pb-3 border-b border-border">
        <h1 className="text-xl font-bold">{t('settings.title')}</h1>
        <p className="text-xs text-muted-foreground mt-0.5">{t('settings.subtitle')}</p>
      </header>

      {/* Language & Region */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Globe className="w-4 h-4 text-primary" />
          <span>{t('settings.language_title')}</span>
        </div>
        <div className="p-4 rounded-2xl bg-card border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-medium text-sm">{t('auth.preferred_language')}</p>
            <p className="text-xs text-muted-foreground">{t('settings.language_desc')}</p>
          </div>
          <select
            aria-label={t('auth.preferred_language')}
            value={lang}
            disabled={isSavingLang}
            onChange={(e) => void handleLanguageChange(e.target.value)}
            className="h-9 px-3 rounded-xl border border-input bg-background text-sm text-foreground shrink-0"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeName} ({l.name})
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Appearance */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Moon className="w-4 h-4 text-primary" />
          <span>{t('settings.appearance')}</span>
        </div>
        <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between">
          <div>
            <p className="font-medium text-sm">{t('settings.dark_mode')}</p>
            <p className="text-xs text-muted-foreground">Toggle between light and dark mode</p>
          </div>
          <ThemeToggle />
        </div>
      </section>

      {/* Privacy & Security (Instagram / X-style) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Shield className="w-4 h-4 text-primary" />
          <span>{t('settings.privacy')}</span>
        </div>

        <div className="space-y-2">
          {/* Private Account Switch */}
          <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">{t('settings.private_account')}</p>
              <p className="text-xs text-muted-foreground">
                {t('settings.private_account_desc')}
              </p>
            </div>
            <Switch
              checked={privateAccount}
              onCheckedChange={handleTogglePrivate}
            />
          </div>

          {/* DM Privacy Switch */}
          <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Allow Message Requests from Everyone</p>
              <p className="text-xs text-muted-foreground">
                When disabled, only accounts you follow can start new direct conversations.
              </p>
            </div>
            <Switch
              checked={dmPrivacy}
              onCheckedChange={setDmPrivacy}
            />
          </div>

          {/* Show Online Status Switch */}
          <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Show Online Activity Status</p>
              <p className="text-xs text-muted-foreground">
                Allow accounts you message or follow to see when you are active.
              </p>
            </div>
            <Switch
              checked={presenceSettings.show_online_status}
              onCheckedChange={(val) => handleTogglePresenceSetting('show_online_status', val)}
            />
          </div>

          {/* Show Last Seen Switch */}
          <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Show Last Seen Timestamp</p>
              <p className="text-xs text-muted-foreground">
                Display when you were last online when you disconnect.
              </p>
            </div>
            <Switch
              checked={presenceSettings.show_last_seen}
              onCheckedChange={(val) => handleTogglePresenceSetting('show_last_seen', val)}
            />
          </div>
        </div>

        {/* Pending Follow Requests Panel */}
        <div className="p-4 rounded-2xl bg-card border border-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span className="font-semibold text-sm">Follow Requests</span>
            </div>
            {followRequests && followRequests.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary text-white">
                {followRequests.length} pending
              </span>
            )}
          </div>

          {followRequests && followRequests.length > 0 ? (
            <div className="divide-y divide-border/60 -mx-4 px-4 pt-1">
              {followRequests.map((req: any) => (
                <div key={req.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar user={req.requester} size="sm" />
                    <div className="truncate">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {req.requester?.display_name || req.requester?.username}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        @{req.requester?.username}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => handleAcceptRequest(req.id, req.requester?.username)}
                      className="h-7 text-xs px-3 rounded-lg gap-1 font-semibold"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRejectRequest(req.id)}
                      className="h-7 text-xs px-2.5 rounded-lg border-border hover:border-destructive hover:text-destructive"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-1">
              {privateAccount
                ? 'No pending follow requests right now.'
                : 'Your account is public. Turn on Private Account above if you want to approve followers.'}
            </p>
          )}
        </div>
      </section>

      {/* Notification Preferences */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Bell className="w-4 h-4 text-primary" />
          <span>Notification Preferences</span>
        </div>
        <div className="p-4 rounded-2xl bg-card border border-border space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Direct Messages</p>
              <p className="text-xs text-muted-foreground">Receive alerts when someone sends you a direct message.</p>
            </div>
            <Switch
              checked={prefs.messages ?? true}
              onCheckedChange={(val) => handleTogglePref('messages', val)}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Message Requests</p>
              <p className="text-xs text-muted-foreground">Receive alerts for new message requests from non-followers.</p>
            </div>
            <Switch
              checked={prefs.requests ?? true}
              onCheckedChange={(val) => handleTogglePref('requests', val)}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Emoji Reactions</p>
              <p className="text-xs text-muted-foreground">Notify when someone reacts to your messages.</p>
            </div>
            <Switch
              checked={prefs.reactions ?? true}
              onCheckedChange={(val) => handleTogglePref('reactions', val)}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">Threaded Replies & Mentions</p>
              <p className="text-xs text-muted-foreground">Notify when someone quotes or replies to your messages.</p>
            </div>
            <Switch
              checked={prefs.replies ?? true}
              onCheckedChange={(val) => handleTogglePref('replies', val)}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">New Followers</p>
              <p className="text-xs text-muted-foreground">Notify when another user follows your profile.</p>
            </div>
            <Switch
              checked={prefs.follows ?? true}
              onCheckedChange={(val) => handleTogglePref('follows', val)}
            />
          </div>
        </div>
      </section>

      {/* Password Change */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <KeyRound className="w-4 h-4 text-primary" />
          <span>Change Password</span>
        </div>
        <form onSubmit={handlePasswordChange} className="p-4 rounded-2xl bg-card border border-border space-y-3.5">
          {passwordSuccess && (
            <div className="flex items-center gap-2 text-xs text-green-500 font-semibold p-2.5 rounded-xl bg-green-500/10">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Password updated successfully.</span>
            </div>
          )}
          {passwordError && (
            <div className="text-xs text-destructive font-semibold p-2.5 rounded-xl bg-destructive/10">
              {passwordError}
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="oldPass">Current Password</Label>
            <Input
              id="oldPass"
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              required
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="newPass">New Password</Label>
            <Input
              id="newPass"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="confirmPass">Confirm New Password</Label>
            <Input
              id="confirmPass"
              type="password"
              value={newPasswordConfirm}
              onChange={(e) => setNewPasswordConfirm(e.target.value)}
              required
              className="rounded-xl"
            />
          </div>
          <Button type="submit" className="w-full rounded-xl py-5 text-xs font-semibold">
            Update Password
          </Button>
        </form>
      </section>

      {/* Session Management */}
      <section className="space-y-3 pt-4 border-t border-border">
        <Button
          variant="destructive"
          onClick={logout}
          className="w-full rounded-xl py-5 text-xs font-semibold gap-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out of NOVA</span>
        </Button>
      </section>
    </div>
  );
}
