import { ProxyData } from '@/types'
import {
  FixedTiming,
  ThinkTime,
  ThinkTimeMode,
  Timing,
} from '@/types/testOptions'

export const createFixedTiming = (value = 1): FixedTiming => ({
  type: 'fixed',
  value,
})

export const createRangeTiming = (min = 1, max = 3): Timing => ({
  type: 'range',
  value: { min, max },
})

/**
 * Requests carry a fresh id on every recording load, so per-request overrides
 * (think time, rendezvous) are keyed by what stays the same. Identical requests
 * share one override.
 */
export function requestKey({ request }: Pick<ProxyData, 'request'>): string {
  return `${request.method} ${request.url}`
}

/**
 * The think time to wait after a single request: its own override when set,
 * otherwise the global one.
 *
 * Only ever returns something in `requests` mode. A sleep between requests is
 * emitted inside the `group()` the request belongs to, so in `groups` or
 * `iterations` mode it would land in the middle of a transaction and k6 would
 * count it into `group_duration` — the transaction would report the wait as
 * response time, which is not what a controller reports and not what the user
 * asked for by placing think time outside the group.
 */
export function resolveThinkTime(
  thinkTime: ThinkTime,
  data: Pick<ProxyData, 'request'>
): Timing | null {
  if (thinkTime.sleepType !== 'requests') {
    return null
  }

  return thinkTime.overrides?.[requestKey(data)] ?? thinkTime.timing
}

/** Short label for the request row, e.g. `1s` or `1-3s`. */
export function formatTiming(timing: Timing): string {
  return timing.type === 'fixed'
    ? `${timing.value ?? 0}s`
    : `${timing.value.min}-${timing.value.max}s`
}

/**
 * Key used to remove a single recorded request. A recording usually repeats
 * identical requests, so `requestKey` alone would remove every twin along with
 * the row the user clicked. The occurrence index is stable across recording
 * reloads, unlike the request id.
 */
export function exclusionKeys(
  requests: Pick<ProxyData, 'request'>[]
): string[] {
  const seen = new Map<string, number>()

  return requests.map((request) => {
    const key = requestKey(request)
    const occurrence = seen.get(key) ?? 0

    seen.set(key, occurrence + 1)

    return `${key}#${occurrence}`
  })
}

/** The `exclusionKeys` entry for one recorded request, by id. */
export function exclusionKeyById(
  requests: ProxyData[],
  id: string
): string | null {
  const index = requests.findIndex((request) => request.id === id)

  if (index === -1) {
    return null
  }

  const key = requestKey(requests[index]!)
  const occurrence = requests
    .slice(0, index)
    .filter((request) => requestKey(request) === key).length

  return `${key}#${occurrence}`
}

/**
 * The stored edit for one recorded request. Edits are keyed by occurrence, the
 * same as exclusions: a recording repeats the same method and URL - a GraphQL
 * endpoint is nothing but repeats - so a shared key would show one row's body
 * on every twin. Generators saved before that hold a bare `requestKey`, which
 * is honoured for the first occurrence only, so an old edit is kept without
 * leaking onto the rest.
 */
export function findRequestOverride<T>(
  overrides: Record<string, T>,
  request: Pick<ProxyData, 'request'>,
  occurrenceKey: string
): T | undefined {
  return (
    overrides[occurrenceKey] ??
    (occurrenceKey.endsWith('#0') ? overrides[requestKey(request)] : undefined)
  )
}

/**
 * One think time with VuGen's runtime-settings mode applied: ignored (a null
 * fixed timing, which emits no sleep), multiplied, or turned into a random
 * percentage of itself.
 */
function applyMode(timing: Timing, mode: ThinkTimeMode): Timing {
  const scale = (factor: number) => (value: number) =>
    Math.round(value * factor * 1000) / 1000

  switch (mode.type) {
    case 'replay':
      return timing
    case 'ignore':
      return { type: 'fixed', value: null }
    case 'multiply': {
      const by = scale(mode.factor)

      return timing.type === 'fixed'
        ? {
            type: 'fixed',
            value: timing.value === null ? null : by(timing.value),
          }
        : {
            type: 'range',
            value: { min: by(timing.value.min), max: by(timing.value.max) },
          }
    }
    case 'random': {
      const low = scale(mode.min / 100)
      const high = scale(mode.max / 100)
      const [min, max] =
        timing.type === 'fixed'
          ? [timing.value ?? 0, timing.value ?? 0]
          : [timing.value.min, timing.value.max]

      return { type: 'range', value: { min: low(min), max: high(max) } }
    }
  }
}

/**
 * The think time the script and the exports actually emit — the one the user
 * set, global and per request, run through the runtime-settings mode.
 */
export function effectiveThinkTime(
  thinkTime: ThinkTime,
  mode: ThinkTimeMode = { type: 'replay' }
): ThinkTime {
  if (mode.type === 'replay') {
    return thinkTime
  }

  return {
    ...thinkTime,
    timing: applyMode(thinkTime.timing, mode),
    overrides:
      thinkTime.overrides &&
      Object.fromEntries(
        Object.entries(thinkTime.overrides).map(([key, timing]) => [
          key,
          applyMode(timing, mode),
        ])
      ),
  }
}
