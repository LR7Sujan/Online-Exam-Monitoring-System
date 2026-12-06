import { useEffect, useId, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useTheme } from '../../context/ThemeContext';

export type AuthVisualIntensity = 'full' | 'compact' | 'minimal';
export type AuthVisualEmphasis = 'default' | 'success' | 'lock';

export interface AuthVisualProps {
  theme?: 'light' | 'dark';
  intensity?: AuthVisualIntensity;
  emphasis?: AuthVisualEmphasis;
  animated?: boolean;
  className?: string;
}

export function AuthVisual({
  theme,
  intensity = 'full',
  emphasis = 'default',
  animated = false,
  className = '',
}: AuthVisualProps) {
  const { resolvedTheme } = useTheme();
  const reducedMotion = useReducedMotion();
  const activeTheme = theme ?? resolvedTheme;
  const isDark = activeTheme === 'dark';
  const uid = useId().replace(/:/g, '');
  const [tabHidden, setTabHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const canAnimate = animated && !reducedMotion;
  const canParallax =
    canAnimate &&
    !tabHidden &&
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: fine)').matches;

  const showRings = intensity !== 'minimal';
  const showNetwork = intensity === 'full';
  const showSidePanels = intensity === 'full';
  const showCompactBadge = intensity !== 'minimal';
  const showAcademicCues = intensity === 'full';

  // Coordinated Midnight Aurora (dark) & Crystal Aurora (light) palettes
  const p = isDark
    ? {
        shieldOuterStart: '#CBD5E1',
        shieldOuterMid: '#334155',
        shieldOuterEnd: '#0F172A',
        shieldInnerStart: '#2563EB',
        shieldInnerEnd: '#4F46E5',
        shieldStroke: '#94A3B8',
        shieldHighlight: '#38BDF8',
        ringStroke: '#06B6D4',
        ringOpacity: 0.28,
        netStroke: 'var(--accent)',
        netOpacity: 0.35,
        laptopBodyStart: '#1E293B',
        laptopBodyEnd: '#0B1220',
        laptopBase: '#334155',
        screenBg: '#09101D',
        screenBorder: '#1E293B',
        glassFill: '#0F172A',
        glassFillOpacity: 0.86,
        glassStroke: '#334155',
        textPrimary: '#F8FAFC',
        textMuted: '#94A3B8',
        barTrack: '#1E293B',
        barFill: '#38BDF8',
        accent: 'var(--accent)',
        safe: '#10B981',
        shadowColor: '#020617',
      }
    : {
        shieldOuterStart: '#FFFFFF',
        shieldOuterMid: '#E2E8F0',
        shieldOuterEnd: '#CBD5E1',
        shieldInnerStart: '#4F46E5',
        shieldInnerEnd: '#2563EB',
        shieldStroke: '#94A3B8',
        shieldHighlight: '#818CF8',
        ringStroke: '#4F46E5',
        ringOpacity: 0.32,
        netStroke: 'var(--accent)',
        netOpacity: 0.30,
        laptopBodyStart: '#F8FAFC',
        laptopBodyEnd: '#E2E8F0',
        laptopBase: '#CBD5E1',
        screenBg: '#FFFFFF',
        screenBorder: '#CBD5E1',
        glassFill: '#FFFFFF',
        glassFillOpacity: 0.94,
        glassStroke: '#BFDBFE',
        textPrimary: '#0F172A',
        textMuted: '#64748B',
        barTrack: '#E2E8F0',
        barFill: '#4F46E5',
        accent: '#2563EB',
        safe: '#059669',
        shadowColor: '#64748B',
      };

  const viewBox = intensity === 'minimal' ? '140 20 360 320' : '0 0 640 440';
  const width = intensity === 'minimal' ? 320 : 640;
  const height = intensity === 'minimal' ? 280 : 440;

  return (
    <div
      className={`relative w-full max-w-full transition-transform duration-300 ease-out ${
        canAnimate ? 'av-animated' : ''
      } ${tabHidden ? 'av-paused' : ''} ${className}`}
      style={
        canParallax
          ? { transform: `translate3d(${parallax.x}px, ${parallax.y}px, 0)` }
          : undefined
      }
      onPointerMove={(e) => {
        if (!canParallax) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 8;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 6;
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          setParallax({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
        });
      }}
      onPointerLeave={() => {
        if (canParallax) setParallax({ x: 0, y: 0 });
      }}
    >
      {!isDark && intensity !== 'minimal' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-4 rounded-full blur-2xl"
          style={{
            background:
              'radial-gradient(circle, var(--auth-aurora-sky) 0%, var(--auth-aurora-periwinkle) 45%, transparent 75%)',
          }}
        />
      )}
      <svg
        viewBox={viewBox}
        width={width}
        height={height}
        fill="none"
        role="img"
        aria-label="ProctorIQ secure online examination and proctoring workspace illustration"
        data-theme-mode={activeTheme}
        data-intensity={intensity}
        data-animated={canAnimate ? 'true' : 'false'}
        className="w-full h-auto max-w-full select-none"
      >
      <defs>
        <linearGradient id={`${uid}-shield-outer`} x1="230" y1="30" x2="410" y2="270" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.shieldOuterStart} />
          <stop offset="52%" stopColor={p.shieldOuterMid} />
          <stop offset="100%" stopColor={p.shieldOuterEnd} />
        </linearGradient>

        <linearGradient id={`${uid}-shield-inner`} x1="265" y1="64" x2="375" y2="230" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.shieldHighlight} stopOpacity="0.92" />
          <stop offset="45%" stopColor={p.shieldInnerStart} />
          <stop offset="100%" stopColor={p.shieldInnerEnd} />
        </linearGradient>

        <linearGradient id={`${uid}-shield-sheen`} x1="250" y1="45" x2="360" y2="175" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={isDark ? 0.28 : 0.65} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-laptop-lid`} x1="170" y1="160" x2="470" y2="370" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.laptopBodyStart} />
          <stop offset="100%" stopColor={p.laptopBodyEnd} />
        </linearGradient>

        <radialGradient id={`${uid}-studio-glow`} cx="50%" cy="42%" r="48%">
          <stop offset="0%" stopColor={p.shieldHighlight} stopOpacity={isDark ? 0.24 : 0.16} />
          <stop offset="65%" stopColor={p.accent} stopOpacity={isDark ? 0.08 : 0.05} />
          <stop offset="100%" stopColor={p.accent} stopOpacity="0" />
        </radialGradient>

        <filter id={`${uid}-soft-shadow`} x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor={p.shadowColor} floodOpacity={isDark ? 0.55 : 0.28} />
        </filter>
        <clipPath id={`${uid}-shield-clip`}>
          <path d="M320 62 C348 71 372 80 382 88 C382 140 364 188 320 224 C276 188 258 140 258 88 C268 80 292 71 320 62 Z" />
        </clipPath>
      </defs>

      {/* Studio Backdrop Glow */}
      <ellipse cx="320" cy="200" rx="230" ry="165" fill={`url(#${uid}-studio-glow)`} />

      {/* Layer 1: Orbital Rings */}
      {showRings && (
        <g id="av-rings">
          <circle
            cx="320"
            cy="155"
            r="142"
            stroke={p.ringStroke}
            strokeOpacity={p.ringOpacity}
            strokeWidth="1.25"
            strokeDasharray="6 7"
          />
          <ellipse
            cx="320"
            cy="158"
            rx="196"
            ry="82"
            transform="rotate(-10 320 158)"
            stroke={p.netStroke}
            strokeOpacity={p.ringOpacity * 0.85}
            strokeWidth="1"
          />
        </g>
      )}

      {/* Layer 2: Connecting Network Lines */}
      {showNetwork && (
        <g id="av-network" stroke={p.netStroke} strokeOpacity={p.netOpacity} strokeWidth="1.25" strokeLinecap="round">
          <path d="M168 124 L235 124 L262 142" strokeDasharray="4 4" />
          <path d="M472 114 L402 114 L378 134" strokeDasharray="4 4" />
          <path d="M482 288 L434 288 L410 268" strokeDasharray="4 4" />
          <circle cx="168" cy="124" r="3" fill={p.shieldHighlight} fillOpacity="0.8" stroke="none" />
          <circle cx="472" cy="114" r="3" fill={p.safe} fillOpacity="0.8" stroke="none" />
          <circle cx="482" cy="288" r="3" fill={p.accent} fillOpacity="0.8" stroke="none" />
        </g>
      )}

      {/* Layer 3: Centered Hero ProctorIQ Security Shield */}
      <g id="av-shield" filter={`url(#${uid}-soft-shadow)`}>
        <path
          d="M320 42 C356 54 388 66 402 76 C402 144 380 206 320 250 C260 206 238 144 238 76 C252 66 284 54 320 42 Z"
          fill={`url(#${uid}-shield-outer)`}
          stroke={p.shieldStroke}
          strokeOpacity={isDark ? 0.55 : 0.7}
          strokeWidth="1.5"
        />
        <path
          d="M320 62 C348 71 372 80 382 88 C382 140 364 188 320 224 C276 188 258 140 258 88 C268 80 292 71 320 62 Z"
          fill={`url(#${uid}-shield-inner)`}
        />
        {/* Subtle Glass Reflection Sheen */}
        <path
          d="M320 62 C348 71 372 80 382 88 C382 110 377 132 368 152 C332 126 294 114 259 112 C258 103 258 95 258 88 C268 80 292 71 320 62 Z"
          fill={`url(#${uid}-shield-sheen)`}
        />
        {/* Metallic Reflection Sweep */}
        <g clipPath={`url(#${uid}-shield-clip)`}>
          <rect
            id="av-shield-sweep"
            x="275"
            y="54"
            width="28"
            height="185"
            transform="rotate(20 320 140)"
            fill="#FFFFFF"
            fillOpacity={isDark ? 0.16 : 0.35}
          />
        </g>
        {/* Crisp Emblem Inside Shield (Checkmark or Lock for Access Denied) */}
        {emphasis === 'lock' ? (
          <g stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M308 134 V124 C308 117 332 117 332 124 V134" fill="none" />
            <rect x="302" y="134" width="36" height="26" rx="6" fill="#FFFFFF" fillOpacity="0.18" />
            <circle cx="320" cy="147" r="2.5" fill="#FFFFFF" stroke="none" />
          </g>
        ) : (
          <path
            d="M300 138 L314 152 L342 122"
            stroke="#FFFFFF"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>

      {/* Layer 4: Modern Laptop with Simplified Generic Exam UI */}
      {intensity !== 'minimal' && (
        <g id="av-laptop" filter={`url(#${uid}-soft-shadow)`}>
          {/* Lid / Frame */}
          <rect
            x="176"
            y="174"
            width="288"
            height="182"
            rx="14"
            fill={`url(#${uid}-laptop-lid)`}
            stroke={p.screenBorder}
            strokeWidth="1.5"
          />
          {/* Screen */}
          <rect
            x="188"
            y="190"
            width="264"
            height="152"
            rx="8"
            fill={p.screenBg}
            stroke={p.screenBorder}
            strokeWidth="1"
          />
          {/* Base Deck */}
          <path
            d="M148 358 H492 L508 372 C510 375 508 378 502 378 H138 C132 378 130 375 132 372 L148 358 Z"
            fill={p.laptopBase}
          />
          <rect x="292" y="362" width="56" height="4" rx="2" fill={p.textMuted} fillOpacity="0.45" />

          {/* Simplified Generic Exam Header */}
          <text
            x="204"
            y="212"
            fill={p.textPrimary}
            fontSize="10.5"
            fontWeight="600"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            Question 4 of 20
          </text>
          {/* Timer Pill */}
          <rect x="394" y="200" width="44" height="16" rx="8" fill={p.barTrack} />
          <text
            x="416"
            y="211"
            textAnchor="middle"
            fill={p.textMuted}
            fontSize="8.5"
            fontFamily="ui-monospace, monospace"
          >
            18:40
          </text>

          {/* Progress Bar */}
          <rect x="204" y="222" width="234" height="5" rx="2.5" fill={p.barTrack} />
          <rect x="204" y="222" width="94" height="5" rx="2.5" fill={p.barFill} />

          {/* Generic Question Placeholder Lines */}
          <rect x="204" y="238" width="206" height="7" rx="3.5" fill={p.textPrimary} fillOpacity="0.22" />
          <rect x="204" y="250" width="142" height="7" rx="3.5" fill={p.textMuted} fillOpacity="0.2" />

          {/* Three Generic Answer Options */}
          <rect x="204" y="268" width="234" height="19" rx="5" fill={p.barTrack} fillOpacity="0.6" />
          <circle cx="216" cy="277.5" r="4" stroke={p.textMuted} strokeWidth="1.2" />
          <rect x="228" y="274.5" width="96" height="6" rx="3" fill={p.textMuted} fillOpacity="0.35" />

          <rect
            x="204"
            y="292"
            width="234"
            height="19"
            rx="5"
            fill={p.accent}
            fillOpacity={isDark ? 0.22 : 0.12}
            stroke={p.accent}
            strokeOpacity="0.6"
            strokeWidth="1"
          />
          <circle cx="216" cy="301.5" r="4" fill={p.accent} />
          <rect x="228" y="298.5" width="118" height="6" rx="3" fill={p.textPrimary} fillOpacity="0.48" />

          <rect x="204" y="316" width="234" height="19" rx="5" fill={p.barTrack} fillOpacity="0.6" />
          <circle cx="216" cy="325.5" r="4" stroke={p.textMuted} strokeWidth="1.2" />
          <rect x="228" y="322.5" width="84" height="6" rx="3" fill={p.textMuted} fillOpacity="0.35" />
        </g>
      )}

      {/* Layer 5: Subtle Webcam Verification Indicator */}
      {showCompactBadge && (
        <g id="av-webcam-cue">
          {/* Tiny camera dot on laptop top bezel */}
          <circle cx="320" cy="182" r="2.6" fill={p.safe} />
          {/* Face-framing bracket badge at top-right of screen */}
          <g transform="translate(402, 232)">
            <rect
              x="0"
              y="0"
              width="36"
              height="30"
              rx="6"
              fill={p.glassFill}
              fillOpacity={p.glassFillOpacity}
              stroke={p.safe}
              strokeOpacity="0.55"
              strokeWidth="1"
            />
            <path d="M8 10 V7 H11 M25 7 H28 V10 M8 20 V23 H11 M25 23 H28 V20" stroke={p.safe} strokeWidth="1.3" strokeLinecap="round" />
            <path d="M14 15.5 L17 18.5 L23 12.5" stroke={p.safe} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      )}

      {/* Layer 6: Floating Glass Interface Panels */}
      {showSidePanels && (
        <g id="av-panels" filter={`url(#${uid}-soft-shadow)`}>
          {/* Panel A: Integrity Check Badge (Left) */}
          <g transform="translate(46, 86)">
            <rect
              x="0"
              y="0"
              width="124"
              height="68"
              rx="12"
              fill={p.glassFill}
              fillOpacity={p.glassFillOpacity}
              stroke={p.glassStroke}
              strokeWidth="1"
            />
            <circle cx="24" cy="24" r="10" fill={p.safe} fillOpacity="0.18" />
            <path d="M19.5 24 L22.5 27 L28.5 21" stroke={p.safe} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="42" y="18" width="64" height="6" rx="3" fill={p.textPrimary} fillOpacity="0.35" />
            <rect x="42" y="29" width="46" height="5" rx="2.5" fill={p.textMuted} fillOpacity="0.3" />
            <rect x="14" y="46" width="96" height="6" rx="3" fill={p.barTrack} />
            <rect x="14" y="46" width="68" height="6" rx="3" fill={p.safe} fillOpacity="0.75" />
          </g>

          {/* Panel B: Document with Seal (Top Right) */}
          <g transform="translate(468, 76)">
            <rect
              x="0"
              y="0"
              width="126"
              height="74"
              rx="12"
              fill={p.glassFill}
              fillOpacity={p.glassFillOpacity}
              stroke={p.glassStroke}
              strokeWidth="1"
            />
            <rect x="16" y="16" width="56" height="6" rx="3" fill={p.textPrimary} fillOpacity="0.32" />
            <rect x="16" y="28" width="76" height="5" rx="2.5" fill={p.textMuted} fillOpacity="0.28" />
            <rect x="16" y="39" width="64" height="5" rx="2.5" fill={p.textMuted} fillOpacity="0.22" />
            {/* Seal */}
            <circle cx="100" cy="48" r="12" fill={p.accent} fillOpacity="0.18" stroke={p.accent} strokeWidth="1.2" />
            <path d="M96 48 L99 51 L105 45" stroke={p.accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>

          {/* Panel C: Candidate ID Card Outline (Bottom Right) */}
          <g transform="translate(476, 248)">
            <rect
              x="0"
              y="0"
              width="120"
              height="68"
              rx="12"
              fill={p.glassFill}
              fillOpacity={p.glassFillOpacity}
              stroke={p.glassStroke}
              strokeWidth="1"
            />
            <rect x="14" y="16" width="26" height="32" rx="6" fill={p.barTrack} />
            <circle cx="27" cy="27" r="5" fill={p.textMuted} fillOpacity="0.5" />
            <path d="M19 42 C19 37 35 37 35 42" stroke={p.textMuted} strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" />
            <rect x="48" y="20" width="54" height="6" rx="3" fill={p.textPrimary} fillOpacity="0.3" />
            <rect x="48" y="32" width="42" height="5" rx="2.5" fill={p.textMuted} fillOpacity="0.26" />
            <rect x="48" y="43" width="32" height="4" rx="2" fill={p.shieldHighlight} fillOpacity="0.45" />
          </g>
        </g>
      )}

      {/* Layer 7: Subtle Academic Cues */}
      {showAcademicCues && (
        <g id="av-academic-cues" stroke={p.textMuted} strokeOpacity="0.55" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          {/* Mortarboard Cap (Left-lower) */}
          <g transform="translate(68, 260)">
            <rect x="0" y="0" width="42" height="42" rx="10" fill={p.glassFill} fillOpacity={p.glassFillOpacity} stroke={p.glassStroke} strokeWidth="1" />
            <path d="M21 13 L32 18 L21 23 L10 18 Z" />
            <path d="M14 20.5 V26 C14 28 28 28 28 26 V20.5" />
            <path d="M32 18 V25" />
          </g>

          {/* Mini Pencil Cue (Top-center-left) */}
          <g transform="translate(194, 46)">
            <rect x="0" y="0" width="34" height="34" rx="9" fill={p.glassFill} fillOpacity={p.glassFillOpacity} stroke={p.glassStroke} strokeWidth="1" />
            <path d="M12 22 L14 16 L21 9 L25 13 L18 20 Z" />
          </g>
        </g>
      )}
    </svg>
    </div>
  );
}
