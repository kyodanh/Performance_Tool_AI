import { app, ipcMain, WebContents } from 'electron'
import log from 'electron-log/main'
import { ChildProcess, spawn } from 'node:child_process'
import { homedir } from 'node:os'

import { exists } from '@/utils/fs'
import * as path from '@/utils/path'

import { sessionIdOf, toEvents } from './streamEvents'
import { ClaudeFixEvent, ClaudeHandler } from './types'

// One run at a time: two agents editing the same .k6g would fight.
let current: ChildProcess | null = null
let busy = false
// The last run's session, so the user can keep talking to the same Claude.
let lastSession: { generatorPath: string; sessionId: string } | null = null

/**
 * GUI apps on macOS don't get the shell's PATH, so `claude` on its own is not
 * found; look where the installers put it first.
 */
async function findClaude() {
  const home = homedir()
  const candidates = [
    process.env.CLAUDE_PATH,
    path.join(home, '.local/bin/claude'),
    path.join(home, '.local/bin/claude.exe'),
    path.join(home, '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ]

  for (const file of candidates) {
    if (file && (await exists(file))) {
      return file
    }
  }

  return 'claude'
}

/** `<project>/Generators/x.k6g` → `<project>`, where Data/ and Scripts/ live. */
function projectDir(generatorPath: string) {
  const dir = path.dirname(generatorPath)

  return path.basename(dir) === 'Generators' ? path.dirname(dir) : dir
}

function buildPrompt(generatorPath: string, runScript: string, note: string) {
  const lines = [
    `Use the loadpilot skill and run its perf-fix loop (section 4) on ${generatorPath}.`,
    'This generator was just synced from Postman in the LoadPilot app: requests with a `postmanChange` field are the ones that changed.',
    'Rules for this run:',
    `- Run the script as: ${runScript} "${generatorPath}" (exact absolute path).`,
    '- Fix the .k6g directly (its `rules` array and `{var}` placeholders in requests). Do NOT run build.py and do NOT rebuild from spec.json: the spec is older than Postman and would undo the sync.',
    '- Keep the fields `postman`, `source`, `postmanName` and `postmanChange` as they are, and keep the file valid JSON for the app schema.',
    '- Tokens come from correlation rules (extract from the login response), never paste a token value into the script.',
    '- At most 5 rounds. Do not disable requests, loosen thresholds or drop checks to make it pass.',
    '- Finish with a short summary in Vietnamese: what failed, what you changed, the result of the last run.',
  ]

  if (note) {
    lines.push(
      '',
      'Notes from the user (they know the system, follow them where they apply):',
      note
    )
  }

  return lines.join('\n')
}

/** A follow-up in the same session: the rules above still hold. */
function buildFollowUp(note: string) {
  return [
    'The user replied in the LoadPilot app:',
    note,
    '',
    'Same rules as before: fix the .k6g directly, run it again to check, at most 5 rounds, and end with a short summary in Vietnamese.',
  ].join('\n')
}

async function run(
  sender: WebContents,
  generatorPath: string,
  note: string,
  resume: boolean
) {
  const send = (event: ClaudeFixEvent) => {
    if (!sender.isDestroyed()) {
      sender.send(ClaudeHandler.Event, event)
    }
  }

  const skillDir = path.join(homedir(), '.claude/skills/loadpilot')
  const runScript = path.join(skillDir, 'run.sh')
  const cwd = projectDir(generatorPath)
  const sessionId =
    resume && lastSession?.generatorPath === generatorPath
      ? lastSession.sessionId
      : undefined

  const child = spawn(
    await findClaude(),
    [
      ...(sessionId ? ['--resume', sessionId] : []),
      '-p',
      sessionId
        ? buildFollowUp(note)
        : buildPrompt(generatorPath, runScript, note),
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'acceptEdits',
      '--add-dir',
      skillDir,
      // ponytail: fixed allowlist; it runs only the skill's own script and
      // read-only shell tools, add more if the fix loop asks for them.
      '--allowedTools',
      'Skill',
      'Read',
      'Edit',
      'Write',
      'Glob',
      'Grep',
      `Bash(${runScript}:*)`,
      'Bash(cat:*)',
      'Bash(head:*)',
      'Bash(tail:*)',
      'Bash(grep:*)',
      'Bash(ls:*)',
    ],
    {
      cwd,
      env: {
        ...process.env,
        PATH: [
          process.env.PATH,
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
        ].join(path.delimiter),
        // run.sh uses the app's codegen from the repo; packaged apps have none.
        ...(app.isPackaged ? {} : { LOADPILOT_REPO: app.getAppPath() }),
      },
    }
  )

  current = child
  let buffer = ''
  let stderr = ''
  let finished = false

  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (chunk: string) => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const id = sessionIdOf(line)

      if (id) {
        lastSession = { generatorPath, sessionId: id }
      }
    }

    for (const event of lines.flatMap(toEvents)) {
      finished ||= event.type === 'done'
      send(event)
    }
  })

  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-2000)
  })

  child.on('error', (error) => {
    log.error('claude:fix', error)
    current = null
    busy = false
    finished = true
    send({
      type: 'done',
      ok: false,
      summary: `Could not start Claude Code (${error.message}). Install it and sign in, or set CLAUDE_PATH.`,
    })
  })

  child.on('close', (code, signal) => {
    current = null
    busy = false

    if (!finished) {
      send({
        type: 'done',
        ok: false,
        summary:
          signal !== null
            ? 'Stopped.'
            : `Claude Code exited with code ${code}. ${stderr.trim()}`,
      })
    }
  })
}

export function initialize() {
  ipcMain.handle(
    ClaudeHandler.Fix,
    async (event, generatorPath: string, note = '', resume = false) => {
      // Checked and set before any await, so a double click can't start two.
      if (busy) {
        throw new Error('Claude is already working on a script.')
      }

      busy = true

      if (
        !path.isAbsolute(generatorPath) ||
        !generatorPath.endsWith('.k6g') ||
        !(await exists(generatorPath))
      ) {
        busy = false
        throw new Error('Open a saved generator (.k6g) first.')
      }

      await run(
        event.sender,
        generatorPath,
        String(note).trim(),
        resume === true
      )
    }
  )

  ipcMain.on(ClaudeHandler.Stop, () => {
    current?.kill()
  })
}
