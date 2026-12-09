import { Button, Callout, Code, Flex, Heading, Text } from '@radix-ui/themes'
import { CheckCircleIcon, AlertTriangleIcon } from 'lucide-react'
import { useState } from 'react'

import { InstallClaudeSkillsResult } from '@/handlers/app/types'

import { SettingsSection } from './SettingsSection'

const MANUAL_MCP_COMMAND =
  'claude mcp add --scope user chrome-recorded -- npx -y chrome-devtools-mcp@0.21.0 --browserUrl http://127.0.0.1:9224'

export function ClaudeCodeSettings() {
  const [isInstalling, setIsInstalling] = useState(false)
  const [result, setResult] = useState<InstallClaudeSkillsResult>()
  const [error, setError] = useState<string>()

  const handleInstallClick = async () => {
    setIsInstalling(true)
    setError(undefined)
    setResult(undefined)

    try {
      setResult(await window.studio.app.installClaudeSkills())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsInstalling(false)
    }
  }

  return (
    <SettingsSection>
      <Flex direction="column" gap="4">
        <Flex justify="between" align="center" gap="4">
          <Text size="2" color="gray">
            Nạp skill <Code>/loadpilot</Code> (kèm api-sheet-to-perf,
            record-flow, perfgen) và MCP Chrome vào Claude Code trên máy này.
          </Text>
          <Button
            type="button"
            loading={isInstalling}
            onClick={handleInstallClick}
          >
            Nạp skill
          </Button>
        </Flex>

        {result && (
          <Callout.Root
            size="1"
            color={result.mcpInstalled ? 'green' : 'amber'}
          >
            <Callout.Icon>
              {result.mcpInstalled ? (
                <CheckCircleIcon />
              ) : (
                <AlertTriangleIcon />
              )}
            </Callout.Icon>
            <Callout.Text>
              Đã chép {result.skills.join(', ')} vào{' '}
              <Code>{result.skillsDir}</Code>.{' '}
              {result.mcpInstalled
                ? 'Đã thêm MCP chrome-devtools và chrome-recorded.'
                : `Chưa thêm được MCP (${result.mcpError}). Cài Claude Code rồi bấm lại, hoặc chạy lệnh ở bước 2 bên dưới.`}
            </Callout.Text>
          </Callout.Root>
        )}

        {error && (
          <Callout.Root size="1" color="red">
            <Callout.Icon>
              <AlertTriangleIcon />
            </Callout.Icon>
            <Callout.Text>Nạp skill thất bại: {error}</Callout.Text>
          </Callout.Root>
        )}

        <Flex direction="column" gap="2">
          <Heading size="3">Hướng dẫn</Heading>
          <Text size="2">
            1. Cài Claude Code:{' '}
            <Code>npm install -g @anthropic-ai/claude-code</Code> rồi chạy{' '}
            <Code>claude</Code> một lần để đăng nhập.
          </Text>
          <Text size="2">
            2. Bấm <Text weight="bold">Nạp skill</Text>. Nếu báo chưa thêm được
            MCP, chạy tay: <Code>{MANUAL_MCP_COMMAND}</Code>
          </Text>
          <Text size="2">
            3. Mở lại Claude Code (terminal hoặc VS Code), gõ{' '}
            <Code>/loadpilot</Code> kèm đầu vào: file Excel yêu cầu hiệu năng,
            collection Postman <Code>.json</Code>, hoặc URL web.
          </Text>
          <Text size="2">
            4. Kết quả là project LoadPilot trong{' '}
            <Code>~/Documents/&lt;Project&gt;</Code>. Mở thư mục đó trong app
            (Workspace) để xem generator <Code>.k6g</Code>.
          </Text>
          <Text size="2" color="gray">
            Cần có: python3 + openpyxl (đọc Excel), Google Chrome (record web).
            Vòng perf-fix tự chạy k6 hiện cần repo mã nguồn LoadPilot (đặt biến{' '}
            <Code>LOADPILOT_REPO</Code>).
          </Text>
        </Flex>
      </Flex>
    </SettingsSection>
  )
}
