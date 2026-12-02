import React from 'react';
import Image from 'next/image';

interface LogoProps {
  className?: string;
  size?: number;
  showText?: boolean;
}

export const NovaLogo: React.FC<LogoProps> = ({
  className = '',
  size = 36,
  showText = true,
}) => {
  return (
    <div className={`flex items-center gap-2.5 font-bold tracking-tight select-none ${className}`}>
      <div
        className="relative overflow-hidden rounded-xl shadow-md shadow-purple-500/20 ring-1 ring-white/10 shrink-0 bg-black flex items-center justify-center transition-transform hover:scale-105"
        style={{ width: size, height: size }}
      >
        <img
          src="/nova-icon.png"
          alt="NOVA"
          className="w-full h-full object-cover"
        />
      </div>
      {showText && (
        <span className="text-xl font-extrabold tracking-widest bg-gradient-to-r from-violet-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent drop-shadow-sm">
          NOVA
        </span>
      )}
    </div>
  );
};

// Backwards compatibility alias
export const NexusLogo = NovaLogo;
export default NovaLogo;
