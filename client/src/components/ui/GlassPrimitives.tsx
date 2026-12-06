import React, { forwardRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { GlassCard, type GlassCardProps } from './GlassCard';
import { NeonButton, type NeonButtonProps } from './NeonButton';
import { Modal, type ModalProps } from './Modal';
import { Drawer, type DrawerProps } from './Drawer';
import { OverlayPanel, type OverlayPanelProps } from './OverlayPanel';
import { FloatingInput, type FloatingInputProps } from './FloatingInput';
import { Tabs } from './Tabs';
import { ToggleSwitch } from './ToggleSwitch';
import { StatusPill } from './StatusPill';
import { AvatarStack } from './AvatarStack';
import { Navbar } from './Navbar';
import { CommandPalette } from '../layout/CommandPalette';
import { NotificationPanel } from '../notifications/NotificationPanel';

// Aliases preserving existing component contracts
export {
  NeonButton as GlassButton,
  NeonButton as Button,
  GlassCard as Card,
  Modal as GlassModal,
  Drawer as GlassDrawer,
  OverlayPanel as GlassDropdown,
  FloatingInput as GlassInput,
  FloatingInput as Input,
  Tabs as GlassTabs,
  ToggleSwitch as Switch,
  StatusPill as Badge,
  AvatarStack as Avatar,
  Navbar as GlassNavbar,
  CommandPalette as GlassCommandPalette,
  NotificationPanel as GlassNotification,
};
export type {
  NeonButtonProps as GlassButtonProps,
  GlassCardProps,
  ModalProps as GlassModalProps,
  DrawerProps as GlassDrawerProps,
  OverlayPanelProps as GlassDropdownProps,
  FloatingInputProps as GlassInputProps,
};

export function GlassPanel({ className = '', children, ...props }: GlassCardProps) {
  return (
    <GlassCard variant="panel" className={`p-4 sm:p-5 ${className}`} {...props}>
      {children}
    </GlassCard>
  );
}

export function GlassSidebar({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <aside
      className={`border-r border-border bg-surface/95 backdrop-blur-md text-foreground z-40 ${className}`}
    >
      {children}
    </aside>
  );
}

export interface GlassSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

export const GlassSelect = forwardRef<HTMLSelectElement, GlassSelectProps>(
  ({ label, id, className = '', children, ...props }, ref) => (
    <div className="space-y-1.5 w-full">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-foreground">
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={id}
        className={`w-full rounded-xl border border-border-strong dark:border-border bg-surface-2/40 dark:bg-surface text-foreground text-sm px-3.5 py-2.5 outline-none transition-colors focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50 disabled:bg-surface-2 disabled:cursor-not-allowed ${className}`}
        {...props}
      >
        {children}
      </select>
    </div>
  )
);
GlassSelect.displayName = 'GlassSelect';
export { GlassSelect as Select };

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, id, className = '', ...props }, ref) => (
    <label
      htmlFor={id}
      className="inline-flex items-center gap-2.5 text-sm text-foreground cursor-pointer select-none"
    >
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className={`h-4 w-4 rounded border-border bg-surface text-accent focus:ring-2 focus:ring-accent/30 disabled:opacity-50 ${className}`}
        {...props}
      />
      <span>{label}</span>
    </label>
  )
);
Checkbox.displayName = 'Checkbox';

export interface GlassSearchProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onClear?: () => void;
}

export const GlassSearch = forwardRef<HTMLInputElement, GlassSearchProps>(
  ({ className = '', ...props }, ref) => (
    <div className="relative w-full">
      <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref={ref}
        type="search"
        className={`w-full rounded-xl border border-border bg-surface text-foreground text-sm pl-10 pr-3.5 py-2 outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50 ${className}`}
        {...props}
      />
    </div>
  )
);
GlassSearch.displayName = 'GlassSearch';

export function GlassTableContainer({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-2xl border border-border bg-surface overflow-x-auto shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

export function GlassTooltip({
  content,
  children,
}: {
  content: React.ReactNode;
  children: React.ReactNode;
}) {
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  return (
    <span
      className="inline-flex"
      onMouseEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setCoords({ x: rect.left + rect.width / 2, y: rect.top - 8 });
      }}
      onMouseLeave={() => setCoords(null)}
    >
      {children}
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{ left: coords.x, top: coords.y, transform: 'translate(-50%, -100%)' }}
            className="fixed z-50 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs text-foreground shadow-md pointer-events-none"
          >
            {content}
          </div>,
          document.body
        )}
    </span>
  );
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="font-mono text-muted-foreground">
        Page {page} / {Math.max(1, totalPages)}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="p-1.5 rounded-lg border border-border bg-surface hover:bg-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="p-1.5 rounded-lg border border-border bg-surface hover:bg-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  className = '',
}: {
  value: number;
  max?: number;
  tone?: 'accent' | 'safe' | 'caution' | 'danger';
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  const fillClass =
    tone === 'safe'
      ? 'bg-emerald-500'
      : tone === 'caution'
      ? 'bg-amber-500'
      : tone === 'danger'
      ? 'bg-rose-500'
      : 'bg-accent';

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`h-2 w-full rounded-full bg-surface-2 border border-border overflow-hidden ${className}`}
    >
      <div className={`h-full transition-all duration-300 ${fillClass}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
