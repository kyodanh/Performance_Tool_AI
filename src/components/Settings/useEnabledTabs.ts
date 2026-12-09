import { useMemo } from 'react'

import { useFeaturesStore } from '@/store/features'
import { Feature } from '@/types/features'

import { AppearanceSettings } from './AppearanceSettings'
import { ClaudeCodeSettings } from './ClaudeCodeSettings'
import { ErrorAnalysisProviderSettings } from './ErrorAnalysisProviderSettings'
import { LogsSettings } from './LogsSettings'
import { ProxySettings } from './ProxySettings'
import { RecorderSettings } from './RecorderSettings'
import { ScriptSettings } from './ScriptSettings'
import { TelemetrySettings } from './TelemetrySettings'
import { SettingsTabValue } from './types'
import { WorkspaceSettings } from './WorkspaceSettings'

const TABS: Array<{
  label: string
  value: SettingsTabValue
  component: () => React.ReactNode
  featureToggle?: Feature
}> = [
  { label: 'Proxy', value: 'proxy', component: ProxySettings },
  { label: 'Recorder', value: 'recorder', component: RecorderSettings },
  {
    label: 'Telemetry',
    value: 'usageReport',
    component: TelemetrySettings,
  },
  {
    label: 'Appearance',
    value: 'appearance',
    component: AppearanceSettings,
  },
  {
    label: 'Script',
    value: 'script',
    component: ScriptSettings,
  },
  {
    label: 'Workspace',
    value: 'workspace',
    component: WorkspaceSettings,
  },
  {
    label: 'Logs',
    value: 'logs',
    component: LogsSettings,
  },
  {
    label: 'AI Provider',
    value: 'aiProvider',
    component: ErrorAnalysisProviderSettings,
  },
  {
    label: 'Claude Code',
    value: 'claudeCode',
    component: ClaudeCodeSettings,
  },
  // Example of a feature-toggle controlled tab
  // {
  // label: 'Dummy Feature',
  // value: 'dummyFeature',
  // component: DummyFeature,
  // featureToggle: 'dummy-feature',
  // }
]

export function useEnabledTabs() {
  const features = useFeaturesStore((state) => state.features)

  return useMemo(
    () =>
      TABS.filter((tab) => !tab.featureToggle || features[tab.featureToggle]),
    [features]
  )
}
