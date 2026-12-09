import { describe, expect, it } from 'vitest'

import { generateGroupSnippet, wrapPacing } from '@/codegen/codegen'
import { ThinkTime } from '@/types/testOptions'
import { effectiveThinkTime } from '@/utils/thinkTime'

const thinkTime: ThinkTime = {
  sleepType: 'requests',
  timing: { type: 'fixed', value: 2 },
  overrides: { 'GET /a': { type: 'range', value: { min: 1, max: 3 } } },
}

describe('effectiveThinkTime', () => {
  it('keeps the set think time when replaying', () => {
    expect(effectiveThinkTime(thinkTime)).toBe(thinkTime)
  })

  it('drops every sleep when ignored', () => {
    const result = effectiveThinkTime(thinkTime, { type: 'ignore' })

    expect(result.timing).toEqual({ type: 'fixed', value: null })
    expect(result.overrides?.['GET /a']).toEqual({ type: 'fixed', value: null })
  })

  it('multiplies global and per-request think time', () => {
    const result = effectiveThinkTime(thinkTime, {
      type: 'multiply',
      factor: 1.5,
    })

    expect(result.timing).toEqual({ type: 'fixed', value: 3 })
    expect(result.overrides?.['GET /a']).toEqual({
      type: 'range',
      value: { min: 1.5, max: 4.5 },
    })
  })

  it('turns think time into a random percentage of itself', () => {
    const result = effectiveThinkTime(thinkTime, {
      type: 'random',
      min: 50,
      max: 150,
    })

    expect(result.timing).toEqual({ type: 'range', value: { min: 1, max: 3 } })
  })
})

describe('runtime settings in the script', () => {
  it('ends the iteration after a failed transaction by default', () => {
    expect(generateGroupSnippet('Login', '', thinkTime)).toContain(
      'if (trans_failed) return;'
    )
  })

  it('carries on after a failed transaction with continue on error', () => {
    const snippet = generateGroupSnippet('Login', '', thinkTime, true)

    expect(snippet).not.toContain('return;')
    expect(snippet).toContain('trans_failed = false;')
  })

  it('leaves the iteration alone without pacing', () => {
    expect(wrapPacing('body()', { type: 'none' })).toBe('body()')
  })

  it('waits after the iteration, even one that returned early', () => {
    const code = wrapPacing('body()', {
      type: 'after',
      timing: { type: 'fixed', value: 5 },
    })

    expect(code).toMatch(/try \{\s*body\(\)\s*\} finally \{[\s\S]*sleep\(5\)/)
  })

  it('tops each iteration up to the interval', () => {
    const code = wrapPacing('body()', {
      type: 'every',
      timing: { type: 'fixed', value: 10 },
    })

    expect(code).toContain(
      'sleep(Math.max(0, 10 - (Date.now() - iterationStart) / 1000))'
    )
  })
})
