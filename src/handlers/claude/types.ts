export enum ClaudeHandler {
  Fix = 'claude:fix',
  Stop = 'claude:stop',
  Event = 'claude:event',
}

export type ClaudeFixEvent =
  | { type: 'text'; text: string }
  // The session header Claude Code prints first, shown like its banner.
  | {
      type: 'init'
      version?: string
      model?: string
      cwd?: string
      permissionMode?: string
    }
  // What the user typed, echoed into the log by the dialog itself.
  | { type: 'user'; text: string }
  | { type: 'tool'; name: string; detail: string }
  | { type: 'done'; ok: boolean; summary: string; costUsd?: number }
