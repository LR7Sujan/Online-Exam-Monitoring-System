import { LiquidMetal } from '@paper-design/shaders-react';

export interface LiquidMetalLogoProps {
  sizePx: number;
  paused: boolean;
  theme: 'light' | 'dark';
}

const SHIELD_MASK_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none">
    <path d="M24 6L10 12V23C10 32.2 16 40.4 24 43C32 40.4 38 32.2 38 23V12L24 6Z" fill="#ffffff"/>
    <path d="M18.5 24.5L22.2 28.2L30 20.4" stroke="#000000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`
);

const SHIELD_MASK_DATA_URL = `data:image/svg+xml;utf8,${SHIELD_MASK_SVG}`;

export default function LiquidMetalLogo({ sizePx, paused, theme }: LiquidMetalLogoProps) {
  return (
    <div
      style={{ width: sizePx, height: sizePx }}
      className="relative shrink-0 overflow-hidden rounded-lg"
    >
      <LiquidMetal
        width={sizePx}
        height={sizePx}
        image={SHIELD_MASK_DATA_URL}
        colorBack="rgba(0,0,0,0)"
        colorTint={theme === 'dark' ? 'rgb(226, 232, 240)' : 'rgb(37, 99, 235)'}
        repetition={2.4}
        softness={0.25}
        shiftRed={0.12}
        shiftBlue={0.48}
        distortion={0.14}
        contour={0.48}
        angle={115}
        speed={paused ? 0 : 0.65}
        scale={0.94}
      />
    </div>
  );
}
