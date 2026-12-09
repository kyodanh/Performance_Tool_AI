import { ClaudeFixEvent } from './types'

/** One line of `claude -p --output-format stream-json` → what the dialog shows. */
export function toEvents(line: string): ClaudeFixEvent[] {
  let message: unknown

  try {
    message = JSON.parse(line)
  } catch {
    return []
  }

  if (typeof message !== 'object' || message === null) {
    return []
  }

  const data = message as {
    type?: string
    message?: { content?: Array<Record<string, unknown>> }
    is_error?: boolean
    result?: string
    total_cost_usd?: number
    subtype?: string
    claude_code_version?: string
    model?: string
    cwd?: string
    permissionMode?: string
  }

  if (data.type === 'system' && data.subtype === 'init') {
    return [
      {
        type: 'init',
        version: data.claude_code_version,
        model: data.model,
        cwd: data.cwd,
        permissionMode: data.permissionMode,
      },
    ]
  }

  if (data.type === 'result') {
    return [
      {
        type: 'done',
        ok: data.is_error !== true,
        summary: data.result ?? '',
        costUsd: data.total_cost_usd,
      },
    ]
  }

  if (data.type !== 'assistant') {
    return []
  }

  return (data.message?.content ?? []).flatMap((part): ClaudeFixEvent[] => {
    if (part.type === 'text' && typeof part.text === 'string') {
      return [{ type: 'text', text: part.text }]
    }

    if (part.type === 'tool_use' && typeof part.name === 'string') {
      const input = (part.input ?? {}) as Record<string, unknown>
      const detail =
        [input.description, input.command, input.file_path].find(
          (value): value is string => typeof value === 'string'
        ) ?? ''

      return [{ type: 'tool', name: part.name, detail: detail.slice(0, 200) }]
    }

    return []
  })
}

/** The session a stream-json line belongs to, so a follow-up can `--resume` it. */
export function sessionIdOf(line: string): string | undefined {
  try {
    const data: unknown = JSON.parse(line)

    if (typeof data === 'object' && data !== null && 'session_id' in data) {
      return typeof data.session_id === 'string' ? data.session_id : undefined
    }
  } catch {
    // Not JSON: no session on this line.
  }

  return undefined
}
