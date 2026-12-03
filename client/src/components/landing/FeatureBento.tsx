interface FeatureItem {
  id: string;
  title: string;
  tag: string;
  desc: string;
  detail: string;
}

const FEATURES: FeatureItem[] = [
  {
    id: 'monitoring',
    title: 'Live session monitor',
    tag: 'Realtime',
    desc: 'Stream webcam presence, tab switches, clipboard actions, and developer tools events to proctors as they happen.',
    detail: 'Polling and Pusher channels',
  },
  {
    id: 'trust-score',
    title: 'Trust score engine',
    tag: 'InnoDB triggers',
    desc: 'Students start at 100 points. Database triggers deduct configured penalties and terminate sessions below the threshold.',
    detail: 'Atomic point deduction',
  },
  {
    id: 'face-detection',
    title: 'In-browser face detection',
    tag: 'MediaPipe',
    desc: 'Detect missing faces and multiple faces directly in the browser without streaming raw detection frames for analysis.',
    detail: 'Client-side vision',
  },
  {
    id: 'audit-trail',
    title: 'Immutable audit log',
    tag: 'SQLSTATE 45000',
    desc: 'Proctoring logs cannot be deleted once written. Proctors can dismiss false alarms with full point restoration.',
    detail: 'Trigger-protected records',
  },
];

export function FeatureBento() {
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <span className="text-xs font-medium text-accent">Capabilities</span>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground mt-0.5">
            Built around exam integrity
          </h2>
        </div>
        <span className="text-xs font-mono text-muted-foreground hidden sm:inline">
          MySQL 8.0 · MediaPipe · React
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {FEATURES.map((feature) => (
          <div
            key={feature.id}
            className="p-5 rounded-2xl border border-border bg-surface flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-foreground">{feature.title}</h3>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-border bg-surface-elevated text-muted-foreground shrink-0">
                  {feature.tag}
                </span>
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground">
                {feature.desc}
              </p>
            </div>

            <div className="pt-3 border-t border-border text-xs text-muted-foreground">
              {feature.detail}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
