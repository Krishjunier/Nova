'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import {
  ShieldCheck,
  Flag,
  Scale,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Send,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/common/EmptyState';

export default function SafetyCenterPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [appealText, setAppealText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: reputation, isLoading: loadingRep } = useQuery({
    queryKey: ['account-reputation'],
    queryFn: async () => {
      const res = await api.get('/api/moderation/reputation/');
      return res.data;
    },
    enabled: !!user,
  });

  const { data: myReports = [] } = useQuery({
    queryKey: ['my-reports'],
    queryFn: async () => {
      const res = await api.get('/api/moderation/reports/mine/');
      return Array.isArray(res.data) ? res.data : res.data?.results || [];
    },
    enabled: !!user,
  });

  const { data: myAppeals = [] } = useQuery({
    queryKey: ['my-appeals'],
    queryFn: async () => {
      const res = await api.get('/api/moderation/appeals/');
      return Array.isArray(res.data) ? res.data : res.data?.results || [];
    },
    enabled: !!user,
  });

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealText.trim()) return;
    setIsSubmitting(true);
    try {
      await api.post('/api/moderation/appeals/', { explanation: appealText.trim() });
      toast.success('Appeal submitted for moderation review.');
      setAppealText('');
      queryClient.invalidateQueries({ queryKey: ['my-appeals'] });
    } catch {
      toast.error('Failed to submit appeal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="p-6">
        <EmptyState
          icon={ShieldCheck}
          title="Sign in to view Trust & Safety"
          description="Monitor your account reputation, review submitted reports, and manage appeals."
          actionLabel="Sign in"
          onAction={() => (window.location.href = '/login')}
        />
      </div>
    );
  }

  const tierColors: Record<string, string> = {
    trusted: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30',
    standard: 'text-blue-500 bg-blue-500/10 border-blue-500/30',
    probation: 'text-amber-500 bg-amber-500/10 border-amber-500/30',
    restricted: 'text-rose-500 bg-rose-500/10 border-rose-500/30',
  };

  return (
    <div className="pb-16 min-h-screen">
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-bold tracking-tight text-foreground">Trust & Safety</h1>
        </div>
        <span className="text-xs text-muted-foreground font-medium">@{user.username}</span>
      </header>

      <div className="p-4 space-y-6">
        {/* Account Reputation Card */}
        <section className="p-4 rounded-2xl border border-border bg-card/50 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Account Reputation & Trust</h2>
            {reputation?.tier && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${
                  tierColors[reputation.tier] || tierColors.standard
                }`}
              >
                {reputation.tier}
              </span>
            )}
          </div>

          {loadingRep ? (
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold text-foreground">{reputation?.score ?? 75}</span>
                <span className="text-xs text-muted-foreground">/ 100 Trust Score</span>
              </div>

              {reputation?.factors?.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-border/50">
                  {reputation.factors.map((f: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{f.label}</span>
                      <span className={f.delta >= 0 ? 'text-emerald-500 font-semibold' : 'text-rose-500 font-semibold'}>
                        {f.delta >= 0 ? `+${f.delta}` : f.delta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Submit Appeal */}
        <section className="p-4 rounded-2xl border border-border bg-card/50 space-y-3">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground">Submit a Moderation Appeal</h2>
          </div>
          <form onSubmit={handleSubmitAppeal} className="space-y-3">
            <Textarea
              value={appealText}
              onChange={(e) => setAppealText(e.target.value)}
              placeholder="Explain why a moderation decision or content flag should be reviewed..."
              className="min-h-[80px] text-sm"
            />
            <Button type="submit" size="sm" disabled={isSubmitting || !appealText.trim()} className="gap-1.5">
              <Send className="w-3.5 h-3.5" />
              {isSubmitting ? 'Submitting...' : 'Submit Appeal'}
            </Button>
          </form>

          {myAppeals.length > 0 && (
            <div className="pt-3 border-t border-border/50 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase">Your Appeals</p>
              {myAppeals.map((a: any) => (
                <div key={a.id} className="p-3 rounded-xl bg-secondary/30 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold capitalize text-foreground">Status: {a.status}</span>
                    <span className="text-muted-foreground">{new Date(a.created_at).toLocaleDateString()}</span>
                  </div>
                  <p className="text-muted-foreground">{a.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* My Reports */}
        <section className="p-4 rounded-2xl border border-border bg-card/50 space-y-3">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-rose-500" />
            <h2 className="text-sm font-bold text-foreground">Submitted Reports ({myReports.length})</h2>
          </div>
          {myReports.length === 0 ? (
            <p className="text-xs text-muted-foreground">You haven&apos;t submitted any reports.</p>
          ) : (
            <div className="space-y-2">
              {myReports.map((r: any) => (
                <div key={r.id} className="p-3 rounded-xl bg-secondary/30 text-xs flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">
                      @{r.reported_username} · <span className="capitalize">{r.reason.replace('_', ' ')}</span>
                    </p>
                    {r.details && <p className="text-muted-foreground mt-0.5 line-clamp-1">{r.details}</p>}
                  </div>
                  <span className="flex items-center gap-1 capitalize font-medium text-muted-foreground">
                    {r.status === 'pending' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    )}
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
