import { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { NumberField } from '../ui/NumberField';

export type StrictnessPreset = 'STANDARD' | 'STRICT' | 'VERY_STRICT' | 'CUSTOM';
export type LipMovementMode = 'LIP_ONLY' | 'LIP_AND_AUDIO';

export interface BehaviorThresholdsForm {
  yawDeg: number;
  pitchUpDeg: number;
  pitchDownDeg: number;
  lipApertureDelta: number;
  jawOpenDelta: number;
  consecutiveFrames: number;
}

export const STRICTNESS_PRESET_VALUES: Record<Exclude<StrictnessPreset, 'CUSTOM'>, BehaviorThresholdsForm> = {
  STANDARD: {
    yawDeg: 25,
    pitchUpDeg: 22,
    pitchDownDeg: 25,
    lipApertureDelta: 0.055,
    jawOpenDelta: 0.12,
    consecutiveFrames: 4,
  },
  STRICT: {
    yawDeg: 18,
    pitchUpDeg: 15,
    pitchDownDeg: 18,
    lipApertureDelta: 0.035,
    jawOpenDelta: 0.08,
    consecutiveFrames: 3,
  },
  VERY_STRICT: {
    yawDeg: 12,
    pitchUpDeg: 10,
    pitchDownDeg: 12,
    lipApertureDelta: 0.025,
    jawOpenDelta: 0.06,
    consecutiveFrames: 2,
  },
};

export interface StrictProctoringSettingsValue {
  strictBehaviorEnabled: boolean;
  strictnessPreset: StrictnessPreset;
  behaviorWarningBudget: number | null;
  behaviorThresholds: BehaviorThresholdsForm;
  lipMovementMode: LipMovementMode;
  liveGuidanceEnabled: boolean;
}

interface StrictProctoringSettingsPanelProps {
  value: StrictProctoringSettingsValue;
  questionCount: number;
  onChange: (next: StrictProctoringSettingsValue) => void;
  disabled?: boolean;
}

export function StrictProctoringSettingsPanel({
  value,
  questionCount,
  onChange,
  disabled = false,
}: StrictProctoringSettingsPanelProps) {
  const [showAdvanced, setShowAdvanced] = useState(value.strictnessPreset === 'CUSTOM');

  const autoBudget = Math.max(1, Math.floor(Math.max(1, questionCount) / 5));
  const effectiveBudget = value.behaviorWarningBudget ?? autoBudget;

  const updateThreshold = (key: keyof BehaviorThresholdsForm, num: number) => {
    onChange({
      ...value,
      strictnessPreset: 'CUSTOM',
      behaviorThresholds: {
        ...value.behaviorThresholds,
        [key]: num,
      },
    });
  };

  return (
    <div
      className="rounded-2xl border border-border bg-surface-elevated/60 p-4 space-y-4"
      data-testid="strict-proctoring-settings-panel"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand shrink-0" />
          <div>
            <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">
              Strict Behavior Monitoring
            </h4>
            <p className="text-[11px] text-muted-foreground">
              On-device head pose & lip movement tracking with warning budget
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold">
          <input
            type="checkbox"
            checked={value.strictBehaviorEnabled}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, strictBehaviorEnabled: e.target.checked })}
            className="rounded border-border"
          />
          <span>{value.strictBehaviorEnabled ? 'On' : 'Off'}</span>
        </label>
      </div>

      {value.strictBehaviorEnabled && (
        <div className="space-y-4 pt-2 border-t border-border">
          {/* Preset selector */}
          <div className="space-y-2">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
              Strictness Preset
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['STANDARD', 'STRICT', 'VERY_STRICT'] as const).map((presetKey) => {
                const p = STRICTNESS_PRESET_VALUES[presetKey];
                const selected = value.strictnessPreset === presetKey;
                const label =
                  presetKey === 'STANDARD' ? 'Standard' : presetKey === 'STRICT' ? 'Strict' : 'Very strict';
                return (
                  <button
                    key={presetKey}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        strictnessPreset: presetKey,
                        behaviorThresholds: { ...p },
                      })
                    }
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'border-brand bg-brand/10 text-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <div className="text-xs font-bold">{label}</div>
                    <div className="text-[10px] font-mono mt-0.5">
                      Yaw ±{p.yawDeg}° · Up {p.pitchUpDeg}° · {p.consecutiveFrames}f
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Warning budget: Auto vs Manual */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Behavior Warning Budget
              </span>
              <span className="text-xs font-mono font-semibold text-brand" data-testid="computed-budget-preview">
                {questionCount} questions: {effectiveBudget} {effectiveBudget === 1 ? 'warning' : 'warnings'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="warning-budget-mode"
                  checked={value.behaviorWarningBudget === null}
                  disabled={disabled}
                  onChange={() => onChange({ ...value, behaviorWarningBudget: null })}
                />
                <span>Automatic (questions / 5, min 1)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="warning-budget-mode"
                  checked={value.behaviorWarningBudget !== null}
                  disabled={disabled}
                  onChange={() => onChange({ ...value, behaviorWarningBudget: autoBudget })}
                />
                <span>Manual</span>
              </label>
              {value.behaviorWarningBudget !== null && (
                <NumberField
                  value={value.behaviorWarningBudget}
                  min={1}
                  max={100}
                  step={1}
                  disabled={disabled}
                  aria-label="Manual behavior warning budget"
                  onChange={(n) => onChange({ ...value, behaviorWarningBudget: Math.max(1, Math.round(n)) })}
                />
              )}
            </div>
          </div>

          {/* Lip mode & Live guidance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                Lip Movement Mode
              </label>
              <select
                value={value.lipMovementMode}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ ...value, lipMovementMode: e.target.value as LipMovementMode })
                }
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground"
              >
                <option value="LIP_ONLY">Lip movement alone</option>
                <option value="LIP_AND_AUDIO">Lip movement + audio speech</option>
              </select>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2">
              <span className="text-xs font-medium text-foreground">Live guidance indicator</span>
              <input
                type="checkbox"
                checked={value.liveGuidanceEnabled}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, liveGuidanceEnabled: e.target.checked })}
              />
            </div>
          </div>

          {/* Advanced thresholds */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline cursor-pointer"
            >
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>Advanced thresholds ({value.strictnessPreset})</span>
            </button>
            {showAdvanced && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-surface">
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Yaw (°)</label>
                  <NumberField
                    value={value.behaviorThresholds.yawDeg}
                    min={5}
                    max={45}
                    step={1}
                    disabled={disabled}
                    aria-label="Yaw threshold degrees"
                    onChange={(n) => updateThreshold('yawDeg', n)}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Pitch Up (°)</label>
                  <NumberField
                    value={value.behaviorThresholds.pitchUpDeg}
                    min={5}
                    max={45}
                    step={1}
                    disabled={disabled}
                    aria-label="Pitch up threshold degrees"
                    onChange={(n) => updateThreshold('pitchUpDeg', n)}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Pitch Down (°)</label>
                  <NumberField
                    value={value.behaviorThresholds.pitchDownDeg}
                    min={5}
                    max={45}
                    step={1}
                    disabled={disabled}
                    aria-label="Pitch down threshold degrees"
                    onChange={(n) => updateThreshold('pitchDownDeg', n)}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Lip Aperture Δ</label>
                  <NumberField
                    value={value.behaviorThresholds.lipApertureDelta}
                    min={0.01}
                    max={0.25}
                    step={0.005}
                    decimals={3}
                    disabled={disabled}
                    aria-label="Lip aperture delta"
                    onChange={(n) => updateThreshold('lipApertureDelta', n)}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Jaw Open Δ</label>
                  <NumberField
                    value={value.behaviorThresholds.jawOpenDelta}
                    min={0.02}
                    max={0.5}
                    step={0.01}
                    decimals={2}
                    disabled={disabled}
                    aria-label="Jaw open delta"
                    onChange={(n) => updateThreshold('jawOpenDelta', n)}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground block mb-1">Confirm Frames</label>
                  <NumberField
                    value={value.behaviorThresholds.consecutiveFrames}
                    min={1}
                    max={15}
                    step={1}
                    disabled={disabled}
                    aria-label="Confirmation frames"
                    onChange={(n) => updateThreshold('consecutiveFrames', Math.round(n))}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
