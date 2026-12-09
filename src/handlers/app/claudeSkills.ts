import { execFile } from 'child_process'
import { homedir } from 'os'
import { promisify } from 'util'

import { cp, readdir } from '@/utils/fs'
import * as path from '@/utils/path'
import { getResourcePath } from '@/utils/resources'

import { InstallClaudeSkillsResult } from './types'

const exec = promisify(execFile)

// Ports: 9223 = LoadPilot app (dev), 9224 = Chrome recorded through the proxy
const MCP_SERVERS = { 'chrome-devtools': 9223, 'chrome-recorded': 9224 }

// GUI apps on macOS don't inherit the shell PATH, so add the usual install dirs
const CLAUDE_PATH = [
  path.join(homedir(), '.local', 'bin'),
  path.join(homedir(), '.claude', 'local'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  process.env.PATH ?? '',
].join(path.delimiter)

export async function installClaudeSkills(): Promise<InstallClaudeSkillsResult> {
  const source = getResourcePath('claude-skills')
  const skillsDir = path.join(homedir(), '.claude', 'skills')
  const skills = (await readdir(source))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  await cp(source, skillsDir, { recursive: true, force: true })

  try {
    await installMcpServers()
    return { skills, skillsDir, mcpInstalled: true }
  } catch (error) {
    return {
      skills,
      skillsDir,
      mcpInstalled: false,
      mcpError: error instanceof Error ? error.message : String(error),
    }
  }
}

async function installMcpServers() {
  const env = { ...process.env, PATH: CLAUDE_PATH }

  for (const [name, port] of Object.entries(MCP_SERVERS)) {
    // `add` fails when the server already exists, so replace it
    await exec('claude', ['mcp', 'remove', '--scope', 'user', name], {
      env,
    }).catch(() => {})
    await exec(
      'claude',
      [
        'mcp',
        'add',
        '--scope',
        'user',
        name,
        '--',
        'npx',
        '-y',
        'chrome-devtools-mcp@0.21.0',
        '--browserUrl',
        `http://127.0.0.1:${port}`,
      ],
      { env }
    )
  }
}
