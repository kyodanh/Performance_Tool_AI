import { Box, SegmentedControl } from '@radix-ui/themes'
import { GaugeIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

import { getControllerPath } from '@/routeMap'

import { useFiles } from './Sidebar.hooks'
import { SidebarFileList } from './SidebarFileList'
import { SidebarHeader } from './SidebarHeader'

interface ControllerTabProps {
  onCollapseSidebar: () => void
}

export function ControllerTab({ onCollapseSidebar }: ControllerTabProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [mode, setMode] = useState<'http' | 'truclient'>('http')
  const { tests, scripts } = useFiles(searchTerm)

  // HTTP: protocol-level tests (generators and scripts). TruClient: browser
  // tests, run under load with a real Chromium per VU.
  const runnable = useMemo(
    () =>
      (mode === 'http'
        ? [...tests.filter((file) => file.type === 'generator'), ...scripts]
        : tests.filter((file) => file.type === 'browser-test')
      ).sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [mode, scripts, tests]
  )

  return (
    <>
      <SidebarHeader
        icon={<GaugeIcon />}
        title="Load tests"
        onCollapseSidebar={onCollapseSidebar}
      />
      <Box px="2" pb="2">
        <SegmentedControl.Root
          size="1"
          value={mode}
          onValueChange={(value) => setMode(value as typeof mode)}
          css={{ width: '100%' }}
        >
          <SegmentedControl.Item value="http">HTTP</SegmentedControl.Item>
          <SegmentedControl.Item value="truclient">
            TruClient
          </SegmentedControl.Item>
        </SegmentedControl.Root>
      </Box>
      <SidebarFileList
        isEmpty={runnable.length === 0 && searchTerm.trim() === ''}
        files={runnable}
        searchTerm={searchTerm}
        placeholder="Search tests..."
        noFilesMessage="No tests found"
        emptyMessage={
          mode === 'http'
            ? 'HTTP tests and exported scripts you can run under load will appear here.'
            : 'Browser tests (TruClient) you can run under load will appear here.'
        }
        emptyAction={null}
        getPath={getControllerPath}
        onSearchChange={setSearchTerm}
      />
    </>
  )
}
