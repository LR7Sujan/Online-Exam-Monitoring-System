import { useEffect, useRef } from 'react';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';

export interface AuroraShaderCanvasProps {
  color1: string;
  color2: string;
  color3: string;
  bgColor: string;
  animate: 'on' | 'off';
  uSpeed: number;
  uStrength: number;
  grain: 'on' | 'off';
  onContextLost: () => void;
  onContextRestored: () => void;
}

export default function AuroraShaderCanvas({
  color1,
  color2,
  color3,
  bgColor,
  animate,
  uSpeed,
  uStrength,
  grain,
  onContextLost,
  onContextRestored,
}: AuroraShaderCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleLost = (e: Event) => {
      e.preventDefault();
      onContextLost();
    };
    const handleRestored = () => {
      onContextRestored();
    };

    const attach = () => {
      const canvas = el.querySelector('canvas');
      if (!canvas) return null;
      canvas.addEventListener('webglcontextlost', handleLost, false);
      canvas.addEventListener('webglcontextrestored', handleRestored, false);
      return canvas;
    };

    let attachedCanvas = attach();
    const timer = !attachedCanvas ? window.setTimeout(() => { attachedCanvas = attach(); }, 150) : null;

    return () => {
      if (timer) window.clearTimeout(timer);
      if (attachedCanvas) {
        attachedCanvas.removeEventListener('webglcontextlost', handleLost);
        attachedCanvas.removeEventListener('webglcontextrestored', handleRestored);
      }
    };
  }, [onContextLost, onContextRestored]);

  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;

  return (
    <div ref={containerRef} className="absolute inset-0 w-full h-full pointer-events-none">
      <ShaderGradientCanvas
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        pixelDensity={dpr}
        fov={45}
      >
        <ShaderGradient
          type="waterPlane"
          animate={animate}
          uSpeed={uSpeed}
          uStrength={uStrength}
          uDensity={1.2}
          uFrequency={5.5}
          uAmplitude={1.4}
          color1={color1}
          color2={color2}
          color3={color3}
          cAzimuthAngle={180}
          cPolarAngle={95}
          cDistance={3.2}
          cameraZoom={1}
          lightType="3d"
          brightness={1.05}
          envPreset="city"
          grain={grain}
          reflection={0.1}
          positionX={0}
          positionY={0}
          positionZ={0}
          rotationX={0}
          rotationY={10}
          rotationZ={50}
          shader="defaults"
          enableTransition={false}
        />
      </ShaderGradientCanvas>
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundColor: bgColor, opacity: 0.15 }}
      />
    </div>
  );
}
