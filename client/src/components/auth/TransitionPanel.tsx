import React, { useId } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { AUTH_TRANSITION_CONFIG } from './authTransitionConfig';

export interface TransitionPanelProps {
  progress: MotionValue<number>;
  isTransitioning: boolean;
  isCompactViewport?: boolean;
  mode: 'signin' | 'register';
  travelPx: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wraps the auth visual section with an interruptible, GPU-only (transform + SVG clipPath)
 * morphing S-curve boundary during `signin` <-> `register` transitions.
 * At rest (`isTransitioning === false`), renders zero clip-path, transform, or will-change overrides.
 */
export function TransitionPanel({
  progress,
  isTransitioning,
  isCompactViewport = false,
  mode,
  travelPx,
  className = '',
  children,
}: TransitionPanelProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `auth-panel-clip-${uid}`;
  const gradId = `auth-edge-grad-${uid}`;

  // Screen position: leftCol + p * travelPx === rightCol - (1 - p) * travelPx
  const x = useTransform(progress, (p) => (mode === 'register' ? -(1 - p) * travelPx : p * travelPx));

  // Morphing S-curve boundary in objectBoundingBox [0..1, 0..1]
  // Bulge peaks mid-way (p ~ 0.5) and relaxes smoothly to a straight edge at p = 0 and p = 1.
  const clipPathD = useTransform(progress, (p) => {
    const bulge = Math.pow(
      Math.sin(Math.PI * Math.max(0, Math.min(1, p))),
      AUTH_TRANSITION_CONFIG.curveBulgeExponent
    );
    const b1 = (0.18 * bulge).toFixed(4);
    const b2 = (0.04 * bulge).toFixed(4);
    const b3 = (0.12 * bulge).toFixed(4);
    const leftTop = (0.04 * bulge).toFixed(4);
    const leftC1 = (0.14 * bulge).toFixed(4);
    const leftC2 = (0.01 * bulge).toFixed(4);
    const rightTop = (1 - 0.04 * bulge).toFixed(4);
    const rightC1 = (1 - 0.18 * bulge).toFixed(4);
    const rightC2 = (1 - 0.02 * bulge).toFixed(4);
    const rightBot = (1 - 0.10 * bulge).toFixed(4);

    if (mode === 'register') {
      // Moving left -> right: inner left edge bulges into an S-curve
      return `M ${leftTop} 0 L 1 0 L 1 1 L ${b3} 1 C ${leftC2} 0.68, ${leftC1} 0.32, ${leftTop} 0 Z`;
    }
    // Moving right -> left: inner right edge bulges into an S-curve
    return `M 0 0 L ${rightTop} 0 C ${rightC1} 0.32, ${rightC2} 0.68, ${rightBot} 1 L 0 1 L 0 0 C ${b2} 0.68, ${b1} 0.32, 0 0 Z`;
  });

  // Edge highlight stroke in normalized 0..100 viewBox coordinates
  const edgeStrokeD = useTransform(progress, (p) => {
    const bulge = Math.pow(
      Math.sin(Math.PI * Math.max(0, Math.min(1, p))),
      AUTH_TRANSITION_CONFIG.curveBulgeExponent
    );
    if (mode === 'register') {
      const top = (4 * bulge).toFixed(2);
      const c1 = (14 * bulge).toFixed(2);
      const c2 = (1 * bulge).toFixed(2);
      const bot = (12 * bulge).toFixed(2);
      return `M ${top} 0 C ${c1} 32, ${c2} 68, ${bot} 100`;
    }
    const top = (100 - 4 * bulge).toFixed(2);
    const c1 = (100 - 18 * bulge).toFixed(2);
    const c2 = (100 - 2 * bulge).toFixed(2);
    const bot = (100 - 10 * bulge).toFixed(2);
    return `M ${top} 0 C ${c1} 32, ${c2} 68, ${bot} 100`;
  });

  const edgeOpacity = useTransform(progress, (p) => {
    const s = Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
    return Number((s * AUTH_TRANSITION_CONFIG.edgeHighlightMaxOpacity).toFixed(3));
  });

  const showDesktopCurve = isTransitioning && !isCompactViewport;
  const compactOpacity = useTransform(progress, (p) => {
    const dist = Math.abs(p - (mode === 'register' ? 1 : 0));
    return Number(Math.max(0.25, 1 - dist * 0.75).toFixed(3));
  });

  return (
    <>
      {showDesktopCurve && (
        <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
          <defs>
            <clipPath id={clipId} clipPathUnits="objectBoundingBox">
              <motion.path d={clipPathD} />
            </clipPath>
          </defs>
        </svg>
      )}

      <motion.div
        data-testid="auth-visual-section"
        style={
          showDesktopCurve
            ? {
                x,
                clipPath: `url(#${clipId})`,
                willChange: 'transform, clip-path',
              }
            : isTransitioning && isCompactViewport
              ? {
                  opacity: compactOpacity,
                  willChange: 'opacity',
                }
              : undefined
        }
        className={`relative ${className}`}
      >
        {children}

        {showDesktopCurve && (
          <motion.svg
            data-testid="auth-curved-edge"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            style={{ opacity: edgeOpacity }}
            className="pointer-events-none absolute inset-0 w-full h-full z-20 overflow-visible"
          >
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--accent-from)" stopOpacity="0.2" />
                <stop offset="50%" stopColor="var(--accent-via)" stopOpacity="0.9" />
                <stop offset="100%" stopColor="var(--accent-to)" stopOpacity="0.2" />
              </linearGradient>
            </defs>
            <motion.path
              d={edgeStrokeD}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth={AUTH_TRANSITION_CONFIG.edgeHighlightStrokeWidth}
              vectorEffect="non-scaling-stroke"
            />
          </motion.svg>
        )}
      </motion.div>
    </>
  );
}
