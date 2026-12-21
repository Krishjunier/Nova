'use client';

import React, { Component, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

export interface AvatarConfig {
  bgId: string;
  skinColor: string;
  faceShape: 'oval' | 'round' | 'square';
  hairStyle: 'fade' | 'wavy' | 'long' | 'curly' | 'spiky' | 'bob' | 'bald';
  hairColor: string;
  eyeStyle: 'classic' | 'happy' | 'wink' | 'cool';
  eyeColor: string;
  eyebrowStyle: 'natural' | 'arched' | 'bold';
  mouthStyle: 'smile' | 'grin' | 'smirk' | 'neutral';
  facialHair: 'none' | 'stubble' | 'goatee' | 'beard';
  glasses: 'none' | 'round' | 'square' | 'shades';
  accessory: 'none' | 'headphones' | 'cap';
  outfitStyle: 'tee' | 'hoodie' | 'collar';
  outfitColor: string;
}

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  bgId: 'nova',
  skinColor: '#F1C27D',
  faceShape: 'oval',
  hairStyle: 'fade',
  hairColor: '#1F1B24',
  eyeStyle: 'classic',
  eyeColor: '#2B2118',
  eyebrowStyle: 'natural',
  mouthStyle: 'smile',
  facialHair: 'none',
  glasses: 'none',
  accessory: 'none',
  outfitStyle: 'hoodie',
  outfitColor: '#6C47FF',
};

export const AVATAR_BG_OPTIONS = [
  { id: 'nova', label: 'NOVA Purple', c1: '#6C47FF', c2: '#311B92' },
  { id: 'midnight', label: 'Midnight', c1: '#1E293B', c2: '#090D16' },
  { id: 'sunset', label: 'Sunset', c1: '#F97316', c2: '#DB2777' },
  { id: 'ocean', label: 'Ocean', c1: '#0EA5E9', c2: '#1D4ED8' },
  { id: 'emerald', label: 'Emerald', c1: '#10B981', c2: '#065F46' },
  { id: 'rose', label: 'Rose', c1: '#EC4899', c2: '#7E22CE' },
  { id: 'amber', label: 'Gold', c1: '#F59E0B', c2: '#B45309' },
  { id: 'slate', label: 'Slate', c1: '#475569', c2: '#0F172A' },
] as const;

interface Avatar3DCanvasProps {
  config?: Partial<AvatarConfig> | null;
  mode?: 'interactive' | 'wave';
  className?: string;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
}

class WebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

const CharacterBust: React.FC<{ config: AvatarConfig; mode: 'interactive' | 'wave' }> = ({
  config,
  mode,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const armGroupRef = useRef<THREE.Group>(null);
  const leftEyeRef = useRef<THREE.Group>(null);
  const rightEyeRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (rootRef.current) {
      rootRef.current.position.y = -0.35 + Math.sin(t * 1.8) * 0.025;
    }

    if (headGroupRef.current) {
      if (mode === 'wave') {
        headGroupRef.current.rotation.z = Math.sin(t * 2.5) * 0.08;
        headGroupRef.current.rotation.y = Math.sin(t * 1.6) * 0.16;
      } else {
        headGroupRef.current.rotation.y = Math.sin(t * 0.8) * 0.06;
        headGroupRef.current.rotation.z = Math.sin(t * 1.1) * 0.02;
      }
    }

    if (armGroupRef.current && mode === 'wave') {
      armGroupRef.current.rotation.z = -0.35 + Math.sin(t * 6.5) * 0.42;
      armGroupRef.current.rotation.x = Math.sin(t * 3.2) * 0.08;
    }

    // Subtle periodic blink every ~4s
    const blinkPhase = t % 4.0;
    const scaleY = blinkPhase > 3.85 ? 0.12 : 1;
    if (leftEyeRef.current && config.eyeStyle !== 'happy') {
      leftEyeRef.current.scale.y = scaleY;
    }
    if (rightEyeRef.current && config.eyeStyle !== 'happy' && config.eyeStyle !== 'wink') {
      rightEyeRef.current.scale.y = scaleY;
    }
  });

  const headScale: [number, number, number] = useMemo(() => {
    if (config.faceShape === 'round') return [1.08, 0.98, 1.02];
    if (config.faceShape === 'square') return [1.05, 1.02, 0.96];
    return [0.96, 1.08, 0.98];
  }, [config.faceShape]);

  const eyebrowY = config.eyebrowStyle === 'arched' ? 0.27 : 0.24;
  const eyebrowRadius = config.eyebrowStyle === 'bold' ? 0.032 : 0.02;

  return (
    <group ref={rootRef} position={[0, -0.35, 0]}>
      {/* Shoulders / Torso */}
      <group position={[0, -0.58, 0]}>
        <mesh position={[0, 0, 0]} castShadow>
          <capsuleGeometry args={[0.52, 0.45, 12, 24]} />
          <meshStandardMaterial color={config.outfitColor} roughness={0.65} metalness={0.05} />
        </mesh>

        {/* Hoodie collar & drawstrings */}
        {config.outfitStyle === 'hoodie' && (
          <group position={[0, 0.34, 0.06]}>
            <mesh rotation={[Math.PI / 2.2, 0, 0]}>
              <torusGeometry args={[0.25, 0.07, 12, 24]} />
              <meshStandardMaterial color={config.outfitColor} roughness={0.75} />
            </mesh>
            <mesh position={[-0.1, -0.22, 0.43]}>
              <cylinderGeometry args={[0.015, 0.015, 0.26, 8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.5} />
            </mesh>
            <mesh position={[0.1, -0.22, 0.43]}>
              <cylinderGeometry args={[0.015, 0.015, 0.26, 8]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.5} />
            </mesh>
          </group>
        )}

        {/* Collar Shirt */}
        {config.outfitStyle === 'collar' && (
          <group position={[0, 0.36, 0.14]}>
            <mesh position={[-0.14, 0, 0.16]} rotation={[0.4, 0.3, -0.4]}>
              <boxGeometry args={[0.22, 0.12, 0.04]} />
              <meshStandardMaterial color="#ffffff" roughness={0.5} />
            </mesh>
            <mesh position={[0.14, 0, 0.16]} rotation={[0.4, -0.3, 0.4]}>
              <boxGeometry args={[0.22, 0.12, 0.04]} />
              <meshStandardMaterial color="#ffffff" roughness={0.5} />
            </mesh>
          </group>
        )}

        {/* Animated Waving Arm (visible in wave mode) */}
        {mode === 'wave' && (
          <group ref={armGroupRef} position={[0.58, 0.18, 0.18]}>
            <mesh position={[0.14, 0.24, 0]} rotation={[0, 0, -0.25]}>
              <capsuleGeometry args={[0.11, 0.36, 8, 16]} />
              <meshStandardMaterial color={config.outfitColor} roughness={0.65} />
            </mesh>
            {/* Hand */}
            <mesh position={[0.24, 0.54, 0.04]}>
              <sphereGeometry args={[0.13, 16, 16]} />
              <meshStandardMaterial color={config.skinColor} roughness={0.52} />
            </mesh>
          </group>
        )}
      </group>

      {/* Neck */}
      <mesh position={[0, -0.1, 0]}>
        <cylinderGeometry args={[0.17, 0.19, 0.34, 20]} />
        <meshStandardMaterial color={config.skinColor} roughness={0.55} />
      </mesh>

      {/* Head Group */}
      <group ref={headGroupRef} position={[0, 0.45, 0]}>
        {/* Main Head */}
        <mesh scale={headScale} castShadow>
          <sphereGeometry args={[0.56, 32, 32]} />
          <meshStandardMaterial color={config.skinColor} roughness={0.52} metalness={0.04} />
        </mesh>

        {/* Ears */}
        <mesh position={[-0.54 * headScale[0], -0.02, -0.02]}>
          <sphereGeometry args={[0.11, 16, 16]} />
          <meshStandardMaterial color={config.skinColor} roughness={0.55} />
        </mesh>
        <mesh position={[0.54 * headScale[0], -0.02, -0.02]}>
          <sphereGeometry args={[0.11, 16, 16]} />
          <meshStandardMaterial color={config.skinColor} roughness={0.55} />
        </mesh>

        {/* Nose */}
        <mesh position={[0, -0.03, 0.54 * headScale[2]]}>
          <sphereGeometry args={[0.065, 16, 16]} />
          <meshStandardMaterial color={config.skinColor} roughness={0.5} />
        </mesh>

        {/* Eyebrows */}
        <mesh position={[-0.2, eyebrowY, 0.49 * headScale[2]]} rotation={[0, 0, config.eyebrowStyle === 'arched' ? 0.16 : 0.05]}>
          <capsuleGeometry args={[eyebrowRadius, 0.12, 6, 12]} />
          <meshStandardMaterial color={config.hairColor} roughness={0.7} />
        </mesh>
        <mesh position={[0.2, eyebrowY, 0.49 * headScale[2]]} rotation={[0, 0, config.eyebrowStyle === 'arched' ? -0.16 : -0.05]}>
          <capsuleGeometry args={[eyebrowRadius, 0.12, 6, 12]} />
          <meshStandardMaterial color={config.hairColor} roughness={0.7} />
        </mesh>

        {/* Eyes */}
        <group ref={leftEyeRef} position={[-0.2, 0.09, 0.5 * headScale[2]]}>
          {config.eyeStyle === 'happy' ? (
            <mesh rotation={[0, 0, 0]}>
              <torusGeometry args={[0.07, 0.02, 8, 16, Math.PI]} />
              <meshStandardMaterial color="#1f1b24" roughness={0.4} />
            </mesh>
          ) : (
            <>
              <mesh scale={[1, config.eyeStyle === 'cool' ? 0.68 : 1, 0.6]}>
                <sphereGeometry args={[0.08, 16, 16]} />
                <meshStandardMaterial color="#ffffff" roughness={0.2} />
              </mesh>
              <mesh position={[0, 0, 0.045]}>
                <sphereGeometry args={[0.048, 16, 16]} />
                <meshStandardMaterial color={config.eyeColor} roughness={0.15} />
              </mesh>
              <mesh position={[0.018, 0.02, 0.08]}>
                <sphereGeometry args={[0.016, 10, 10]} />
                <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.4} />
              </mesh>
            </>
          )}
        </group>

        <group ref={rightEyeRef} position={[0.2, 0.09, 0.5 * headScale[2]]}>
          {config.eyeStyle === 'happy' || config.eyeStyle === 'wink' ? (
            <mesh rotation={[0, 0, 0]}>
              <torusGeometry args={[0.07, 0.02, 8, 16, Math.PI]} />
              <meshStandardMaterial color="#1f1b24" roughness={0.4} />
            </mesh>
          ) : (
            <>
              <mesh scale={[1, config.eyeStyle === 'cool' ? 0.68 : 1, 0.6]}>
                <sphereGeometry args={[0.08, 16, 16]} />
                <meshStandardMaterial color="#ffffff" roughness={0.2} />
              </mesh>
              <mesh position={[0, 0, 0.045]}>
                <sphereGeometry args={[0.048, 16, 16]} />
                <meshStandardMaterial color={config.eyeColor} roughness={0.15} />
              </mesh>
              <mesh position={[0.018, 0.02, 0.08]}>
                <sphereGeometry args={[0.016, 10, 10]} />
                <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.4} />
              </mesh>
            </>
          )}
        </group>

        {/* Mouth */}
        <group position={[0, -0.22, 0.5 * headScale[2]]}>
          {config.mouthStyle === 'neutral' ? (
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <capsuleGeometry args={[0.02, 0.14, 6, 12]} />
              <meshStandardMaterial color="#88392A" roughness={0.4} />
            </mesh>
          ) : config.mouthStyle === 'grin' ? (
            <mesh rotation={[Math.PI, 0, 0]}>
              <torusGeometry args={[0.11, 0.032, 10, 20, Math.PI]} />
              <meshStandardMaterial color="#ffffff" roughness={0.25} />
            </mesh>
          ) : (
            <mesh
              rotation={[Math.PI, 0, config.mouthStyle === 'smirk' ? 0.2 : 0]}
            >
              <torusGeometry args={[0.1, 0.022, 10, 20, Math.PI]} />
              <meshStandardMaterial color="#88392A" roughness={0.4} />
            </mesh>
          )}
        </group>

        {/* Facial Hair */}
        {config.facialHair === 'beard' && (
          <mesh position={[0, -0.24, 0.08]} scale={[0.98, 0.72, 0.98]}>
            <sphereGeometry args={[0.53, 24, 24, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.5]} />
            <meshStandardMaterial color={config.hairColor} roughness={0.85} />
          </mesh>
        )}
        {config.facialHair === 'goatee' && (
          <mesh position={[0, -0.34, 0.36]} scale={[0.7, 0.85, 0.65]}>
            <sphereGeometry args={[0.18, 16, 16]} />
            <meshStandardMaterial color={config.hairColor} roughness={0.85} />
          </mesh>
        )}
        {config.facialHair === 'stubble' && (
          <mesh position={[0, -0.22, 0.06]} scale={[0.99, 0.72, 0.99]}>
            <sphereGeometry args={[0.525, 24, 24, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.46]} />
            <meshStandardMaterial color={config.hairColor} roughness={0.9} transparent opacity={0.45} />
          </mesh>
        )}

        {/* Hair Styles */}
        {config.hairStyle !== 'bald' && (
          <group>
            {config.hairStyle === 'fade' && (
              <mesh position={[0, 0.16, -0.04]} scale={[1.02, 0.88, 1.02]}>
                <sphereGeometry args={[0.56, 28, 28, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
                <meshStandardMaterial color={config.hairColor} roughness={0.75} />
              </mesh>
            )}
            {config.hairStyle === 'wavy' && (
              <group>
                <mesh position={[0, 0.18, -0.04]} scale={[1.06, 0.92, 1.06]}>
                  <sphereGeometry args={[0.57, 28, 28, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
                  <meshStandardMaterial color={config.hairColor} roughness={0.72} />
                </mesh>
                <mesh position={[-0.22, 0.48, 0.25]}>
                  <sphereGeometry args={[0.18, 16, 16]} />
                  <meshStandardMaterial color={config.hairColor} roughness={0.72} />
                </mesh>
                <mesh position={[0.2, 0.5, 0.2]}>
                  <sphereGeometry args={[0.2, 16, 16]} />
                  <meshStandardMaterial color={config.hairColor} roughness={0.72} />
                </mesh>
              </group>
            )}
            {config.hairStyle === 'curly' && (
              <group>
                {[
                  [0, 0.58, 0, 0.26],
                  [-0.3, 0.5, 0.14, 0.22],
                  [0.3, 0.5, 0.14, 0.22],
                  [-0.46, 0.26, -0.05, 0.2],
                  [0.46, 0.26, -0.05, 0.2],
                  [0, 0.46, -0.34, 0.25],
                  [-0.26, 0.36, -0.34, 0.22],
                  [0.26, 0.36, -0.34, 0.22],
                ].map(([x, y, z, r], i) => (
                  <mesh key={i} position={[x, y, z]}>
                    <sphereGeometry args={[r, 16, 16]} />
                    <meshStandardMaterial color={config.hairColor} roughness={0.82} />
                  </mesh>
                ))}
              </group>
            )}
            {config.hairStyle === 'spiky' && (
              <group>
                <mesh position={[0, 0.16, -0.04]} scale={[1.02, 0.85, 1.02]}>
                  <sphereGeometry args={[0.56, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
                  <meshStandardMaterial color={config.hairColor} roughness={0.7} />
                </mesh>
                {[
                  [0, 0.72, 0.08, 0, 0, 0],
                  [-0.22, 0.65, 0.14, 0.1, 0, 0.35],
                  [0.22, 0.65, 0.14, 0.1, 0, -0.35],
                  [-0.12, 0.68, -0.15, -0.25, 0, 0.2],
                  [0.12, 0.68, -0.15, -0.25, 0, -0.2],
                ].map(([x, y, z, rx, ry, rz], i) => (
                  <mesh key={i} position={[x, y, z]} rotation={[rx, ry, rz]}>
                    <coneGeometry args={[0.14, 0.34, 12]} />
                    <meshStandardMaterial color={config.hairColor} roughness={0.7} />
                  </mesh>
                ))}
              </group>
            )}
            {(config.hairStyle === 'bob' || config.hairStyle === 'long') && (
              <group>
                <mesh position={[0, 0.16, -0.04]} scale={[1.06, 0.92, 1.06]}>
                  <sphereGeometry args={[0.57, 28, 28, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
                  <meshStandardMaterial color={config.hairColor} roughness={0.68} />
                </mesh>
                <mesh position={[0, config.hairStyle === 'long' ? -0.32 : -0.1, -0.22]}>
                  <cylinderGeometry
                    args={[0.56, config.hairStyle === 'long' ? 0.62 : 0.58, config.hairStyle === 'long' ? 0.98 : 0.56, 24, 1, false, Math.PI * 0.45, Math.PI * 1.1]}
                  />
                  <meshStandardMaterial color={config.hairColor} roughness={0.68} side={THREE.DoubleSide} />
                </mesh>
              </group>
            )}
          </group>
        )}

        {/* Glasses */}
        {config.glasses !== 'none' && (
          <group position={[0, 0.09, 0.54 * headScale[2]]}>
            {config.glasses === 'round' && (
              <>
                <mesh position={[-0.2, 0, 0]}>
                  <torusGeometry args={[0.13, 0.018, 10, 24]} />
                  <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.25} />
                </mesh>
                <mesh position={[0.2, 0, 0]}>
                  <torusGeometry args={[0.13, 0.018, 10, 24]} />
                  <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.25} />
                </mesh>
                <mesh position={[0, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[0.014, 0.014, 0.14, 8]} />
                  <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.25} />
                </mesh>
              </>
            )}
            {(config.glasses === 'square' || config.glasses === 'shades') && (
              <>
                <mesh position={[-0.2, 0, 0]}>
                  <boxGeometry args={[0.26, 0.18, 0.03]} />
                  <meshStandardMaterial
                    color="#0f172a"
                    metalness={0.4}
                    roughness={0.15}
                    transparent={config.glasses === 'square'}
                    opacity={config.glasses === 'square' ? 0.25 : 0.92}
                  />
                </mesh>
                <mesh position={[0.2, 0, 0]}>
                  <boxGeometry args={[0.26, 0.18, 0.03]} />
                  <meshStandardMaterial
                    color="#0f172a"
                    metalness={0.4}
                    roughness={0.15}
                    transparent={config.glasses === 'square'}
                    opacity={config.glasses === 'square' ? 0.25 : 0.92}
                  />
                </mesh>
                <mesh position={[0, 0.02, 0]}>
                  <boxGeometry args={[0.14, 0.03, 0.03]} />
                  <meshStandardMaterial color="#0f172a" metalness={0.5} roughness={0.2} />
                </mesh>
              </>
            )}
          </group>
        )}

        {/* Accessories */}
        {config.accessory === 'headphones' && (
          <group>
            <mesh position={[0, 0.06, 0]} rotation={[0, 0, 0]}>
              <torusGeometry args={[0.59, 0.045, 12, 32, Math.PI]} />
              <meshStandardMaterial color="#1e293b" metalness={0.4} roughness={0.35} />
            </mesh>
            <mesh position={[-0.59, -0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.14, 0.14, 0.1, 20]} />
              <meshStandardMaterial color="#6C47FF" metalness={0.3} roughness={0.35} />
            </mesh>
            <mesh position={[0.59, -0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.14, 0.14, 0.1, 20]} />
              <meshStandardMaterial color="#6C47FF" metalness={0.3} roughness={0.35} />
            </mesh>
          </group>
        )}

        {config.accessory === 'cap' && (
          <group position={[0, 0.22, 0]}>
            <mesh scale={[1.05, 0.85, 1.05]}>
              <sphereGeometry args={[0.57, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.48]} />
              <meshStandardMaterial color="#6C47FF" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.03, 0.48]} rotation={[0.15, 0, 0]} scale={[1.1, 0.15, 0.9]}>
              <cylinderGeometry args={[0.42, 0.46, 0.14, 24, 1, false, -Math.PI * 0.5, Math.PI]} />
              <meshStandardMaterial color="#4C1D95" roughness={0.6} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
};

export const Avatar3DCanvas: React.FC<Avatar3DCanvasProps> = ({
  config: partialConfig,
  mode = 'interactive',
  className = '',
  onCanvasReady,
}) => {
  const config: AvatarConfig = { ...DEFAULT_AVATAR_CONFIG, ...(partialConfig || {}) };
  const bg = AVATAR_BG_OPTIONS.find((b) => b.id === config.bgId) || AVATAR_BG_OPTIONS[0];

  const fallbackEl = (
    <div
      className={`w-full h-full flex flex-col items-center justify-center text-white ${className}`}
      style={{ background: `linear-gradient(135deg, ${bg.c1}, ${bg.c2})` }}
    >
      <span className="nova-wave-hand text-3xl">👋</span>
      <span className="text-xs font-bold mt-1">Hi!</span>
    </div>
  );

  return (
    <div
      className={`relative w-full h-full overflow-hidden ${className}`}
      style={{ background: `linear-gradient(135deg, ${bg.c1}, ${bg.c2})` }}
    >
      <WebGLErrorBoundary fallback={fallbackEl}>
        <Canvas
          camera={{ position: [0, 0.2, 2.55], fov: 36 }}
          gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }}
          onCreated={({ gl }) => {
            if (onCanvasReady) onCanvasReady(gl.domElement);
          }}
        >
          <ambientLight intensity={0.85} />
          <directionalLight position={[3, 4, 4]} intensity={1.35} color="#fff7ed" />
          <directionalLight position={[-3, 2, -2]} intensity={0.75} color="#c4b5fd" />
          <pointLight position={[0, -2, 2]} intensity={0.4} color="#a78bfa" />

          <CharacterBust config={config} mode={mode} />

          {mode === 'interactive' && (
            <OrbitControls
              enableZoom={false}
              enablePan={false}
              minPolarAngle={Math.PI / 2.4}
              maxPolarAngle={Math.PI / 1.85}
              minAzimuthAngle={-Math.PI / 2.2}
              maxAzimuthAngle={Math.PI / 2.2}
            />
          )}
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
};
