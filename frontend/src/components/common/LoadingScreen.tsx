import React from 'react';
import { NexusLogo } from './NexusLogo';

export const LoadingScreen: React.FC<{ message?: string }> = ({ message = 'Loading NOVA...' }) => {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background">
      <div className="animate-pulse flex flex-col items-center gap-4">
        <NexusLogo size={48} showText={false} />
        <div className="h-1.5 w-32 bg-muted overflow-hidden rounded-full">
          <div className="h-full bg-primary animate-[shimmer_1.5s_infinite]" />
        </div>
        <p className="text-xs text-muted-foreground font-medium tracking-wide uppercase">{message}</p>
      </div>
    </div>
  );
};
