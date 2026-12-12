import { useState } from 'react';
import { SectionDocPage } from '../SectionDocPage';
import { ComponentPreview } from '../ComponentPreview';
import {
  GlassInput,
  GlassSelect,
  GlassSearch,
  Checkbox,
  Switch,
  SunMoonSwitch,
  ThemeSunMoonSwitch,
  QuantityStepperInput,
  ProgressBar,
  Pagination,
  SkeletonCard,
  EmptyState,
  ErrorState,
} from '../../../components/ui';

export function InputsSection() {
  const [email, setEmail] = useState('proctor@proctoriq.io');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('PROCTOR');
  const [stepperQty, setStepperQty] = useState(30);
  const [stepperDecimal, setStepperDecimal] = useState(1.5);
  const [checked, setChecked] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [page, setPage] = useState(1);

  const toc = [
    { id: 'form-controls', label: 'Inputs, Select & Toggles' },
    { id: 'progress-pagination', label: 'Progress & Pagination' },
    { id: 'input-states', label: 'Loading, Empty & Error States' },
  ];

  return (
    <SectionDocPage slug="inputs" toc={toc}>
      <ComponentPreview
        id="form-controls"
        title="Near-Opaque Form Controls"
        description="Inputs, selects, search bars, checkboxes, and switches use near-opaque surfaces and token borders for AA legibility."
        badge="Form Primitives"
        code={`<GlassInput label="Operator email" value={email} onChange={...} />
<GlassSelect label="Role" value={role} onChange={...}>...</GlassSelect>`}
      >
        <div className="w-full max-w-lg space-y-4">
          <GlassInput
            id="sg-email"
            label="Operator email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <GlassSearch
            placeholder="Search candidates or sessions..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <GlassSelect
            id="sg-role"
            label="Assigned role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="ADMIN">Admin</option>
            <option value="PROCTOR">Proctor</option>
            <option value="STUDENT">Student</option>
          </GlassSelect>
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <Checkbox
              id="sg-check"
              label="Require webcam consent"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            <Switch
              checked={enabled}
              onChange={setEnabled}
              label="Auto-terminate below threshold"
            />
          </div>
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="progress-pagination"
        title="Progress Bar & Pagination"
        description="Semantic progress bars and token-bordered pagination controls."
        badge="Controls"
        code={`<ProgressBar value={85} tone="safe" />
<Pagination page={1} totalPages={5} onPageChange={setPage} />`}
      >
        <div className="w-full max-w-lg space-y-4">
          <ProgressBar value={85} tone="safe" />
          <ProgressBar value={55} tone="caution" />
          <ProgressBar value={25} tone="danger" />
          <Pagination page={page} totalPages={5} onPageChange={setPage} />
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="input-states"
        title="Loading, Empty & Error States"
        description="Explicit feedback states for every form and data container."
        badge="States"
        code={`<SkeletonCard />
<EmptyState title="No matching records" />
<ErrorState title="Failed to save" onRetry={...} />`}
      >
        <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-4">
          <SkeletonCard />
          <EmptyState
            title="No records found"
            description="Adjust filters to view candidate sessions."
          />
          <ErrorState
            title="Unable to load settings"
            description="Check API connectivity and retry."
            onRetry={() => {}}
          />
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="theme-sun-moon-switch"
        title="Theme Sun / Moon Switch"
        description="Global light/dark theme switch (from Uiverse.io by andrew-demchenk0) synced with ThemeContext and localStorage persistence."
        badge="Theme"
        code={`<ThemeSunMoonSwitch />
<SunMoonSwitch checked={isDark} onChange={setIsDark} />`}
      >
        <div className="flex flex-wrap items-center gap-8 py-2">
          <div className="flex items-center gap-3">
            <ThemeSunMoonSwitch />
            <span className="text-xs text-muted-foreground">Global Theme Switch (Synced)</span>
          </div>
          <div className="flex items-center gap-3">
            <SunMoonSwitch checked={false} onChange={() => {}} ariaLabel="Light preview" />
            <span className="text-xs text-muted-foreground">Light State</span>
          </div>
          <div className="flex items-center gap-3">
            <SunMoonSwitch checked={true} onChange={() => {}} ariaLabel="Dark preview" />
            <span className="text-xs text-muted-foreground">Dark State</span>
          </div>
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="quantity-stepper-input"
        title="Quantity / Numeric Stepper Input"
        description="Accessible numeric stepper input (from Uiverse.io by PriyanshuGupta28) supporting direct typing, increment/decrement buttons, min/max bounds, decimal precision, keyboard ArrowUp/ArrowDown, and dynamic accent focus rings."
        badge="Numeric"
        code={`<QuantityStepperInput label="Exam Duration (mins)" value={qty} min={1} max={600} onChange={setQty} />`}
      >
        <div className="flex flex-wrap items-start gap-8 py-2">
          <QuantityStepperInput
            label="Exam Duration (mins)"
            helperText="Integer range 1–600"
            value={stepperQty}
            min={1}
            max={600}
            onChange={setStepperQty}
          />
          <QuantityStepperInput
            label="Speed Multiplier"
            helperText="Decimal precision (0.5x step)"
            value={stepperDecimal}
            min={0.5}
            max={5.0}
            step={0.5}
            precision={1}
            onChange={setStepperDecimal}
          />
          <QuantityStepperInput
            label="Locked / Disabled"
            helperText="Read-only limit reached"
            value={100}
            min={0}
            max={100}
            disabled
            onChange={() => {}}
          />
        </div>
      </ComponentPreview>
    </SectionDocPage>
  );
}
