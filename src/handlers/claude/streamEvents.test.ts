import { describe, expect, it } from 'vitest'

import { sessionIdOf, toEvents } from './streamEvents'

const line = (value: unknown) => JSON.stringify(value)

describe('toEvents', () => {
  it('turns assistant text and tool calls into log lines', () => {
    expect(
      toEvents(
        line({
          type: 'assistant',
          message: {
            content: [
              { type: 'thinking', thinking: '' },
              { type: 'text', text: 'Login returns 401' },
              {
                type: 'tool_use',
                name: 'Bash',
                input: { command: 'run.sh x.k6g', description: 'Run 1 VU' },
              },
              {
                type: 'tool_use',
                name: 'Edit',
                input: { file_path: '/p/x.k6g' },
              },
            ],
          },
        })
      )
    ).toEqual([
      { type: 'text', text: 'Login returns 401' },
      { type: 'tool', name: 'Bash', detail: 'Run 1 VU' },
      { type: 'tool', name: 'Edit', detail: '/p/x.k6g' },
    ])
  })

  it('reads the final result', () => {
    expect(
      toEvents(
        line({
          type: 'result',
          is_error: false,
          result: 'Xong',
          total_cost_usd: 0.4,
        })
      )
    ).toEqual([{ type: 'done', ok: true, summary: 'Xong', costUsd: 0.4 }])
  })

  it('reads the session banner from the init line', () => {
    expect(
      toEvents(
        line({
          type: 'system',
          subtype: 'init',
          claude_code_version: '2.1.0',
          model: 'claude-opus-5-5',
          cwd: '/p',
          permissionMode: 'acceptEdits',
        })
      )
    ).toEqual([
      {
        type: 'init',
        version: '2.1.0',
        model: 'claude-opus-5-5',
        cwd: '/p',
        permissionMode: 'acceptEdits',
      },
    ])
  })

  it('ignores other system lines and garbage', () => {
    expect(toEvents(line({ type: 'system', subtype: 'hook' }))).toEqual([])
    expect(toEvents('not json')).toEqual([])
  })
})

describe('sessionIdOf', () => {
  it('reads the session a line belongs to', () => {
    expect(sessionIdOf(line({ type: 'result', session_id: 'abc' }))).toBe('abc')
    expect(sessionIdOf(line({ type: 'assistant' }))).toBeUndefined()
    expect(sessionIdOf('not json')).toBeUndefined()
  })
})
