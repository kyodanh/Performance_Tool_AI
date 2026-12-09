import { keyframes } from '@emotion/react'
import { Dialog, VisuallyHidden } from '@radix-ui/themes'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'

import { ClaudeFixEvent } from '@/handlers/claude/types'
import { selectGeneratorData, useGeneratorStore } from '@/store/generator'

interface ClaudeFixDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type Phase = 'confirm' | 'running' | 'done'

/**
 * Hands the open generator to Claude Code's perf-fix loop: it runs one VU,
 * reads the 401/403/400s, fixes correlation rules and runs again. The script
 * is saved first and reloaded after, since Claude edits the file on disk.
 */
export function ClaudeFixDialog({ open, onOpenChange }: ClaudeFixDialogProps) {
  const { filePath } = useParams<{ filePath: string }>()
  const queryClient = useQueryClient()
  const [phase, setPhase] = useState<Phase>('confirm')
  const [events, setEvents] = useState<ClaudeFixEvent[]>([])
  // What the user tells Claude: hints before the first run, replies after.
  const [note, setNote] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const fileName = filePath?.split(/[\\/]/).pop() ?? 'generator'

  // The last one: each reply to Claude ends with its own result.
  const result = events.findLast(
    (event): event is Extract<ClaudeFixEvent, { type: 'done' }> =>
      event.type === 'done'
  )

  useEffect(() => {
    return window.studio.claude.onEvent((event) => {
      setEvents((previous) => [...previous, event])

      if (event.type === 'done') {
        setPhase('done')
        // Claude edited the file on disk: load what it wrote.
        void queryClient.invalidateQueries({ queryKey: ['file', filePath] })
      }
    })
  }, [filePath, queryClient])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [events])

  // `resume` keeps talking to the same Claude session; otherwise start fresh.
  async function handleStart(resume = false) {
    if (!filePath || (resume && note.trim() === '')) {
      return
    }

    const text = note.trim()
    const echo: ClaudeFixEvent[] = text ? [{ type: 'user', text }] : []

    setEvents((previous) => (resume ? [...previous, ...echo] : echo))
    setNote('')
    setPhase('running')

    try {
      await window.studio.generator.saveGenerator(
        selectGeneratorData(useGeneratorStore.getState()),
        filePath
      )
      await window.studio.claude.fix(filePath, text, resume)
    } catch (error) {
      setEvents((previous) => [
        ...previous,
        {
          type: 'done',
          ok: false,
          summary: error instanceof Error ? error.message : String(error),
        },
      ])
      setPhase('done')
    }
  }

  function handleNoteKeyDown(event: React.KeyboardEvent) {
    // Like the Claude Code prompt: Enter sends, Shift+Enter makes a new line.
    if (event.key !== 'Enter' || event.shiftKey || phase === 'running') {
      return
    }

    event.preventDefault()
    void handleStart(phase === 'done')
  }

  function handleOpenChange(next: boolean) {
    // Closing mid-run would leave Claude editing a file nobody reloads.
    if (phase !== 'running') {
      onOpenChange(next)
    }
  }

  const banner = events.find(
    (event): event is Extract<ClaudeFixEvent, { type: 'init' }> =>
      event.type === 'init'
  )

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Content
        maxWidth="900px"
        css={{
          padding: 0,
          overflow: 'hidden',
          background: term.bg,
          color: term.fg,
          fontFamily: 'var(--code-font-family)',
          fontSize: 13,
          lineHeight: 1.55,
          border: `1px solid ${term.border}`,
        }}
      >
        <div
          css={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            background: term.bar,
            borderBottom: `1px solid ${term.border}`,
          }}
        >
          <Dot
            color="#ff5f57"
            label="Close"
            onClick={() => handleOpenChange(false)}
          />
          <Dot color="#febc2e" />
          <Dot color="#28c840" />
          <Dialog.Title
            size="2"
            mb="0"
            ml="2"
            css={{ color: term.dim, fontFamily: 'inherit', fontWeight: 600 }}
          >
            {fileName} — <span css={{ color: term.orange }}>✻</span> Claude Code
            — fix 1 VU
          </Dialog.Title>
        </div>

        <VisuallyHidden>
          <Dialog.Description>
            Claude Code runs the script with 1 VU, fixes tokens and correlation,
            and runs again. Type to guide it.
          </Dialog.Description>
        </VisuallyHidden>

        <div css={{ height: 440, overflowY: 'auto', padding: '16px 18px' }}>
          <Banner init={banner} />

          {phase === 'confirm' && (
            <div css={{ color: term.yellow, marginTop: 12 }}>
              ⚠ The script is saved first. Requests hit the real server, and
              requests, responses and test tokens are sent to Anthropic. Runs 1
              VU, fixes 401/403/400 and correlation, at most 5 rounds. Tokens
              come from correlation rules, never pasted values.
              <div css={{ color: term.dim, marginTop: 8 }}>
                Tell Claude what you know about the system below, or just press
                Enter to start.
              </div>
            </div>
          )}

          <div
            css={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              marginTop: 12,
            }}
          >
            {events.map((event, index) => (
              <LogLine key={index} event={event} />
            ))}
            {phase === 'running' && (
              <div css={{ color: term.orange }}>
                <span css={{ animation: `${pulse} 1.2s ease-in-out infinite` }}>
                  ✻
                </span>{' '}
                Working… <span css={{ color: term.dim }}>(esc to stop)</span>
              </div>
            )}
          </div>
          <div ref={bottomRef} />
        </div>

        <div css={{ padding: '0 18px 12px' }}>
          <div
            css={{
              display: 'flex',
              gap: 10,
              padding: '10px 0',
              borderTop: `1px solid ${term.rule}`,
              borderBottom: `1px solid ${term.rule}`,
            }}
          >
            <span css={{ color: term.fg }}>❯</span>
            <textarea
              autoFocus
              rows={2}
              value={note}
              disabled={phase === 'running'}
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && phase === 'running') {
                  window.studio.claude.stop()
                }
                handleNoteKeyDown(event)
              }}
              placeholder={
                phase === 'confirm'
                  ? 'Notes for Claude (optional), e.g. "token is in body.token of POST /users/login"'
                  : phase === 'running'
                    ? 'Claude is working…'
                    : 'Reply to Claude: what is still wrong, or what to change'
              }
              css={{
                flex: 1,
                resize: 'none',
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: term.fg,
                font: 'inherit',
                '&::placeholder': { color: term.dim },
              }}
            />
          </div>

          <div
            css={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              paddingTop: 8,
              color: term.dim,
            }}
          >
            <span css={{ color: term.yellow }}>⏵⏵ accept edits on</span>
            <span>
              {phase === 'running'
                ? 'esc to stop'
                : phase === 'confirm'
                  ? 'enter to start'
                  : 'enter to reply · shift+enter new line'}
            </span>
            {result?.costUsd !== undefined && (
              <span>${result.costUsd.toFixed(2)}</span>
            )}
            <span css={{ flex: 1 }} />
            {phase === 'running' && (
              <TermButton onClick={() => window.studio.claude.stop()}>
                stop
              </TermButton>
            )}
            {phase === 'done' && (
              <TermButton onClick={() => handleStart()}>start over</TermButton>
            )}
            {phase !== 'running' && (
              <TermButton onClick={() => handleOpenChange(false)}>
                close
              </TermButton>
            )}
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}

// A terminal is dark whatever the app theme is, so these are fixed colors.
const term = {
  bg: '#1f2430',
  bar: '#2a2f3a',
  border: '#3a404c',
  rule: '#4a5060',
  fg: '#e6e6e6',
  dim: '#8b93a1',
  orange: '#d97757',
  yellow: '#e5c07b',
  green: '#98c379',
  red: '#e06c75',
}

const pulse = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
`

function Dot({
  color,
  label,
  onClick,
}: {
  color: string
  label?: string
  onClick?: () => void
}) {
  const style = {
    width: 12,
    height: 12,
    borderRadius: '50%',
    background: color,
    border: 'none',
    padding: 0,
  }

  return onClick ? (
    <button aria-label={label} onClick={onClick} css={style} />
  ) : (
    <span css={style} />
  )
}

function TermButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      css={{
        background: 'transparent',
        border: `1px solid ${term.rule}`,
        borderRadius: 4,
        color: term.fg,
        font: 'inherit',
        padding: '1px 8px',
        cursor: 'pointer',
        '&:hover': { borderColor: term.orange, color: term.orange },
      }}
    >
      {children}
    </button>
  )
}

function Banner({
  init,
}: {
  init?: Extract<ClaudeFixEvent, { type: 'init' }>
}) {
  return (
    <div css={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <span css={{ color: term.orange, fontSize: 40, lineHeight: 1 }}>✻</span>
      <div>
        <div>
          <b>Claude Code</b>
          {init?.version && (
            <span css={{ color: term.dim }}> v{init.version}</span>
          )}
        </div>
        <div css={{ color: term.dim }}>
          {init
            ? [init.model, init.permissionMode].filter(Boolean).join(' · ')
            : 'not started'}
        </div>
        {init?.cwd && <div css={{ color: term.dim }}>{init.cwd}</div>}
      </div>
    </div>
  )
}

function LogLine({ event }: { event: ClaudeFixEvent }) {
  const block = {
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-word' as const,
  }

  switch (event.type) {
    case 'init':
      // Shown once as the banner at the top.
      return null

    case 'user':
      return (
        <div
          css={{
            ...block,
            color: term.fg,
            background: '#2c3240',
            padding: '4px 8px',
            borderRadius: 4,
          }}
        >
          <span css={{ color: term.dim }}>❯ </span>
          {event.text}
        </div>
      )

    case 'tool':
      return (
        <div css={block}>
          <span css={{ color: term.green }}>⏺ </span>
          <b>{event.name}</b>
          <span css={{ color: term.dim }}>({event.detail})</span>
        </div>
      )

    case 'text':
      return (
        <div css={block}>
          <span>⏺ </span>
          {event.text}
        </div>
      )

    case 'done':
      return (
        <div
          css={{
            ...block,
            borderLeft: `2px solid ${event.ok ? term.green : term.red}`,
            paddingLeft: 10,
          }}
        >
          <div css={{ color: event.ok ? term.green : term.red }}>
            ✻ {event.ok ? 'Done · script reloaded' : 'Stopped with errors'}
          </div>
          {event.summary}
        </div>
      )
  }
}
