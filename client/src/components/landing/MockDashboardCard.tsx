import { CheckCircle2, AlertTriangle, ShieldAlert } from 'lucide-react';

interface SampleEvent {
  id: string;
  code: string;
  label: string;
  candidate: string;
  penalty: string;
  type: 'clean' | 'warning' | 'critical';
  time: string;
}

const SAMPLE_EVENTS: SampleEvent[] = [
  {
    id: 'e1',
    code: 'FACE_OK',
    label: 'Single face verified in camera frame',
    candidate: 'Candidate #1042',
    penalty: '0 pts',
    type: 'clean',
    time: '00:12:04',
  },
  {
    id: 'e2',
    code: 'TAB_SWITCH',
    label: 'Browser tab focus lost',
    candidate: 'Candidate #1042',
    penalty: '-15 pts',
    type: 'warning',
    time: '00:14:22',
  },
  {
    id: 'e3',
    code: 'NO_FACE',
    label: 'No face in frame for 5 seconds',
    candidate: 'Candidate #1042',
    penalty: '-20 pts',
    type: 'critical',
    time: '00:16:09',
  },
];

export function MockDashboardCard() {
  return (
    <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 select-none w-full space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <span className="text-xs font-semibold text-foreground">
            Live Monitor Preview
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium border border-border bg-surface-elevated text-muted-foreground">
          Sample data
        </span>
      </div>

      {/* Key result figure + session summary */}
      <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-border">
        <div>
          <div className="text-xs text-muted-foreground">Candidate trust score</div>
          <div className="text-3xl font-bold font-mono text-foreground tracking-tight mt-0.5">
            65 <span className="text-sm font-normal text-muted-foreground">/ 100</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Threshold</div>
          <div className="text-sm font-mono font-semibold text-foreground mt-0.5">50 min</div>
        </div>
      </div>

      {/* Sample violation timeline */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">Session event log</div>
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-elevated/40">
          {SAMPLE_EVENTS.map((ev) => (
            <li key={ev.id} className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                {ev.type === 'clean' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : ev.type === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-foreground truncate">{ev.label}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {ev.code} · {ev.time}
                  </div>
                </div>
              </div>
              <span
                className={`font-mono text-xs font-semibold shrink-0 ${
                  ev.type === 'clean' ? 'text-emerald-500' : 'text-rose-500'
                }`}
              >
                {ev.penalty}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
