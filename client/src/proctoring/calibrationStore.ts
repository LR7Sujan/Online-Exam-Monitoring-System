import type { CalibrationBaseline } from './headAndLipMath';

const CALIBRATION_STORAGE_KEY = 'proctoriq:face_calibration_v1';

let inMemoryBaseline: CalibrationBaseline | null = null;

export function saveCalibrationBaseline(baseline: CalibrationBaseline): void {
  inMemoryBaseline = baseline;
  try {
    sessionStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(baseline));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCalibrationBaseline(): CalibrationBaseline | null {
  if (inMemoryBaseline) return inMemoryBaseline;
  try {
    const raw = sessionStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CalibrationBaseline;
    if (typeof parsed?.yaw === 'number' && typeof parsed?.faceSize === 'number') {
      inMemoryBaseline = parsed;
      return parsed;
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

export function clearCalibrationBaseline(): void {
  inMemoryBaseline = null;
  try {
    sessionStorage.removeItem(CALIBRATION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
