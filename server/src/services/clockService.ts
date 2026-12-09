import type Database from 'better-sqlite3';
import { getConfigValue, setConfigValue } from '../db/migrations.js';
import type { ClockState } from '../types/index.js';

export function getClockState(db: Database.Database): ClockState {
  return getConfigValue<ClockState>(db, 'clock_state');
}

export function setClockState(
  db: Database.Database,
  state: ClockState,
  updatedBy: string
): ClockState {
  setConfigValue(db, 'clock_state', state, updatedBy);
  return state;
}

/**
 * Returns the current simulated time (real time + offsetDays).
 * If overrideHour is set, sets the IST hour for Time Machine / compliance testing.
 */
export function getSimulatedNow(db: Database.Database): Date {
  const state = getClockState(db);
  const now = new Date();
  if (state.offsetDays) {
    now.setUTCDate(now.getUTCDate() + state.offsetDays);
  }
  return now;
}

export function getSimulatedDateStr(db: Database.Database): string {
  return getSimulatedNow(db).toISOString().slice(0, 10);
}

/**
 * Returns current hour in IST (0..23), respecting overrideHour if active.
 */
export function getSimulatedISTHour(db: Database.Database, explicitHour?: number | null): number {
  if (typeof explicitHour === 'number' && Number.isFinite(explicitHour)) {
    return ((Math.floor(explicitHour) % 24) + 24) % 24;
  }
  const state = getClockState(db);
  if (typeof state.overrideHour === 'number' && Number.isFinite(state.overrideHour)) {
    return ((Math.floor(state.overrideHour) % 24) + 24) % 24;
  }
  const now = getSimulatedNow(db);
  // IST is UTC+05:30
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).getUTCHours();
}
