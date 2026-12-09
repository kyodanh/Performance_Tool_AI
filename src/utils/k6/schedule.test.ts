import { describe, expect, it } from 'vitest'

import { RampingStageSchema } from '@/schemas/generator'

import {
  defaultSchedule,
  parseHms,
  planSchedule,
  Schedule,
  scheduleToProfile,
  toK6Duration,
} from './schedule'

describe('parseHms', () => {
  it.each([
    ['00:01:00', 60],
    ['00:00:15', 15],
    ['01:30:00', 5400],
    ['05:00', 300],
    ['nonsense', 0],
  ])('parses %s', (value, expected) => {
    expect(parseHms(value)).toBe(expected)
  })
})

describe('toK6Duration', () => {
  it.each([
    [0, '0s'],
    [45, '45s'],
    [60, '1m'],
    [90, '1m30s'],
    [3600, '1h'],
    [3660, '1h1m'],
    [3690, '1h1m30s'],
  ])('formats %i seconds', (seconds, expected) => {
    expect(toK6Duration(seconds)).toBe(expected)
  })

  it('only emits durations the stage schema accepts', () => {
    for (const seconds of [0, 1, 59, 60, 61, 3599, 3600, 3601, 86399]) {
      expect(
        RampingStageSchema.safeParse({
          target: 1,
          duration: toK6Duration(seconds),
        }).success
      ).toBe(true)
    }
  })
})

const gradual = (stepVus: number, stepEvery: string) =>
  ({ mode: 'gradual', stepVus, stepEvery }) as const
const now = { mode: 'simultaneous', stepVus: 1, stepEvery: '00:00:15' } as const
const runFor = (value: string) =>
  ({ type: 'duration', mode: 'runFor', runFor: value }) as const

describe('scheduleToProfile', () => {
  it('starts all VUs at once, holds them and stops them', () => {
    expect(scheduleToProfile(defaultSchedule(100))).toMatchObject({
      executor: 'ramping-vus',
      stages: [
        { duration: '0s', target: 100 },
        { duration: '5m', target: 100 },
        { duration: '0s', target: 0 },
      ],
    })
  })

  it('steps a gradual start like the Controller: first batch at once', () => {
    expect(
      scheduleToProfile([
        { type: 'start', vus: 25, ...gradual(10, '00:00:15') },
      ])
    ).toMatchObject({
      stages: [
        { duration: '0s', target: 10 },
        { duration: '15s', target: 10 },
        { duration: '0s', target: 20 },
        { duration: '15s', target: 20 },
        { duration: '0s', target: 25 },
      ],
    })
  })

  it('ramps linearly once a staircase gets too long for the CLI', () => {
    expect(
      scheduleToProfile([
        { type: 'start', vus: 100, ...gradual(1, '00:00:01') },
      ])
    ).toMatchObject({ stages: [{ duration: '1m39s', target: 100 }] })
  })

  it('runs one iteration per VU when running until completion', () => {
    expect(
      scheduleToProfile([
        { type: 'start', vus: 100, ...now },
        { type: 'duration', mode: 'completion', runFor: '00:05:00' },
      ])
    ).toEqual({ executor: 'shared-iterations', vus: 100, iterations: 100 })
  })
})

describe('planSchedule', () => {
  it('times a multi-step real-world schedule', () => {
    const schedule: Schedule = [
      { type: 'start', vus: 50, ...gradual(10, '00:00:15') },
      runFor('00:05:00'),
      { type: 'start', vus: 150, ...now },
      runFor('00:03:00'),
      { type: 'stop', vus: 150, ...now },
      runFor('00:05:00'),
      { type: 'stop', vus: 'all', ...now },
    ]

    const plan = planSchedule(schedule)

    expect(plan.rows).toEqual([
      { at: 0, vus: 50 },
      { at: 60, vus: 50 },
      { at: 360, vus: 200 },
      { at: 360, vus: 200 },
      { at: 540, vus: 50 },
      { at: 540, vus: 50 },
      { at: 840, vus: 0 },
    ])
    expect(plan.peak).toBe(200)
  })

  it('never stops more VUs than are running', () => {
    expect(
      planSchedule([
        { type: 'start', vus: 5, ...now },
        { type: 'stop', vus: 50, ...now },
      ]).rows.at(-1)
    ).toEqual({ at: 0, vus: 0 })
  })
})
