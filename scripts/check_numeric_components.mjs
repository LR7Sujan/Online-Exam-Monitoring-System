#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const clientSrc = path.join(rootDir, 'client', 'src');

const ALLOWED_SHARED_FILES = new Set([
  path.normalize(path.join(clientSrc, 'components', 'ui', 'NumberField.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'Stepper.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'SliderField.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'RangeInput.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'QuantityStepperInput.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'CountBadge.tsx')),
  path.normalize(path.join(clientSrc, 'components', 'ui', 'StatCard.tsx')),
]);

const FIXED_WIDTH_RE = /(?<![-\w])(?:w-(?:[1-9]\d*|0)|w-\[\d+(?:px|rem|ch)\]|max-w-\[\d+px\])\b/;
const CLIP_CLASS_RE = /\b(?:truncate|overflow-hidden)\b/;
const NUMERIC_HINT_RE =
  /(?:\b(?:score|trust|count|total|duration|remaining|seconds|minutes|hours|rank|avg|rate|latency|pts|penalty|percent|pct|badge|timer)\b|\{\s*[^}]*(?:\.length|Count|Total|Score|Trust|Rate|Percent|Minutes|Seconds|Duration|Rank|Number|toFixed)\b|%\s*<\/|\b\d+\s*(?:%|pts|min|ms|px|x)\b)/i;
const DECORATIVE_CONTAINER_RE =
  /(?:role=["']progressbar["']|style=\{\{\s*width:|Skeleton|rounded-full\s+bg-|h-[12]\b|w-full|svg\b|img\b|canvas\b|video\b)/i;

const violations = [];

function addViolation(filePath, lineNum, rule, snippet) {
  violations.push({
    file: path.relative(rootDir, filePath),
    lineNum,
    rule,
    snippet: snippet.trim().slice(0, 140),
  });
}

function scanFile(fullPath) {
  if (ALLOWED_SHARED_FILES.has(path.normalize(fullPath))) {
    return;
  }

  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prevLine = i > 0 ? lines[i - 1] : '';
    if (line.includes('numeric-lint-ignore') || prevLine.includes('numeric-lint-ignore')) {
      continue;
    }

    // 1. Flag raw <input type="number"> outside shared numeric components
    if (/<input\b/i.test(line)) {
      const inputBlock = lines.slice(i, Math.min(lines.length, i + 8)).join(' ');
      const tagEnd = inputBlock.indexOf('>');
      const tag = tagEnd >= 0 ? inputBlock.slice(0, tagEnd + 1) : inputBlock;
      if (/type\s*=\s*(?:"number"|'number'|\{\s*['"]number['"]\s*\})/i.test(tag)) {
        addViolation(
          fullPath,
          i + 1,
          'raw-number-input',
          'Use <NumberField />, <Stepper />, or <RangeInput /> instead of raw <input type="number">.'
        );
      }
    }

    // 2. Flag custom stepper patterns outside shared numeric components
    if (/<button\b/i.test(line)) {
      const windowBlock = lines.slice(i, Math.min(lines.length, i + 25)).join(' ');
      const hasMinusBtn =
        /<button\b[^>]*>[\s\S]{0,120}(?:<Minus\b|aria-label=["'][^"']*(?:decrease|decrement|minus)[^"']*["']|>\s*[-−]\s*<\/button>)/i.test(
          windowBlock
        );
      const hasPlusBtn =
        /<button\b[^>]*>[\s\S]{0,120}(?:<Plus\b|aria-label=["'][^"']*(?:increase|increment|plus)[^"']*["']|>\s*\+\s*<\/button>)/i.test(
          windowBlock
        );
      if (hasMinusBtn && hasPlusBtn) {
        // Avoid duplicate reports within the same stepper block
        const alreadyReportedNearby = violations.some(
          (v) =>
            v.file === path.relative(rootDir, fullPath) &&
            v.rule === 'custom-stepper' &&
            i + 1 - v.lineNum < 25
        );
        if (!alreadyReportedNearby) {
          addViolation(
            fullPath,
            i + 1,
            'custom-stepper',
            'Use <Stepper /> or <SliderField /> instead of custom +/- stepper buttons.'
          );
        }
      }
    }

    // 3. Flag fixed-width + truncate/overflow-hidden on elements containing numbers
    if (FIXED_WIDTH_RE.test(line) && CLIP_CLASS_RE.test(line)) {
      const elementWindow = lines.slice(i, Math.min(lines.length, i + 5)).join(' ');
      if (!DECORATIVE_CONTAINER_RE.test(elementWindow) && NUMERIC_HINT_RE.test(elementWindow)) {
        addViolation(
          fullPath,
          i + 1,
          'fixed-width-clipped-number',
          `Fixed width + truncate/overflow-hidden on numeric element: ${line.trim()}`
        );
      }
    }
  }
}

function scanDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist') {
        scanDir(fullPath);
      }
    } else if (/\.(tsx|ts)$/.test(entry.name)) {
      scanFile(fullPath);
    }
  }
}

scanDir(clientSrc);

if (violations.length > 0) {
  console.error('\n❌ NUMERIC COMPONENT LINT VIOLATIONS FOUND:');
  for (const v of violations) {
    console.error(`  - ${v.file}:${v.lineNum} [${v.rule}]: ${v.snippet}`);
  }
  process.exit(1);
} else {
  console.log('✅ Numeric component lint check passed! Zero raw number inputs, custom steppers, or clipped numeric widths found.');
  process.exit(0);
}
