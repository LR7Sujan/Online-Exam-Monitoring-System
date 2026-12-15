import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIPS_DIR = path.resolve(__dirname, '../../recordings/phone-detection');

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

test.describe('Phase 5: Held-out Clip Evaluation & Condition Benchmarks', () => {
  test('evaluates WebGPU, CPU-only WASM, and 4x CPU throttle across all Phase 1 clips', async ({
    browser,
  }) => {
    test.setTimeout(180000);

    const runEval = async (opts: { forceWasm?: boolean; cpuThrottle?: number }) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      if (opts.cpuThrottle && opts.cpuThrottle > 1) {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpuThrottle });
      }
      if (opts.forceWasm) {
        await page.addInitScript(() => {
          Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
        });
      }

      await page.route('**/__test-clips/*', async (route) => {
        const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
        const filePath = path.join(CLIPS_DIR, fileName);
        await route.fulfill({ status: 200, contentType: 'video/webm', body: fs.readFileSync(filePath) });
      });

      await page.goto('/login', { waitUntil: 'networkidle' });

      const out = await page.evaluate(async () => {
        const clips = [
          'Vibrating_alert_iPhone_4.webm',
          'Smartphone_EMF_Detection.webm',
          'Gigaset_Smartphone_Production_V_Attaching_the_Label.webm',
          'neg_speaking_hands.webm',
        ];

        const worker = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
        let nextId = 1;
        const detect = (bitmap: ImageBitmap, threshold: number, enableRoiPass: boolean) =>
          new Promise<{
            detected: boolean;
            score?: number;
            box?: { width: number; height: number };
            runtime?: string;
            inferenceMs?: number;
          }>((resolve) => {
            const id = nextId++;
            const h = (e: MessageEvent) => {
              if (e.data?.id === id && e.data?.type === 'DETECT_PHONE_RESULT') {
                worker.removeEventListener('message', h);
                resolve(e.data.result);
              }
            };
            worker.addEventListener('message', h);
            worker.postMessage(
              { id, type: 'DETECT_PHONE', bitmap, threshold, highThreshold: 0.7, enableRoiPass },
              [bitmap]
            );
          });

        const perClip: Record<
          string,
          {
            runtime: string;
            tuneHits: number;
            tuneTotal: number;
            heldHits: number;
            heldTotal: number;
            minBoxPx: number;
            latencies: number[];
            maxScore: number;
          }
        > = {};

        for (const name of clips) {
          const vid = document.createElement('video');
          vid.src = `/__test-clips/${name}`;
          vid.muted = true;
          vid.playsInline = true;
          await new Promise<void>((res, rej) => {
            vid.onloadeddata = () => res();
            vid.onerror = () => rej(new Error(`Failed ${name}`));
          });

          const latencies: number[] = [];
          let tuneHits = 0;
          let tuneTotal = 0;
          let heldHits = 0;
          let heldTotal = 0;
          let minBoxPx = Infinity;
          let maxScore = 0;
          let runtime = 'unknown';

          // Sample at 0.5s steps: integer seconds -> tuning split; .5s -> held-out split
          const maxT = Math.min(20, Math.floor(vid.duration * 2) / 2);
          for (let t = 0.5; t < maxT; t += 0.5) {
            vid.currentTime = t;
            await new Promise<void>((r) => {
              vid.onseeked = () => r();
            });
            const bm = await createImageBitmap(vid);
            const res = await detect(bm, 0.4, true);
            if (res.runtime) runtime = res.runtime;
            if (typeof res.inferenceMs === 'number') latencies.push(res.inferenceMs);
            if (res.score && res.score > maxScore) maxScore = res.score;
            if (res.detected && res.box) {
              const minDim = Math.min(res.box.width, res.box.height);
              if (minDim < minBoxPx) minBoxPx = minDim;
            }
            const isTune = Math.abs(t - Math.round(t)) < 0.01;
            if (isTune) {
              tuneTotal += 1;
              if (res.detected) tuneHits += 1;
            } else {
              heldTotal += 1;
              if (res.detected) heldHits += 1;
            }
          }

          perClip[name] = {
            runtime,
            tuneHits,
            tuneTotal,
            heldHits,
            heldTotal,
            minBoxPx: Number.isFinite(minBoxPx) ? Math.round(minBoxPx) : 0,
            latencies,
            maxScore: Number(maxScore.toFixed(3)),
          };
        }

        worker.terminate();
        return perClip;
      });

      await ctx.close();
      return out;
    };

    const webgpu = await runEval({});
    const cpuWasm = await runEval({ forceWasm: true });
    const throttled4x = await runEval({ cpuThrottle: 4 });

    const summarize = (label: string, data: Awaited<ReturnType<typeof runEval>>) => {
      const rows: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(data)) {
        rows[k] = {
          runtime: v.runtime,
          tune: `${v.tuneHits}/${v.tuneTotal}`,
          heldOut: `${v.heldHits}/${v.heldTotal}`,
          maxScore: v.maxScore,
          minBoxPx: v.minBoxPx,
          p50: percentile(v.latencies, 50),
          p95: percentile(v.latencies, 95),
        };
      }
      console.log(`[Phase5:${label}]`, JSON.stringify(rows));
    };

    summarize('WebGPU', webgpu);
    summarize('WASM_CPU', cpuWasm);
    summarize('WebGPU_4xThrottle', throttled4x);

    expect(webgpu['neg_speaking_hands.webm'].heldHits).toBe(0);
    expect(cpuWasm['neg_speaking_hands.webm'].heldHits).toBe(0);
    expect(webgpu['Vibrating_alert_iPhone_4.webm'].heldHits).toBeGreaterThan(0);
  });
});
