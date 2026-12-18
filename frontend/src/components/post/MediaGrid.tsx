import React, { useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { XVideoPlayer } from '@/components/media/XVideoPlayer';
import { XAudioPlayer } from '@/components/media/XAudioPlayer';

interface MediaItem {
  id: string;
  url: string;
  media_type: string;
}

export const MediaGrid: React.FC<{ media?: MediaItem[] }> = ({ media }) => {
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});

  if (!media || media.length === 0) return null;

  const audioItems = media.filter((m) => m.media_type === 'audio' && !failedIds[m.id]);
  const videoItems = media.filter((m) => m.media_type === 'video' && !failedIds[m.id]);
  const imageItems = media.filter(
    (m) => m.media_type !== 'audio' && m.media_type !== 'video' && !failedIds[m.id]
  );

  const count = imageItems.length;
  const gridClasses = {
    1: 'grid-cols-1',
    2: 'grid-cols-2',
    3: 'grid-cols-2',
    4: 'grid-cols-2',
  }[Math.min(count, 4)] || 'grid-cols-2';

  return (
    <div className="space-y-2.5 my-3">
      {/* Video Attachments (X / Twitter style exclusive playback & autopause) */}
      {videoItems.map((video) => (
        <div key={video.id} className="w-full">
          <XVideoPlayer
            id={video.id}
            src={video.url}
            onError={() => setFailedIds((prev) => ({ ...prev, [video.id]: true }))}
          />
        </div>
      ))}

      {/* Image Attachments */}
      {imageItems.length > 0 && (
        <div className={`grid gap-2 rounded-2xl overflow-hidden border border-border/60 max-h-[480px] ${gridClasses}`}>
          {imageItems.slice(0, 4).map((item, idx) => (
            <div
              key={item.id}
              className={`relative overflow-hidden bg-muted/40 ${
                count === 1
                  ? 'max-h-[460px] aspect-auto'
                  : count === 3 && idx === 0
                  ? 'col-span-2 aspect-[16/9]'
                  : 'aspect-[4/3]'
              }`}
            >
              <div
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedImage(item.url);
                }}
                className="group relative w-full h-full cursor-zoom-in"
              >
                <img
                  src={item.url}
                  alt="Post attachment"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  loading="lazy"
                  onError={() => setFailedIds((prev) => ({ ...prev, [item.id]: true }))}
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                  <Maximize2 className="w-5 h-5 text-white drop-shadow-md" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Audio Attachments (X Spaces / Voice Tweet style exclusive playback) */}
      {audioItems.map((audio) => (
        <div key={audio.id} className="w-full">
          <XAudioPlayer
            id={audio.id}
            src={audio.url}
            title="Audio Briefing / Voice Broadcast"
            subtitle="NEXUS Global Audio Stream"
            onError={() => setFailedIds((prev) => ({ ...prev, [audio.id]: true }))}
          />
        </div>
      ))}

      {/* Fullscreen Lightbox Modal */}
      <Dialog open={!!selectedImage} onOpenChange={() => setSelectedImage(null)}>
        <DialogContent className="max-w-4xl p-0 bg-black/90 border-none overflow-hidden flex items-center justify-center">
          {selectedImage && (
            <img
              src={selectedImage}
              alt="Fullscreen attachment"
              className="max-h-[85vh] max-w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
