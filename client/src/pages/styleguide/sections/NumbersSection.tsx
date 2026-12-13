import { useState } from 'react';
import { Hash, Clock, Users, ShieldAlert } from 'lucide-react';
import { SectionDocPage } from '../SectionDocPage';
import { ComponentPreview } from '../ComponentPreview';
import {
  NumberField,
  Stepper,
  SliderField,
  RangeInput,
  StatCard,
  TrustRing,
  CountBadge,
} from '../../../components/ui';

export function NumbersSection() {
  const [numInt, setNumInt] = useState(1436);
  const [numNeg, setNumNeg] = useState(-999);
  const [stepSpeed, setStepSpeed] = useState(5.0);
  const [sliderCandidates, setSliderCandidates] = useState(60);
  const [sliderSpeed, setSliderSpeed] = useState(2.5);
  const [rangeMin, setRangeMin] = useState(0);
  const [rangeMax, setRangeMax] = useState(100);

  const toc = [
    { id: 'number-fields', label: 'NumberField (Units & Extremes)' },
    { id: 'steppers-sliders', label: 'Stepper & SliderField' },
    { id: 'range-inputs', label: 'RangeInput' },
    { id: 'kpis-badges-timers', label: 'KPIs, Rings, Badges & Timers' },
  ];

  return (
    <SectionDocPage slug="numbers" toc={toc}>
      <ComponentPreview
        id="number-fields"
        title="NumberField (Units, Precision & Extreme Bounds)"
        description="Minimum width is computed dynamically from min, max, decimals, and unit (4ch floor), with flex-shrink: 0, tabular-nums, mouse wheel disabled, ArrowUp/ArrowDown support, and blur clamping."
        badge="Core"
        code={`<NumberField label="Score" value={1436} min={0} max={9999} onChange={setVal} />
<NumberField label="Penalty" value={-999} min={-999} max={0} unit="pts" onChange={setNeg} />`}
      >
        <div className="flex flex-wrap items-start gap-6 py-2">
          <NumberField label="Zero" value={0} min={0} max={100} onChange={() => {}} />
          <NumberField label="Three Digits" value={999} min={0} max={999} onChange={() => {}} />
          <NumberField
            label="Four Digits"
            value={numInt}
            min={0}
            max={9999}
            onChange={setNumInt}
          />
          <NumberField
            label="Negative Penalty"
            value={numNeg}
            min={-999}
            max={0}
            unit="pts"
            onChange={setNumNeg}
          />
          <NumberField
            label="Speed Multiplier"
            value={5.0}
            min={0.5}
            max={5.0}
            step={0.5}
            decimals={1}
            unit="x"
            onChange={() => {}}
          />
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="steppers-sliders"
        title="Stepper & SliderField (Single-State Sync)"
        description="44px touch targets, hold-to-repeat, brief highlight pulse on change (off for reduced motion), aria-live announcements, and synchronized slider + stepper + readout."
        badge="Controls"
        code={`<Stepper label="Speed" value={5.0} min={0.5} max={5.0} step={0.5} decimals={1} unit="x" onChange={setSpeed} />
<SliderField label="CANDIDATES (N)" value={60} min={1} max={60} readoutText="60 students" onChange={setCandidates} />`}
      >
        <div className="w-full space-y-6 py-2">
          <div className="flex flex-wrap items-start gap-8">
            <Stepper
              label="Standalone Stepper (5.0x)"
              value={stepSpeed}
              min={0.5}
              max={5.0}
              step={0.5}
              decimals={1}
              unit="x"
              onChange={setStepSpeed}
            />
            <Stepper
              label="Penalty Stepper (-999 pts)"
              value={numNeg}
              min={-999}
              max={0}
              step={5}
              unit="pts"
              onChange={setNumNeg}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
            <SliderField
              label="CANDIDATES (N)"
              value={sliderCandidates}
              min={1}
              max={60}
              step={1}
              readoutText={`${sliderCandidates} students`}
              ticks={['1', '30', '60']}
              onChange={setSliderCandidates}
            />
            <SliderField
              label="SPEED MULTIPLIER"
              value={sliderSpeed}
              min={0.5}
              max={5.0}
              step={0.5}
              decimals={1}
              unit="x"
              ticks={['0.5x', '2.5x', '5.0x']}
              onChange={setSliderSpeed}
            />
          </div>
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="range-inputs"
        title="RangeInput (Min to Max)"
        description="Two NumberFields on a wrapping row for numeric range filters such as Trust Range (0–100%)."
        badge="Filter"
        code={`<RangeInput label="Trust Range:" minValue={0} maxValue={100} unit="%" onMinChange={setMin} onMaxChange={setMax} />`}
      >
        <div className="flex flex-wrap items-center gap-4 py-2">
          <RangeInput
            label="Trust Range:"
            minValue={rangeMin}
            maxValue={rangeMax}
            min={0}
            max={100}
            unit="%"
            onMinChange={setRangeMin}
            onMaxChange={setRangeMax}
          />
          <RangeInput
            label="Score Bounds:"
            minValue={0}
            maxValue={999}
            min={0}
            max={999}
            unit="pts"
            onMinChange={() => {}}
            onMaxChange={() => {}}
          />
        </div>
      </ComponentPreview>

      <ComponentPreview
        id="kpis-badges-timers"
        title="KPIs, Rings, Count Badges & Fixed-Width Timers"
        description="Fluid-sized tabular KPIs with abbreviation fallback (12.4k) + full tooltip, 100% TrustRings, growing 99+ count badges, and non-jumping 00:59:59 countdown displays."
        badge="Display"
        code={`<StatCard label="Total Events" value={12436} />
<CountBadge count={142} className="bg-rose-600 text-white" />`}
      >
        <div className="w-full space-y-6 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Four-Digit Count"
              value={1436}
              icon={<Users className="w-4 h-4" />}
              accent="cyan"
            />
            <StatCard
              label="Abbreviated (12.4k)"
              value={12436}
              icon={<Hash className="w-4 h-4" />}
              accent="violet"
            />
            <StatCard
              label="Perfect Score"
              value={100}
              suffix="%"
              icon={<ShieldAlert className="w-4 h-4" />}
              accent="emerald"
            />
          </div>

          <div className="flex flex-wrap items-center gap-8 pt-4 border-t border-border">
            <TrustRing score={100} size="md" />
            <TrustRing score={0} size="md" />

            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">Count Badges:</span>
              <CountBadge count={0} className="bg-surface-elevated border border-border text-foreground" />
              <CountBadge count={9} className="bg-brand text-accent-foreground" />
              <CountBadge count={99} className="bg-amber-600 text-white" />
              <CountBadge count={142} className="bg-rose-600 text-white" />
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border bg-surface-elevated">
              <Clock className="w-3.5 h-3.5 text-brand shrink-0" />
              <span
                data-testid="timer-display-sample"
                className="font-mono font-bold text-sm tabular-nums whitespace-nowrap text-foreground"
              >
                00:59:59
              </span>
            </div>
          </div>
        </div>
      </ComponentPreview>
    </SectionDocPage>
  );
}

export default NumbersSection;
