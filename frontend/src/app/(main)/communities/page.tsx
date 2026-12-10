'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Users2, Plus, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';

export default function CommunitiesPage() {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const { data: communities, isLoading, refetch } = useQuery({
    queryKey: ['communities'],
    queryFn: async () => {
      const res = await api.get('/api/communities/');
      return res.data?.results || res.data || [];
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsCreating(true);
    try {
      await api.post('/api/communities/', { name: name.trim(), description: description.trim() });
      setName('');
      setDescription('');
      setCreateOpen(false);
      refetch();
    } catch (err) {
      console.error(err);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3.5 flex items-center justify-between">
        <h1 className="text-lg font-bold tracking-tight text-foreground">{t('communities.title')}</h1>
        <Button
          size="sm"
          onClick={() => setCreateOpen(true)}
          className="rounded-full gap-1.5 h-8 px-3 text-xs shadow-sm shadow-primary/20"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Community
        </Button>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : communities && communities.length > 0 ? (
        <div className="divide-y divide-border/60">
          {communities.map((c: any) => (
            <Link
              key={c.id}
              href={`/communities/${c.slug}`}
              className="p-4 block hover:bg-card/40 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-foreground">{c.name}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{c.description || 'No description'}</p>
                </div>
                <span className="text-xs bg-secondary px-2.5 py-1 rounded-full text-muted-foreground font-medium">
                  {c.member_count} members
                </span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Users2}
          title="Find your tribe"
          description="Communities are spaces for conversations around shared passions."
          actionLabel="Create a Community"
          onAction={() => setCreateOpen(true)}
        />
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">New Community</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Community Name</label>
              <Input
                placeholder="Tech Innovators"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="rounded-xl mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Description</label>
              <Textarea
                placeholder="What is this community about?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="rounded-xl mt-1 resize-none"
              />
            </div>
            <Button
              type="submit"
              disabled={isCreating || !name.trim()}
              className="w-full rounded-xl py-5 text-xs font-semibold"
            >
              {isCreating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : 'Create Community'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
