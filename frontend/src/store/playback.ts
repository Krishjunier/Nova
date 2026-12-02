import { create } from 'zustand';

interface PlaybackState {
  activeMediaId: string | null;
  isMuted: boolean;
  setActiveMediaId: (id: string | null) => void;
  toggleMute: () => void;
  setMuted: (muted: boolean) => void;
  pauseAllExcept: (activeEl: HTMLMediaElement | null) => void;
}

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  activeMediaId: null,
  isMuted: true, // X / Twitter starts videos muted by default

  setActiveMediaId: (id) => {
    set({ activeMediaId: id });
  },

  toggleMute: () => {
    const nextMuted = !get().isMuted;
    set({ isMuted: nextMuted });
    // Update all video elements on page
    if (typeof document !== 'undefined') {
      const videos = document.querySelectorAll('video');
      videos.forEach((v) => {
        v.muted = nextMuted;
      });
    }
  },

  setMuted: (muted) => {
    set({ isMuted: muted });
  },

  pauseAllExcept: (activeEl) => {
    if (typeof document === 'undefined') return;
    const mediaElements = document.querySelectorAll<HTMLMediaElement>('video, audio');
    mediaElements.forEach((el) => {
      if (el !== activeEl && !el.paused) {
        el.pause();
      }
    });
  },
}));

// Global capture-phase listener to ensure no two audio/video elements play simultaneously
if (typeof window !== 'undefined') {
  window.addEventListener(
    'play',
    (event) => {
      const target = event.target as HTMLMediaElement;
      if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
        const store = usePlaybackStore.getState();
        store.pauseAllExcept(target);
      }
    },
    true // Capture phase: catches all play events across the entire DOM tree
  );
}
