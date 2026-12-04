import { SectionDocPage } from '../SectionDocPage';
import { ComponentPreview } from '../ComponentPreview';
import {
  useAuroraIntensity,
  type AuroraIntensity,
} from '../../../components/aurora/AuroraBackground';
import { useTheme } from '../../../context/ThemeContext';

const INTENSITIES: Array<{
  id: AuroraIntensity;
  label: string;
  routes: string;
  behavior: string;
}> = [
  {
    id: 'cinematic',
    label: 'Cinematic',
    routes: 'Landing (/home), Auth (/, /forgot-password)',
    behavior: 'Full flowing waves, fine grain, 45%–55% scrim for clear hero contrast.',
  },
  {
    id: 'ambient',
    label: 'Ambient',
    routes: 'Admin overview, Student dashboard, Styleguide',
    behavior: 'Calm motion with 70%–75% scrim so KPIs and charts stay readable.',
  },
  {
    id: 'subtle',
    label: 'Subtle',
    routes: 'Exam catalog, Student audit tables, Forms & settings',
    behavior: 'Minimal wave strength with 85%–88% scrim for dense data tables.',
  },
  {
    id: 'focus',
    label: 'Focus (Static)',
    routes: 'Active exam (/student/session), Live Monitor (/proctor), Recording player',
    behavior: 'GPU-quiet static fallback with zero shader animation.',
  },
];

export function BackgroundSection() {
  const { intensity, overrideIntensity, setOverrideIntensity, usingFallback, fallbackReason } =
    useAuroraIntensity();
  const { resolvedTheme } = useTheme();

  const toc = [
    { id: 'intensity-switcher', label: 'Intensity Switcher' },
    { id: 'fallback-state', label: 'Fallback & GPU Guard' },
  ];

  return (
    <SectionDocPage slug="background" toc={toc}>
      <ComponentPreview
        id="intensity-switcher"
        title="Shared Aurora Background Intensities"
        description="One layout-level ShaderGradient canvas shared across routes, adapting to Midnight Aurora (dark) and Crystal Aurora (light)."
        badge={intensity}
        code={`<AuroraBackground intensity="${intensity}" />`}
      >
        <div className="w-full space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {INTENSITIES.map((item) => {
              const active = intensity === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`aurora-intensity-${item.id}`}
                  onClick={() => setOverrideIntensity(item.id)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-accent bg-accent-soft text-foreground'
                      : 'border-border bg-surface hover:bg-surface-2 text-foreground'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{item.label}</span>
                    {active && (
                      <span className="text-[11px] font-mono font-semibold text-accent">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{item.routes}</p>
                  <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                    {item.behavior}
                  </p>
                </button>
              );
            })}
          </div>

          {overrideIntensity && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-surface-2 px-3.5 py-2 text-xs">
              <span className="text-muted-foreground">
                Previewing override: <strong className="text-foreground">{overrideIntensity}</strong>
              </span>
              <button
                type="button"
                onClick={() => setOverrideIntensity(null)}
                className="text-accent font-medium hover:underline cursor-pointer"
              >
                Reset to route default
              </button>
            </div>
          )}
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="fallback-state"
        title="GPU-Quiet & Static CSS Fallback"
        description="Automatically falls back to a static CSS gradient for prefers-reduced-motion, missing WebGL, context loss, hidden tabs, mobile, or focus routes."
        badge={usingFallback ? 'CSS Fallback' : 'WebGL Active'}
        code={`// Active state
theme: ${resolvedTheme}
intensity: ${intensity}
usingFallback: ${String(usingFallback)}
reason: ${fallbackReason ?? 'none'}`}
      >
        <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl border border-border bg-surface">
            <div className="text-muted-foreground">Theme</div>
            <div className="font-mono font-semibold text-foreground mt-1">{resolvedTheme}</div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-surface">
            <div className="text-muted-foreground">Intensity</div>
            <div className="font-mono font-semibold text-foreground mt-1">{intensity}</div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-surface">
            <div className="text-muted-foreground">Renderer</div>
            <div className="font-mono font-semibold text-foreground mt-1">
              {usingFallback ? 'Static CSS' : 'WebGL Shader'}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-surface">
            <div className="text-muted-foreground">Fallback reason</div>
            <div className="font-mono font-semibold text-foreground mt-1">
              {fallbackReason ?? 'none'}
            </div>
          </div>
        </div>
      </ComponentPreview>
    </SectionDocPage>
  );
}
