export enum AppHandler {
  Close = 'app:close',
  ChangeRoute = 'app:change-route',
  Navigate = 'app:navigate',
  TrackEvent = 'app:track-event',
  SystemMetrics = 'app:system-metrics',
  InstallClaudeSkills = 'app:install-claude-skills',
}

export interface InstallClaudeSkillsResult {
  skills: string[]
  skillsDir: string
  mcpInstalled: boolean
  mcpError?: string
}
