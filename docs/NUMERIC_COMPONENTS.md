# Numeric Components & Display Guidelines

This document defines the canonical components, layout rules, extreme test values, and automated enforcement for all numeric inputs, steppers, counters, KPIs, and timers in ProctorIQ.

---

## 1. Which Component to Use

| Use Case | Canonical Component | Import Path | Key Features |
|---|---|---|---|
| Standalone numeric input (duration, threshold, marks, minutes) | `NumberField` | `@/components/ui/NumberField` | Auto-computed `minWidth` in `ch` (`>= 4ch`), `shrink-0`, `tabular-nums`, optional unit suffix (`x`, `%`, `min`, `pts`), `ArrowUp`/`ArrowDown` stepping, wheel disabled, clamp/validate on blur |
| Increment / decrement control (`−` value `+`) | `Stepper` *(or `QuantityStepperInput` wrapper)* | `@/components/ui/Stepper` | Built on `NumberField`, 44px touch targets, disabled at limits, hold-to-repeat, brief pulse on change (off for `prefers-reduced-motion`), `aria-live="polite"` |
| Range slider + stepper + live readout | `SliderField` | `@/components/ui/SliderField` | Single source of truth across slider, `Stepper`, and readout badge; end-aligned tick labels |
| Min / Max numeric filter (e.g. Trust Range `0–100%`) | `RangeInput` | `@/components/ui/RangeInput` | Two `NumberField`s in a wrapping flex row (`flex-wrap`), no fixed narrow input widths |
| KPI / Dashboard metric value | `StatCard` | `@/components/ui/StatCard` | Fluid `clamp(...)` font sizing, `tabular-nums whitespace-nowrap`, compact fallback (`12.4k`, `1.2M`) with full value in `title` and `aria-label` |
| Notification / tab / sidebar count pill | `CountBadge` | `@/components/ui/CountBadge` | Expands horizontally with `min-w-[18px] px-1`, `tabular-nums`, caps at `99+` |
| Countdown / recording / player time | Inline `font-mono tabular-nums whitespace-nowrap` | — | Fixed-width tabular digits prevent layout jitter during ticks |

---

## 2. Extreme Values to Test

Every numeric component and layout must render cleanly without clipping (`scrollWidth <= clientWidth`) at `1440px`, `1024px`, `768px`, and `390px` in both `dark` and `light` themes for:

- **Zero / boundary**: `0`, `1`
- **Three-digit percentages & thresholds**: `100`, `100%`
- **Three-digit scores / durations / marks**: `999`, `180 min`, `120 min`
- **Four-digit+ counts**: `1,436` (and `12.4k` compact KPI fallback)
- **Decimal multipliers**: `0.5x`, `2.5x`, `5.0x`
- **Signed penalties**: `-999 pts`, `-15 pts`
- **Long durations**: `00:59:59`, `02:30:00`
- **Capped badges**: `99+`

See `/styleguide/numbers` (`client/src/pages/styleguide/sections/NumbersSection.tsx`) for the live interactive testbed.

---

## 3. Do and Don't

### Do
- **Do** use `NumberField`, `Stepper`, `SliderField`, `RangeInput`, `StatCard`, and `CountBadge` for all numeric controls and metrics.
- **Do** place labels above or on their own wrapping row so numeric controls never squeeze or clip on narrow viewports.
- **Do** separate numeric metrics (`-15 pts`, `Trust 20%`, `(7d)`) into their own `shrink-0 font-mono tabular-nums whitespace-nowrap` badge or span when paired with a truncated text label.
- **Do** give Recharts `<BarChart>` / `<AreaChart>` enough `margin.left` (`>= 0`, never negative `-20`) and a compact `tickFormatter` (`1.2k`) for large Y-axis values.
- **Do** use `tabular-nums` on timers, table numbers, and live readouts.

### Don't
- **Don't** write raw `<input type="number">` outside the shared numeric UI components.
- **Don't** build custom `−` / `+` stepper buttons outside `Stepper`.
- **Don't** combine fixed width classes (`w-14`, `w-[60px]`, `max-w-[140px]`) with `truncate` or `overflow-hidden` on elements that display numbers.
- **Don't** place a numeric metric at the end of a single-line `truncate` string where ellipsis cuts off the number first.
- **Don't** rely on mouse wheel scrolling to change numeric inputs (wheel is disabled in `NumberField`).

---

## 4. Automated Enforcement

1. **Static Lint Guard (`scripts/check_numeric_components.mjs`)**:
   - Runs automatically as part of `npm run lint` (`client/package.json`).
   - Flags raw `<input type="number">`, custom `−`/`+` steppers, and fixed-width + `truncate`/`overflow-hidden` combinations on numeric elements outside the shared UI components.
2. **Playwright Numeric Clipping Gate (`client/e2e/numericClippingGate.spec.ts`)**:
   - Seeds extreme 3-digit values in the test database, visits all Admin, Proctor, and Student routes in `dark` and `light` themes across `1440×900`, `1024×800`, `768×900`, and `390×844`, and fails the test if any visible numeric input or numeric text element is clipped or overflows its parent.
   - Includes a negative test verifying that an injected clipped numeric element (`-999 pts` in `28px` `overflow: hidden; text-overflow: ellipsis`) is caught and fails the check.
