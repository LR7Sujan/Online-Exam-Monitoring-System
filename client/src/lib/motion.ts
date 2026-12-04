import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useLocation } from 'react-router-dom';

export const MOTION_DURATIONS = {
  fast: 0.14,
  normal: 0.22,
  slow: 0.36,
  hero: 0.48,
} as const;

export const MOTION_EASINGS = {
  aurora: [0.22, 1, 0.36, 1] as const,
  standard: [0.2, 0, 0, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
};

export const MOTION_SPRINGS = {
  snappy: { type: 'spring' as const, stiffness: 420, damping: 32 },
  sidebar: { type: 'spring' as const, stiffness: 350, damping: 30 },
  gentle: { type: 'spring' as const, stiffness: 260, damping: 26 },
};

export const clipRevealVariants = {
  hidden: { clipPath: 'inset(0 0 8% 0 round 12px)', opacity: 0.01 },
  visible: {
    clipPath: 'inset(0 0 0% 0 round 0px)',
    opacity: 1,
    transition: { duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.aurora },
  },
};

export const blurToFocusVariants = {
  hidden: { opacity: 0.01, filter: 'blur(6px)', y: 8 },
  visible: {
    opacity: 1,
    filter: 'blur(0px)',
    y: 0,
    transition: { duration: MOTION_DURATIONS.hero, ease: MOTION_EASINGS.aurora },
  },
};

export const staggerListVariants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.045, delayChildren: 0.02 },
  },
};

export const staggerItemVariants = {
  hidden: { opacity: 0.01, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.normal, ease: MOTION_EASINGS.aurora },
  },
};

export const modalVariants = {
  hidden: { opacity: 0.01, scale: 0.97, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: MOTION_SPRINGS.snappy,
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: 4,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.exit },
  },
};

export const drawerVariants = {
  hidden: { x: '100%' },
  visible: { x: 0, transition: MOTION_SPRINGS.sidebar },
  exit: { x: '100%', transition: { duration: MOTION_DURATIONS.normal, ease: MOTION_EASINGS.exit } },
};

export const REDUCE_EFFECTS_KEY = 'proctoriq-reduce-effects';
const REDUCE_EFFECTS_EVENT = 'proctoriq-reduce-effects-change';

export function getReduceEffects(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(REDUCE_EFFECTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setReduceEffects(next: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(REDUCE_EFFECTS_KEY, String(next));
    document.documentElement.dataset.reduceEffects = next ? 'true' : 'false';
    window.dispatchEvent(new CustomEvent(REDUCE_EFFECTS_EVENT, { detail: next }));
  } catch {
    // ignore storage errors
  }
}

export function useReduceEffects(): [boolean, (next: boolean) => void] {
  const [reduced, setReduced] = useState<boolean>(getReduceEffects);

  useEffect(() => {
    const sync = () => setReduced(getReduceEffects());
    window.addEventListener('storage', sync);
    window.addEventListener(REDUCE_EFFECTS_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(REDUCE_EFFECTS_EVENT, sync);
    };
  }, []);

  return [reduced, setReduceEffects];
}

export function isFocusQuietRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/student/session') ||
    pathname === '/proctor' ||
    pathname.startsWith('/recordings/')
  );
}

export function useMotionAllowed(): boolean {
  const osReduced = useReducedMotion();
  const [reduceEffects] = useReduceEffects();
  const { pathname } = useLocation();
  if (osReduced || reduceEffects || isFocusQuietRoute(pathname)) {
    return false;
  }
  return true;
}
