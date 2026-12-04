import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface ShieldMeshProps {
  isDark: boolean;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  accentColor: string;
}

function ShieldMesh({ isDark, pointerRef, accentColor }: ShieldMeshProps) {
  const groupRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const shieldGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 1.15);
    shape.bezierCurveTo(0.45, 1.05, 0.85, 0.9, 0.95, 0.78);
    shape.bezierCurveTo(0.95, 0.1, 0.72, -0.58, 0, -1.18);
    shape.bezierCurveTo(-0.72, -0.58, -0.95, 0.1, -0.95, 0.78);
    shape.bezierCurveTo(-0.85, 0.9, -0.45, 1.05, 0, 1.15);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.2,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 24,
    });
    geo.center();
    return geo;
  }, []);

  const innerGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.72);
    shape.bezierCurveTo(0.28, 0.65, 0.52, 0.56, 0.58, 0.48);
    shape.bezierCurveTo(0.58, 0.06, 0.44, -0.36, 0, -0.74);
    shape.bezierCurveTo(-0.44, -0.36, -0.58, 0.06, -0.58, 0.48);
    shape.bezierCurveTo(-0.52, 0.56, -0.28, 0.65, 0, 0.72);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
      curveSegments: 16,
    });
    geo.center();
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      shieldGeo.dispose();
      innerGeo.dispose();
    };
  }, [shieldGeo, innerGeo]);

  useFrame((state, delta) => {
    if (document.hidden || !groupRef.current) return;
    const t = state.clock.getElapsedTime();
    const targetX = pointerRef.current.y * 0.22;
    const targetY = pointerRef.current.x * 0.32 + Math.sin(t * 0.7) * 0.12;

    groupRef.current.rotation.x = THREE.MathUtils.lerp(
      groupRef.current.rotation.x,
      targetX,
      Math.min(1, delta * 4),
    );
    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      targetY,
      Math.min(1, delta * 4),
    );
    groupRef.current.position.y = Math.sin(t * 1.4) * 0.06;

    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.25;
    }
  });

  return (
    <group ref={groupRef}>
      <mesh geometry={shieldGeo} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={isDark ? '#1e293b' : '#cbd5e1'}
          metalness={0.82}
          roughness={0.22}
          clearcoat={0.9}
          clearcoatRoughness={0.15}
          reflectivity={0.9}
        />
      </mesh>

      <mesh geometry={innerGeo} position={[0, 0, 0.14]}>
        <meshPhysicalMaterial
          color={accentColor}
          emissive={isDark ? '#06b6d4' : accentColor}
          emissiveIntensity={isDark ? 0.35 : 0.18}
          metalness={0.65}
          roughness={0.25}
          clearcoat={1}
        />
      </mesh>

      <mesh ref={ringRef} position={[0, 0.04, -0.08]}>
        <torusGeometry args={[1.38, 0.018, 16, 64]} />
        <meshStandardMaterial
          color="#06b6d4"
          emissive="#06b6d4"
          emissiveIntensity={isDark ? 0.7 : 0.35}
          metalness={0.8}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

export interface SecurityShieldCanvasProps {
  isDark: boolean;
  onContextLost: () => void;
}

function readTokenColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export default function SecurityShieldCanvas({
  isDark,
  onContextLost,
}: SecurityShieldCanvasProps) {
  const pointerRef = useRef({ x: 0, y: 0 });
  const accentHex = useMemo(
    () => readTokenColor('--accent', isDark ? '#818cf8' : '#1d4ed8'),
    [isDark],
  );
  const primaryHex = useMemo(
    () => readTokenColor('--brand', '#2563eb'),
    [],
  );

  return (
    <div
      className="w-full h-full cursor-grab active:cursor-grabbing"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        pointerRef.current.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }}
      onPointerLeave={() => {
        pointerRef.current.x = 0;
        pointerRef.current.y = 0;
      }}
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 0, 4.1], fov: 38 }}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener(
            'webglcontextlost',
            (e) => {
              e.preventDefault();
              onContextLost();
            },
            false,
          );
        }}
      >
        <ambientLight intensity={isDark ? 0.6 : 0.9} />
        <directionalLight position={[4, 5, 5]} intensity={1.8} color="#f8fafc" />
        <directionalLight position={[-4, -2, 3]} intensity={1.1} color="#06b6d4" />
        <pointLight position={[0, 2.5, 2.5]} intensity={1.4} color={accentHex} />
        <ShieldMesh isDark={isDark} pointerRef={pointerRef} accentColor={primaryHex} />
      </Canvas>
    </div>
  );
}
