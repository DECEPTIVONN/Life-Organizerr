import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Cloud, CheckCircle2, AlertCircle } from 'lucide-react';
import defaultLoadingHorizontal from '../assets/images/1271888.jpg';
import defaultLoadingVertical from '../assets/images/classical_light_engraving_1784335041654.jpg';

interface AppLoadingScreenProps {
  userName?: string;
  userPhoto?: string;
  loadingScreenVerticalImage?: string;
  loadingScreenHorizontalImage?: string;
  syncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  isUnlockFlow?: boolean;
  ready?: boolean;
  onComplete: () => void;
  minDurationMs?: number;
}

function isNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as any).Capacitor;
    return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  } catch {
    return false;
  }
}

export default function AppLoadingScreen({
  loadingScreenVerticalImage,
  loadingScreenHorizontalImage,
  syncStatus = 'synced',
  isUnlockFlow = false,
  ready = true,
  onComplete,
  minDurationMs = 1400,
}: AppLoadingScreenProps) {
  const [progress, setProgress] = useState(0);
  const [bgLoaded, setBgLoaded] = useState(false);
  const [bgSettled, setBgSettled] = useState(false);
  const [progressDone, setProgressDone] = useState(false);
  const [isNative] = useState<boolean>(() => isNativeRuntime());
  const [isPortrait, setIsPortrait] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth;
  });

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const completedRef = useRef(false);

  // Track orientation changes in real time
  useEffect(() => {
    const checkOrientation = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };

    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
    };
  }, []);

  // Smooth eased progress driven by requestAnimationFrame (native uses the same
  // GPU-friendly pipeline, without timers re-rendering at fixed 50 ms steps).
  useEffect(() => {
    const duration = Math.max(350, minDurationMs);
    const start = performance.now();
    let raf = 0;
    let lastPct = -1;

    const tick = (now: number) => {
      const linear = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - linear, 3);
      const pct = Math.round(eased * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        setProgress(pct);
      }
      if (linear >= 1) {
        setProgressDone(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [minDurationMs]);

  // Determine active background image based on format/orientation
  const activeBgImage = isPortrait
    ? (loadingScreenVerticalImage || loadingScreenHorizontalImage || defaultLoadingVertical)
    : (loadingScreenHorizontalImage || loadingScreenVerticalImage || defaultLoadingHorizontal);

  // Wait for the splash image to load (or fail) before leaving the screen.
  useEffect(() => {
    setBgLoaded(false);
    setBgSettled(false);
    if (!activeBgImage) {
      setBgSettled(true);
      return;
    }
    let cancelled = false;
    const img = new Image();
    const finish = () => {
      if (cancelled) return;
      setBgSettled(true);
    };
    img.onload = finish;
    img.onerror = finish;
    img.src = activeBgImage;
    const timeout = window.setTimeout(finish, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      img.onload = null;
      img.onerror = null;
    };
  }, [activeBgImage]);

  // Only finish after progress, app readiness and the background image settle.
  useEffect(() => {
    if (!progressDone || !ready || !bgSettled || completedRef.current) return;
    const timeout = window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    }, 80);
    return () => window.clearTimeout(timeout);
  }, [progressDone, ready, bgSettled]);

  const exitAnimation = isNative
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.99, filter: 'blur(6px)' };

  const isFullyReady = progressDone && ready && bgSettled;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={exitAnimation}
      transition={{ duration: isNative ? 0.18 : 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[10000] flex flex-col justify-end select-none overflow-hidden bg-[#040405] text-zinc-300 font-sans"
      style={{ willChange: 'opacity' }}
    >
      {/* Fullscreen Background Image (decoded first, then fades in smoothly) */}
      {activeBgImage ? (
        <img
          key={activeBgImage}
          src={activeBgImage}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={() => setBgLoaded(true)}
          onError={() => setBgLoaded(true)}
          className="absolute inset-0 w-full h-full object-cover"
          style={{
            opacity: bgLoaded ? 1 : 0,
            transition: isNative ? 'opacity 220ms ease-out' : 'opacity 480ms ease-out',
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-zinc-950 via-[#0c0c0e] to-black" />
      )}

      {/* Subtle bottom gradient to ensure 100% legibility for the sync bar */}
      <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none" />

      {/* Bottom Synchronization Bar (Edge-to-edge horizontally on desktop) */}
      <div className="relative z-10 w-full mx-auto pb-6 sm:pb-8 md:pb-6 space-y-2.5">
        {/* Status Line */}
        <div className="w-full flex items-center justify-between text-[11px] md:text-xs font-mono tracking-tight text-zinc-300 px-4 sm:px-6 md:px-8 lg:px-10 drop-shadow-md">
          <span className="flex items-center gap-2">
            {isFullyReady ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span className="text-zinc-200 font-semibold">Sincronizado</span>
              </>
            ) : !ready ? (
              <>
                <Cloud className="w-4 h-4 animate-pulse" style={{ color: 'var(--color-orange-400, #fb923c)' }} />
                <span className="text-zinc-200">Carregando recursos...</span>
              </>
            ) : syncStatus === 'error' ? (
              <>
                <AlertCircle className="w-4 h-4 text-amber-400" />
                <span className="text-zinc-200">Sincronizando offline...</span>
              </>
            ) : (
              <>
                <Cloud className="w-4 h-4 animate-pulse" style={{ color: 'var(--color-orange-400, #fb923c)' }} />
                <span className="text-zinc-200">
                  {isUnlockFlow ? 'Validando e sincronizando dados...' : 'Sincronizando dados...'}
                </span>
              </>
            )}
          </span>

          <span
            className={`font-bold font-mono bg-black/60 px-2.5 py-1 rounded-md border border-white/10 shadow-sm ${isNative ? '' : 'backdrop-blur-sm'}`}
            style={{ color: 'var(--color-orange-400, #fb923c)' }}
          >
            {progress}%
          </span>
        </div>

        {/* Progress Track (Ponta a ponta horizontal completa no Desktop) */}
        <div className="h-1.5 md:h-2 w-full bg-black/80 overflow-hidden border-y border-white/10 shadow-lg shadow-black/60 px-0">
          <div
            className="h-full relative will-change-transform"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})`,
              transformOrigin: 'left center',
              background: 'linear-gradient(90deg, var(--color-orange-600, #ea580c) 0%, var(--color-orange-400, #fb923c) 50%, var(--color-orange-500, #f97316) 100%)',
              boxShadow: isNative ? undefined : '0 0 16px var(--accent-glow, rgba(249, 115, 22, 0.6))',
            }}
          >
            {/* Shimmer light effect (disabled on the APK to keep the animation smooth) */}
            {!isNative && (
              <div className="absolute inset-0 bg-white/25 animate-pulse" />
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
