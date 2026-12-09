import { ipcRenderer } from 'electron'

import { createListener } from '../utils'

import { ClaudeFixEvent, ClaudeHandler } from './types'

/**
 * Starts Claude Code on the generator; progress arrives through `onEvent`.
 * `note` is what the user typed; `resume` continues the last run's session.
 */
export function fix(generatorPath: string, note = '', resume = false) {
  return ipcRenderer.invoke(
    ClaudeHandler.Fix,
    generatorPath,
    note,
    resume
  ) as Promise<void>
}

export function stop() {
  ipcRenderer.send(ClaudeHandler.Stop)
}

export function onEvent(callback: (event: ClaudeFixEvent) => void) {
  return createListener(ClaudeHandler.Event, callback)
}
