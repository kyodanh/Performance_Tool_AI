import { z } from 'zod'

import { syntheticKey } from '@/utils/zod'

import { LoadZoneSchema } from './loadZone'
import { ThresholdSchema } from './thresholds'

// k6 defaults to 60s, which is tight for report / export endpoints. VuGen's
// own default is higher, so match that and let the user tune it.
export const DEFAULT_HTTP_TIMEOUT = 120

export const SleepTypeSchema = z.enum(['groups', 'requests', 'iterations'])

export const FixedTimingSchema = z.object({
  type: z.literal('fixed'),
  value: z.number().nonnegative().nullable(),
})

export const RangeTimingSchema = z.object({
  type: z.literal('range'),
  value: z
    .object({
      min: z.number().nonnegative(),
      max: z.number().nonnegative(),
    })
    .refine(({ min, max }) => max > min, {
      message: 'Max must be greater than min',
      path: ['max'],
    }),
})

export const TimingSchema = z.discriminatedUnion('type', [
  FixedTimingSchema,
  RangeTimingSchema,
])

export const ThinkTimeSchema = z.object({
  sleepType: SleepTypeSchema,
  timing: TimingSchema,
  // Per-request think time, keyed by `METHOD URL`. Recording request ids are
  // regenerated on every load, so the key is derived from the request itself
  // and identical requests share an override.
  overrides: z.record(z.string(), TimingSchema).optional(),
})

/**
 * VuGen's Runtime Settings → Think Time. Applied on top of the think time set
 * above (global and per request), the way VuGen applies it on top of the
 * recorded `lr_think_time` calls.
 */
export const ThinkTimeModeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('replay') }),
  z.object({ type: z.literal('ignore') }),
  z.object({ type: z.literal('multiply'), factor: z.number().positive() }),
  // Percent of the set think time, e.g. 50-150.
  z.object({
    type: z.literal('random'),
    min: z.number().nonnegative(),
    max: z.number().positive(),
  }),
])

/** VuGen's Runtime Settings → Pacing: the wait between iterations. */
export const PacingSchema = z.discriminatedUnion('type', [
  // Start the next iteration as soon as the previous one ends.
  z.object({ type: z.literal('none') }),
  // Wait this long after the previous iteration ends.
  z.object({ type: z.literal('after'), timing: TimingSchema }),
  // Start an iteration every this long, counted from the previous start.
  z.object({ type: z.literal('every'), timing: TimingSchema }),
])

export const RuntimeSettingsSchema = z.object({
  thinkTimeMode: ThinkTimeModeSchema,
  pacing: PacingSchema,
  // VuGen's "Continue on error": off ends the iteration at the first failed
  // transaction, on runs the rest of the script anyway.
  continueOnError: z.boolean(),
})

export const DEFAULT_RUNTIME_SETTINGS: z.infer<typeof RuntimeSettingsSchema> = {
  thinkTimeMode: { type: 'replay' },
  pacing: { type: 'none' },
  continueOnError: false,
}

export const CommonOptionsSchema = z.object({
  executor: z.enum(['shared-iterations', 'ramping-vus']),
})

export const SharedIterationsOptionsSchema = CommonOptionsSchema.extend({
  executor: z.literal('shared-iterations'),
  vus: z.number().nonnegative().int().optional(),
  iterations: z.number().nonnegative().int().optional(),
})

export const RampingStageSchema = z.object({
  key: syntheticKey(),
  target: z.number().nonnegative().int(),
  duration: z
    .string()
    .regex(
      /^(\d+([hms]))$|^(\d+h)(\d+m)(\d+s)$|^(\d+h)(\d+m)$|^(\d+m)(\d+s)$/,
      {
        message: 'Must be in format 1m30s',
      }
    ),
})

export const RampingVUsOptionsSchema = CommonOptionsSchema.extend({
  executor: z.literal('ramping-vus'),
  stages: RampingStageSchema.array(),
})

export const LoadProfileExecutorOptionsSchema = z.discriminatedUnion(
  'executor',
  [SharedIterationsOptionsSchema, RampingVUsOptionsSchema]
)

export const TestOptionsSchema = z.object({
  loadProfile: LoadProfileExecutorOptionsSchema,
  thinkTime: ThinkTimeSchema,
  // Requests where every VU waits for the others before firing, keyed by
  // `requestKey` — same per-request override shape as think time.
  rendezvous: z.record(z.string(), z.literal(true)).default({}),
  // Requests repeated N times in a row per iteration, keyed by `requestKey`.
  loops: z.record(z.string(), z.number().int().min(2)).default({}),
  thresholds: z.array(ThresholdSchema).default([]),
  // Applied to every request in the generated script and to the JMeter / VuGen
  // exports. Seconds, not a k6 duration string: VuGen runtime settings and
  // JMeter sampler props both want a plain number.
  httpTimeout: z.number().positive().default(DEFAULT_HTTP_TIMEOUT),
  // Absent on generators saved before it existed — read as the defaults.
  runtime: RuntimeSettingsSchema.optional(),
  cloud: z
    .object({
      loadZones: LoadZoneSchema,
    })
    .default({ loadZones: { distribution: 'even', zones: [] } }),
})
