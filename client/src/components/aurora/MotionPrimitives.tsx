import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  blurToFocusVariants,
  isFocusQuietRoute,
  useMotionAllowed,
  useReduceEffects,
} from '../../lib/motion';

export function AuroraMotionGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [reduceEffects] = useReduceEffects();
  const isTest = import.meta.env.MODE === 'test';
  const quiet = isFocusQuietRoute(pathname);

  return (
    <MotionConfig reducedMotion={isTest || reduceEffects || quiet ? 'always' : 'user'}>
      {children}
    </MotionConfig>
  );
}

export function HeroFocusEntrance({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const allowed = useMotionAllowed();
  if (!allowed) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={blurToFocusVariants}
      initial="hidden"
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MagneticButton({
  children,
  className = '',
  onClick,
  type = 'button',
  disabled = false,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
}) {
  const allowed = useMotionAllowed();
  const ref = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const isFinePointer =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: fine)').matches;

  const enableMagnetic = allowed && isFinePointer && !disabled;

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      animate={enableMagnetic ? { x: offset.x, y: offset.y } : { x: 0, y: 0 }}
      transition={{ duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.aurora }}
      onPointerMove={(e) => {
        if (!enableMagnetic || !ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
        const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 6;
        setOffset({ x: dx, y: dy });
      }}
      onPointerLeave={() => setOffset({ x: 0, y: 0 })}
      className={className}
    >
      {children}
    </motion.button>
  );
}

export function CountUpNumber({
  value,
  suffix = '',
  className = '',
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const allowed = useMotionAllowed();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (!allowed) {
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const duration = 420;
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, allowed]);

  return (
    <span className={className}>
      {display}
      {suffix}
    </span>
  );
}

const SEAL_PARTICLES = [
  { x: -24, y: -18, delay: 0 },
  { x: 26, y: -16, delay: 0.04 },
  { x: -28, y: 8, delay: 0.08 },
  { x: 28, y: 10, delay: 0.12 },
  { x: -12, y: -26, delay: 0.05 },
  { x: 14, y: 24, delay: 0.09 },
];

export function ParticleSeal({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const allowed = useMotionAllowed();

  return (
    <div className="relative inline-flex items-center justify-center">
      {allowed && active && (
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          {SEAL_PARTICLES.map((p, i) => (
            <motion.span
              key={i}
              initial={{ opacity: 0.85, x: 0, y: 0, scale: 1 }}
              animate={{ opacity: 0, x: p.x, y: p.y, scale: 0.2 }}
              transition={{ duration: 0.9, delay: p.delay, ease: 'easeOut' }}
              className="absolute left-1/2 top-1/2 w-1.5 h-1.5 rounded-full bg-emerald-400"
            />
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
