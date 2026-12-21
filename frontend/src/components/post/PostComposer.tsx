'use client';

import React, { useState, useRef } from 'react';
import { Image, Video, Music, X, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { UserAvatar } from '@/components/user/UserAvatar';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

interface PostComposerProps {
  onPostCreated?: (newPost: any) => void;
  placeholder?: string;
  parentId?: string;
  isReply?: boolean;
}

export const PostComposer: React.FC<PostComposerProps> = ({
  onPostCreated,
  placeholder,
  parentId,
  isReply = false,
}) => {
  const { user } = useAuthStore();
  const { t } = useI18n();
  const effectivePlaceholder = placeholder || t('post.whats_happening');
  const [content, setContent] = useState('');
  const [mediaFiles, setMediaFiles] = useState<{ id: string; url: string; file: File }[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!user) return null;

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const formData = new FormData();
      formData.append('file', file);

      try {
        const res = await api.post('/api/media/upload/', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        setMediaFiles((prev) => [...prev, { id: res.data.id, url: res.data.url, file }]);
      } catch (err) {
        console.error('Failed to upload file:', err);
      }
    }
  };

  const removeMedia = (id: string) => {
    setMediaFiles((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSubmit = async () => {
    if (!content.trim() && mediaFiles.length === 0) return;
    setIsSubmitting(true);

    try {
      const payload: any = {
        content: content.trim(),
        media_ids: mediaFiles.map((m) => m.id),
      };

      let endpoint = '/api/posts/';
      if (isReply && parentId) {
        endpoint = `/api/posts/${parentId}/replies/`;
      }

      const res = await api.post(endpoint, payload);
      setContent('');
      setMediaFiles([]);
      if (onPostCreated) {
        onPostCreated(res.data);
      }
    } catch (err) {
      console.error('Failed to create post:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const charCount = content.length;
  const maxChars = 2000;

  return (
    <div className={`${isReply ? 'px-4 py-3 space-y-0 bg-background' : 'p-4 bg-card/20'} border-b border-border/80 flex gap-3`}>
      <UserAvatar user={user} size="md" />
      <div className={`flex-1 min-w-0 ${isReply ? 'space-y-2' : 'space-y-3'}`}>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={effectivePlaceholder}
          rows={isReply ? 2 : 3}
          className={`w-full bg-transparent resize-none border-none outline-none text-foreground placeholder:text-muted-foreground text-sm leading-relaxed ${
            isReply ? 'min-h-[68px]' : ''
          }`}
          maxLength={maxChars}
        />

        {/* Media Preview */}
        {mediaFiles.length > 0 && (
          <div className="grid grid-cols-2 gap-2 my-2">
            {mediaFiles.map((item) => {
              const isAudio = item.file?.type?.startsWith('audio/');
              const isVideo = item.file?.type?.startsWith('video/');

              return (
                <div key={item.id} className="relative rounded-xl overflow-hidden border border-border aspect-[16/9] bg-muted/20 flex items-center justify-center">
                  {isAudio ? (
                    <div className="flex flex-col items-center gap-1.5 p-3 text-center">
                      <Music className="w-6 h-6 text-primary animate-bounce" />
                      <span className="text-[11px] font-medium text-foreground truncate max-w-[130px]">
                        {item.file.name}
                      </span>
                      <span className="text-[9px] text-muted-foreground uppercase">Audio Track</span>
                    </div>
                  ) : isVideo ? (
                    <video src={item.url} className="w-full h-full object-cover" muted />
                  ) : (
                    <img src={item.url} alt="Upload preview" className="w-full h-full object-cover" />
                  )}

                  <button
                    type="button"
                    onClick={() => removeMedia(item.id)}
                    className="absolute top-2 right-2 p-1 rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Action Toolbar */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t border-border/60 ${isReply ? 'pt-1.5' : 'pt-2'}`}>
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*"
              multiple
              className="hidden"
              onChange={handleFileSelect}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs text-primary hover:bg-primary/10 rounded-full shrink-0"
              aria-label={t('post.image')}
              title={t('post.image')}
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.accept = 'image/*';
                  fileInputRef.current.click();
                }
              }}
            >
              <Image className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('post.image')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs text-primary hover:bg-primary/10 rounded-full shrink-0"
              aria-label={t('post.video')}
              title={t('post.video')}
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.accept = 'video/*';
                  fileInputRef.current.click();
                }
              }}
            >
              <Video className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('post.video')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs text-primary hover:bg-primary/10 rounded-full shrink-0"
              aria-label={t('post.audio')}
              title={t('post.audio')}
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.accept = 'audio/*';
                  fileInputRef.current.click();
                }
              }}
            >
              <Music className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('post.audio')}</span>
            </Button>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 ml-auto">
            <span className={`text-xs ${charCount > maxChars - 50 ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
              {maxChars - charCount}
            </span>
            <Button
              onClick={handleSubmit}
              disabled={isSubmitting || (!content.trim() && mediaFiles.length === 0)}
              className="rounded-full px-5 h-8 font-semibold text-xs shadow-sm shadow-primary/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  {t('post.posting')}
                </>
              ) : (
                isReply ? t('common.reply') : t('nav.post')
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
