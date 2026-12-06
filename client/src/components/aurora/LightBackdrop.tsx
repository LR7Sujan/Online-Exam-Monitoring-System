export type LightBackdropVariant = 'hero' | 'app' | 'subtle' | 'auth';

export interface LightBackdropProps {
  variant?: LightBackdropVariant;
  reducedMotion?: boolean;
  tabHidden?: boolean;
  className?: string;
}

/**
 * Shared light-mode ("Crystal Aurora") layered CSS backdrop.
 * Zero WebGL, zero animated noise. Optional transform-only slow drift
 * on `hero` and `auth` variants, disabled when reduced-motion is requested
 * or the browser tab is hidden.
 */
export function LightBackdrop({
  variant = 'app',
  reducedMotion = false,
  tabHidden = false,
  className = '',
}: LightBackdropProps) {
  const allowDrift = (variant === 'hero' || variant === 'auth') && !reducedMotion && !tabHidden;

  // Layer 2 & 3: Cool gray-blue wash + soft corner/hero radial glows
  const baseWashAndGlows: Record<LightBackdropVariant, string> = {
    hero: [
      'radial-gradient(ellipse 68% 54% at 68% 28%, var(--bg-spotlight-primary), transparent 68%)',
      'radial-gradient(ellipse 56% 48% at 14% 16%, var(--bg-spotlight-indigo), transparent 64%)',
      'radial-gradient(ellipse 58% 48% at 86% 82%, var(--bg-spotlight-cyan), transparent 64%)',
      'linear-gradient(160deg, var(--bg) 0%, var(--bg-section) 52%, var(--bg) 100%)',
    ].join(', '),
    app: [
      'radial-gradient(ellipse 58% 46% at 12% 10%, var(--bg-spotlight-indigo), transparent 65%)',
      'radial-gradient(ellipse 54% 46% at 88% 85%, var(--bg-spotlight-cyan), transparent 65%)',
      'linear-gradient(165deg, var(--bg) 0%, var(--bg-section) 55%, var(--bg) 100%)',
    ].join(', '),
    subtle: [
      'radial-gradient(ellipse 60% 40% at 20% 0%, var(--bg-spotlight-primary), transparent 70%)',
      'linear-gradient(180deg, var(--bg) 0%, var(--bg-section) 100%)',
    ].join(', '),
    auth: [
      'linear-gradient(128deg, transparent 15%, var(--auth-aurora-ray) 38%, transparent 58%)',
      'radial-gradient(ellipse 75% 60% at 15% 18%, var(--auth-aurora-sky), transparent 65%)',
      'radial-gradient(ellipse 68% 58% at 82% 30%, var(--auth-aurora-periwinkle), transparent 62%)',
      'radial-gradient(ellipse 70% 55% at 45% 88%, var(--auth-aurora-lavender), transparent 64%)',
      'var(--bg)',
    ].join(', '),
  };

  return (
    <div
      data-testid="light-backdrop"
      data-variant={variant}
      data-drift={allowDrift ? 'on' : 'off'}
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none overflow-hidden ${className}`}
      style={{ background: baseWashAndGlows[variant] }}
    >
      {/* Optional slow transform-only drift for hero and auth variants */}
      {allowDrift && (
        <div
          data-testid="light-backdrop-drift"
          className="absolute -inset-8 pointer-events-none will-change-transform"
          style={{
            background:
              variant === 'auth'
                ? 'radial-gradient(ellipse 60% 50% at 28% 35%, var(--auth-aurora-sky), transparent 68%), radial-gradient(ellipse 55% 48% at 74% 68%, var(--auth-aurora-periwinkle), transparent 66%)'
                : 'radial-gradient(ellipse 54% 46% at 64% 30%, var(--bg-aurora-tint-1), transparent 70%), radial-gradient(ellipse 48% 44% at 24% 72%, var(--bg-aurora-tint-2), transparent 68%)',
            animation: 'crystalAuroraDrift 22s ease-in-out infinite',
          }}
        />
      )}

      {/* Layer 4: Static faint dot grid (tiled, zero animated noise) */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(var(--dotted-grid-color) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          opacity: variant === 'subtle' ? 'calc(var(--dotted-grid-opacity) * 0.65)' : 'var(--dotted-grid-opacity)',
        }}
      />

      {/* Layer 5: Gentle top-to-bottom vignette for subtle depth */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, transparent 65%, rgba(15, 23, 42, 0.025) 100%)',
        }}
      />
    </div>
  );
}
