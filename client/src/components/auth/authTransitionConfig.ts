/**
 * Central tuning configuration for the Sign in <-> Create account transition.
 * Adjust timing, easing, curve bulge, and stagger breakpoints here without
 * hunting through component files.
 */
export const AUTH_TRANSITION_CONFIG = {
  /** Desktop panel & curved boundary duration (seconds). Keep within 0.65–0.85s. */
  desktopDurationSec: 0.76,
  /** Compact (< 1024px) fade-and-slide duration (seconds). */
  mobileDurationSec: 0.32,
  /** Minimum proportional duration when reversing mid-transition (seconds). */
  minReversalDurationSec: 0.1,
  /** Desktop easing: smooth symmetric S-curve acceleration/deceleration. */
  desktopEase: [0.65, 0, 0.35, 1] as const,
  /** Mobile compact easing: natural ease-out. */
  mobileEase: [0.22, 1, 0.36, 1] as const,

  /** Fraction of stage grid width traveled horizontally by the visual panel. */
  travelWidthRatio: 0.495,
  /** Fallback travel distance (px) if grid ref width is not yet measured. */
  fallbackTravelPx: 560,

  /** Exponent shaping when the S-curve bulge peaks and relaxes (< 1 peaks slightly earlier). */
  curveBulgeExponent: 0.85,
  /** Max opacity of the transient accent-gradient edge highlight mid-transition. */
  edgeHighlightMaxOpacity: 0.75,
  /** Stroke width (px, non-scaling) of the transient curved edge highlight. */
  edgeHighlightStrokeWidth: 1.2,

  /** Horizontal slide offset (px) for Sign-in and Create-account forms during transition. */
  formSlideOffsetPx: 38,
  /** Sign-in form exits over [0..signInExitEnd] of progress. */
  signInExitEnd: 0.4,
  /** Create-account form enters over [registerEnterStart..1] of progress. */
  registerEnterStart: 0.55,

  /** Subtle opposite horizontal parallax (px) applied to AuthVisual during desktop travel. */
  illustrationParallaxPx: 6,
} as const;
