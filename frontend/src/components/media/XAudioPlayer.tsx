'use client';

import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, Music, Volume2, VolumeX, Radio } from 'lucide-react';
import { usePlaybackStore } from '@/store/playback';

interface XAudioPlayerProps {
  id: string;
  src: string;
  title?: string;
  subtitle?: string;
  className?: string;
  onError?: () => void;
}

export const XAudioPlayer: React.FC<XAudioPlayerProps> = ({
  id,
  src,
  title = 'Voice Broadcast / Audio Briefing',
  subtitle = 'High-Fidelity Audio Stream',
  className = '',
  onError,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const { activeMediaId, setActiveMediaId, pauseAllExcept } = usePlaybackStore();

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [hasError, setHasError] = useState(false);

  // Sync with activeMediaId
  useEffect(() => {
    if (activeMediaId !== id && isPlaying) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    }
  }, [activeMediaId, id, isPlaying]);

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const audio = audioRef.current;
    if (!audio) return;

    if (audio.paused) {
      pauseAllExcept(audio);
      setActiveMediaId(id);
      audio.play().then(() => {
        setIsPlaying(true);
      }).catch((err) => {
        console.warn('Audio playback error:', err);
      });
    } else {
      audio.pause();
      setIsPlaying(false);
      if (activeMediaId === id) {
        setActiveMediaId(null);
      }
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration || 0);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = (e.clientX - rect.left) / rect.width;
    if (audioRef.current && duration > 0) {
      audioRef.current.currentTime = pos * duration;
      setCurrentTime(pos * duration);
    }
  };

  const toggleMuteAudio = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (audioRef.current) {
      audioRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const formatTime = (seconds: number) => {
    if (isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  // Visualizer bar heights
  const bars = [35, 60, 40, 80, 50, 95, 70, 45, 65, 85, 40, 75, 55, 90, 60, 40, 80, 50, 70, 45];

  if (hasError) return null;

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      className={`p-4 rounded-2xl border border-border/80 bg-gradient-to-r from-card/90 via-card/60 to-card/90 backdrop-blur-md shadow-sm transition-all hover:border-primary/40 ${className}`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onError={() => {
          setHasError(true);
          onError?.();
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setActiveMediaId(null);
        }}
      />

      <div className="flex items-center gap-3.5">
        {/* X-style Circular Play/Pause Button */}
        <button
          type="button"
          onClick={handleTogglePlay}
          className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition-all shadow-md ${
            isPlaying
              ? 'bg-primary text-white scale-105 shadow-primary/30'
              : 'bg-primary/15 text-primary hover:bg-primary/25 hover:scale-105'
          }`}
        >
          {isPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 ml-0.5 fill-current" />
          )}
        </button>

        {/* Info & Animated Waveform */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1.5">
            <div className="truncate">
              <p className="font-bold text-xs text-foreground truncate flex items-center gap-1.5">
                <span>{title}</span>
                {isPlaying && (
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">{subtitle}</p>
            </div>

            <button
              type="button"
              onClick={toggleMuteAudio}
              className="p-1 text-muted-foreground hover:text-foreground transition-colors ml-2"
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-destructive" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Equalizer Waveform & Scrubber */}
          <div
            onClick={handleSeek}
            className="relative h-6 w-full flex items-center gap-1 cursor-pointer group"
          >
            {/* Visualizer bars */}
            <div className="absolute inset-0 flex items-center justify-between gap-1 opacity-75">
              {bars.map((height, idx) => {
                const barProgress = (idx / bars.length) * 100;
                const isPassed = barProgress <= progressPercent;
                return (
                  <div
                    key={idx}
                    className={`flex-1 rounded-full transition-all duration-150 ${
                      isPassed ? 'bg-primary' : 'bg-muted-foreground/30'
                    } ${isPlaying ? 'animate-pulse' : ''}`}
                    style={{
                      height: `${isPlaying ? Math.max(25, (height * (idx % 2 === 0 ? 1 : 0.7))) : height}%`,
                    }}
                  />
                );
              })}
            </div>

            {/* Invisible touch/click scrubber layer */}
            <div className="absolute inset-0 z-10" />
          </div>

          {/* Timestamp */}
          <div className="flex justify-between text-[10px] text-muted-foreground font-mono mt-1">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
