'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ListFilter, Plus, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';

export default function ListsPage() {
  const { user } = useAuthStore();
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const { data: lists, isLoading, refetch } = useQuery({
    queryKey: ['user-lists'],
    queryFn: async () => {
      const res = await api.get('/api/lists/');
      return res.data?.results || res.data || [];
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsCreating(true);
    try {
      await api.post('/api/lists/', { name: name.trim(), description: description.trim() });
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
        <h1 className="text-lg font-bold tracking-tight text-foreground">{t('lists.title')}</h1>
        <Button
          size="sm"
          onClick={() => setCreateOpen(true)}
          className="rounded-full gap-1.5 h-8 px-3 text-xs shadow-sm shadow-primary/20"
        >
          <Plus className="w-3.5 h-3.5" />
          Create List
        </Button>
      </header>

      {!user ? (
        <EmptyState
          icon={ListFilter}
          title="Sign in to curate custom feeds"
          description="Create lists to follow specific groups of creators without following them directly."
          actionLabel="Sign In"
          onAction={() => window.location.href = '/login'}
        />
      ) : isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : lists && lists.length > 0 ? (
        <div className="divide-y divide-border/60">
          {lists.map((l: any) => (
            <Link
              key={l.id}
              href={`/lists/${l.id}`}
              className="p-4 block hover:bg-card/40 transition-colors"
            >
              <h3 className="font-bold text-sm text-foreground">{l.name}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{l.description || 'No description'}</p>
              <p className="text-[11px] text-muted-foreground mt-2">{l.member_count} members</p>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={ListFilter}
          title="Curate custom feeds"
          description="Create lists to follow specific groups of creators without following them directly."
          actionLabel="Create a List"
          onAction={() => setCreateOpen(true)}
        />
      )}

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">New List</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">List Name</label>
              <Input
                placeholder="Design Inspiration"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="rounded-xl mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Description (optional)</label>
              <Input
                placeholder="Top UI/UX designers"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded-xl mt-1"
              />
            </div>
            <Button
              type="submit"
              disabled={isCreating || !name.trim()}
              className="w-full rounded-xl py-5 text-xs font-semibold"
            >
              {isCreating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : 'Create List'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
