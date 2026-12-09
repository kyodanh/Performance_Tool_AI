import { LoadProfileExecutorOptions } from '@/types/testOptions'
import { newSyntheticKey } from '@/utils/zod'

/** How a Start/Stop action changes the VU count: all at once, or in batches. */
interface Batching {
  mode: 'simultaneous' | 'gradual'
  /** Gradual: `stepVus` more (or fewer) every `stepEvery` (HH:MM:SS). */
  stepVus: number
  stepEvery: string
}

/**
 * One row of a LoadRunner Controller "real-world schedule", in its own terms.
 * Only an input for `scheduleToProfile` — k6 itself is driven by the resulting
 * stages, which stay editable by hand afterwards.
 */
export type ScheduleAction =
  | ({ type: 'start'; vus: number } & Batching)
  | ({ type: 'stop'; vus: number | 'all' } & Batching)
  | {
      type: 'duration'
      /** Run until every VU finished, or hold the load for `runFor`. */
      mode: 'completion' | 'runFor'
      /** HH:MM:SS. */
      runFor: string
    }

export type Schedule = ScheduleAction[]

const SIMULTANEOUS: Batching = {
  mode: 'simultaneous',
  stepVus: 1,
  stepEvery: '00:00:15',
}

export function newAction(type: ScheduleAction['type']): ScheduleAction {
  if (type === 'duration') {
    return { type, mode: 'runFor', runFor: '00:05:00' }
  }

  return type === 'start'
    ? { type, vus: 10, ...SIMULTANEOUS }
    : { type, vus: 'all', ...SIMULTANEOUS }
}

export function defaultSchedule(vus = 100): Schedule {
  return [
    { type: 'start', vus, ...SIMULTANEOUS },
    { type: 'duration', mode: 'runFor', runFor: '00:05:00' },
    { type: 'stop', vus: 'all', ...SIMULTANEOUS },
  ]
}

/** Seconds in an `HH:MM:SS` (or `MM:SS`) value; 0 for anything unparseable. */
export function parseHms(value: string): number {
  const parts = value.split(':').map(Number)

  if (parts.length === 0 || parts.length > 3 || parts.some(isNaN)) {
    return 0
  }

  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * Seconds as a k6 duration. Only the shapes `RampingStageSchema` accepts are
 * emitted, so a generated stage always passes validation.
 */
export function toK6Duration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60

  if (hours > 0) {
    if (minutes === 0 && secs === 0) {
      return `${hours}h`
    }

    return secs === 0 ? `${hours}h${minutes}m` : `${hours}h${minutes}m${secs}s`
  }

  if (minutes > 0) {
    return secs === 0 ? `${minutes}m` : `${minutes}m${secs}s`
  }

  return `${secs}s`
}

/**
 * Above this many batches a gradual start/stop becomes one linear ramp instead
 * of a staircase: each step costs two `--stage` flags, and Windows caps a
 * command line at 32K characters.
 */
// ponytail: fixed cap, emit a scenario file instead of CLI flags if long staircases must stay exact
const MAX_STEPS = 50

interface PlannedStage {
  seconds: number
  target: number
}

export interface SchedulePlan {
  stages: PlannedStage[]
  /** Per action: when it starts and how many VUs run once it is done. */
  rows: Array<{ at: number; vus: number }>
  peak: number
}

/**
 * Walks the actions the way the Controller does: a batched start puts its
 * first batch in at once and one more every `stepEvery`, so "50 Vusers: 10
 * every 00:00:15" reaches 50 at 00:01:00, not 00:01:15.
 */
export function planSchedule(schedule: Schedule): SchedulePlan {
  const stages: PlannedStage[] = []
  const rows: SchedulePlan['rows'] = []
  let current = 0
  let at = 0
  let peak = 0

  const push = (seconds: number, target: number) => {
    stages.push({ seconds, target })
    at += seconds
    current = target
    peak = Math.max(peak, target)
  }

  for (const action of schedule) {
    const startedAt = at

    if (action.type === 'duration') {
      if (action.mode === 'runFor') {
        push(parseHms(action.runFor), current)
      }
    } else {
      const sign = action.type === 'start' ? 1 : -1
      const amount =
        action.type === 'start'
          ? Math.max(0, action.vus)
          : action.vus === 'all'
            ? current
            : Math.min(current, Math.max(0, action.vus))
      const batch =
        action.mode === 'gradual' && action.stepVus > 0
          ? action.stepVus
          : amount
      const batches = amount > 0 ? Math.ceil(amount / batch) : 0
      const every = parseHms(action.stepEvery)
      const end = current + sign * amount

      if (batches > MAX_STEPS) {
        push((batches - 1) * every, end)
      } else {
        for (let index = 0; index < batches; index++) {
          if (index > 0) {
            push(every, current)
          }

          push(0, index === batches - 1 ? end : current + sign * batch)
        }
      }
    }

    rows.push({ at: startedAt, vus: current })
  }

  return { stages, rows, peak }
}

/**
 * Turns a schedule into the load profile k6 runs: one `ramping-vus` stage per
 * hold or batch, zero-length stages making the vertical edges.
 *
 * "Run until completion" has no k6 equivalent for a VU that stops on its own,
 * so a schedule using it runs one iteration per VU at its peak instead.
 */
export function scheduleToProfile(
  schedule: Schedule
): LoadProfileExecutorOptions {
  const { stages, peak } = planSchedule(schedule)

  if (
    schedule.some(
      (action) => action.type === 'duration' && action.mode === 'completion'
    )
  ) {
    return { executor: 'shared-iterations', vus: peak, iterations: peak }
  }

  return {
    executor: 'ramping-vus',
    stages: stages.map(({ seconds, target }) => ({
      key: newSyntheticKey(),
      duration: toK6Duration(seconds),
      target,
    })),
  }
}
