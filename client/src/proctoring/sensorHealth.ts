export type SensorState = 'active' | 'starting' | 'paused' | 'unavailable';

export interface SensorHealth {
  state: SensorState;
  reason: string;
  inferenceMs?: number;
  fps?: number;
}

export interface SessionSensorsSnapshot {
  camera: SensorHealth;
  microphone: SensorHealth;
  face: SensorHealth;
  phone: SensorHealth;
  advisoryNote?: string;
  updatedAt: string;
}

export const DETECTOR_HEARTBEAT_STALE_MS = 3000;

export function formatSensorStateLabel(state: SensorState): string {
  switch (state) {
    case 'active':
      return 'Active';
    case 'starting':
      return 'Starting';
    case 'paused':
      return 'Paused';
    case 'unavailable':
      return 'Unavailable';
  }
}

export function getSensorTooltip(name: string, health: SensorHealth): string {
  return `${name}: ${formatSensorStateLabel(health.state)} — ${health.reason}`;
}
