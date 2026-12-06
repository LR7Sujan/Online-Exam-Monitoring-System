import { useRef, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ShieldCheck, MonitorCheck, GraduationCap, Check } from 'lucide-react';
import { MOTION_SPRINGS } from '../../lib/motion';

export type RoleTabValue = 'ADMIN' | 'PROCTOR' | 'STUDENT';

export interface RoleSegmentedControlProps {
  value: RoleTabValue;
  onChange: (role: RoleTabValue) => void;
}

const ROLE_OPTIONS: {
  value: RoleTabValue;
  label: string;
  icon: typeof ShieldCheck;
}[] = [
  { value: 'ADMIN', label: 'Admin', icon: ShieldCheck },
  { value: 'PROCTOR', label: 'Proctor', icon: MonitorCheck },
  { value: 'STUDENT', label: 'Student', icon: GraduationCap },
];

export function RoleSegmentedControl({ value, onChange }: RoleSegmentedControlProps) {
  const reducedMotion = useReducedMotion();
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % ROLE_OPTIONS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + ROLE_OPTIONS.length) % ROLE_OPTIONS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = ROLE_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      onChange(ROLE_OPTIONS[nextIndex].value);
      btnRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="Select operator role"
      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-2 border border-border"
    >
      {ROLE_OPTIONS.map((opt, idx) => {
        const isActive = value === opt.value;
        const Icon = opt.icon;

        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            className={`group relative min-h-[44px] py-1.5 px-1.5 sm:px-2 text-xs rounded-lg transition-colors select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 ${
              isActive
                ? 'text-accent-foreground font-semibold shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-surface/70 dark:hover:bg-transparent font-medium'
            }`}
          >
            {isActive &&
              (reducedMotion ? (
                <div
                  className="absolute inset-0 rounded-lg bg-gradient-to-r from-accent-from via-accent-via to-accent-to"
                  aria-hidden="true"
                />
              ) : (
                <motion.div
                  layoutId="activeRoleTabPill"
                  className="absolute inset-0 rounded-lg bg-gradient-to-r from-accent-from via-accent-via to-accent-to"
                  transition={MOTION_SPRINGS.snappy}
                  aria-hidden="true"
                />
              ))}

            <span className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 leading-tight">
              <motion.span
                aria-hidden="true"
                animate={
                  reducedMotion
                    ? undefined
                    : isActive
                    ? { scale: 1.06, y: -0.5 }
                    : { scale: 1, y: 0 }
                }
                whileHover={reducedMotion ? undefined : { scale: 1.08 }}
                transition={{ duration: 0.14 }}
                className="inline-flex items-center justify-center shrink-0"
              >
                <Icon className="w-3.5 h-3.5" />
              </motion.span>
              <span>{opt.label}</span>
              {isActive && (
                <Check className="hidden sm:inline w-3 h-3 shrink-0 stroke-[2.5]" aria-hidden="true" />
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
