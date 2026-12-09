import { css } from '@emotion/react'
import {
  Button,
  Card,
  Flex,
  IconButton,
  RadioGroup,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react'
import { useState } from 'react'

import { LoadProfileExecutorOptions } from '@/types/testOptions'
import {
  defaultSchedule,
  newAction,
  planSchedule,
  Schedule,
  ScheduleAction,
  scheduleToProfile,
} from '@/utils/k6/schedule'

import { formatDuration } from './format'

interface ScheduleBuilderProps {
  /** Peak VUs the run currently schedules, so the form opens on the truth. */
  vus: number
  onChange: (profile: LoadProfileExecutorOptions) => void
  disabled?: boolean
}

/** The all-caps card heading a controller labels its panels with. */
export function PanelTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text
      size="1"
      color="gray"
      weight="medium"
      css={css`
        text-transform: uppercase;
        letter-spacing: 0.08em;
      `}
    >
      {children}
    </Text>
  )
}

const ACTION_LABELS: Record<ScheduleAction['type'], string> = {
  start: 'Start Vusers',
  duration: 'Duration',
  stop: 'Stop Vusers',
}

/** The Properties column, worded the way the Controller words it. */
function describeAction(action: ScheduleAction) {
  if (action.type === 'duration') {
    return action.mode === 'completion'
      ? 'Run until completion'
      : `Run for ${action.runFor} (HH:MM:SS)`
  }

  const verb = action.type === 'start' ? 'Start' : 'Stop'
  const count = action.vus === 'all' ? 'all' : action.vus

  return action.mode === 'simultaneous'
    ? `${verb} ${count} Vusers simultaneously`
    : `${verb} ${count} Vusers: ${action.stepVus} every ${action.stepEvery} (HH:MM:SS)`
}

/**
 * A LoadRunner Controller "real-world schedule": an ordered list of Start /
 * Duration / Stop actions. It only writes the load profile below — that stays
 * the source of truth for the run and can be edited by hand afterwards.
 */
export function ScheduleBuilder({
  vus,
  onChange,
  disabled,
}: ScheduleBuilderProps) {
  // Seeded from the run's own peak rather than a fixed default: this field is
  // what the generator shares are divided from, so showing a number the run is
  // not going to use makes the share column look wrong.
  const [schedule, setSchedule] = useState<Schedule>(() =>
    defaultSchedule(vus > 0 ? vus : 100)
  )
  const [selected, setSelected] = useState(1)
  const [touched, setTouched] = useState(false)

  const { rows } = planSchedule(schedule)
  const current = schedule[selected]

  // Emits on edit rather than from an effect, so the profile the test already
  // declares survives until the user actually touches this form — and once
  // they do, what the form says is what runs. No Apply step to forget.
  const commit = (next: Schedule, nextSelected = selected) => {
    setSchedule(next)
    setTouched(true)
    setSelected(Math.min(nextSelected, next.length - 1))
    onChange(scheduleToProfile(next))
  }

  const handleReplace = (action: ScheduleAction) =>
    commit(schedule.map((item, index) => (index === selected ? action : item)))

  const handleAdd = (type: ScheduleAction['type']) => {
    const next = [...schedule]
    next.splice(selected + 1, 0, newAction(type))
    commit(next, selected + 1)
  }

  const handleMove = (offset: -1 | 1) => {
    const target = selected + offset
    const next = [...schedule]
    const [item] = next.splice(selected, 1)

    if (item === undefined || target < 0 || target > schedule.length - 1) {
      return
    }

    next.splice(target, 0, item)
    commit(next, target)
  }

  const handleDelete = () =>
    commit(schedule.filter((_, index) => index !== selected))

  return (
    <Card size="2">
      <Flex direction="column" gap="3">
        <Flex justify="between" align="center" gap="2" wrap="wrap">
          <PanelTitle>Global schedule</PanelTitle>
          <Flex gap="1">
            <IconButton
              size="1"
              variant="ghost"
              aria-label="Move up"
              disabled={disabled || selected <= 0}
              onClick={() => handleMove(-1)}
            >
              <ArrowUpIcon size={14} />
            </IconButton>
            <IconButton
              size="1"
              variant="ghost"
              aria-label="Move down"
              disabled={disabled || selected >= schedule.length - 1}
              onClick={() => handleMove(1)}
            >
              <ArrowDownIcon size={14} />
            </IconButton>
            <IconButton
              size="1"
              variant="ghost"
              color="red"
              aria-label="Delete action"
              disabled={disabled || current === undefined}
              onClick={handleDelete}
            >
              <XIcon size={14} />
            </IconButton>
          </Flex>
        </Flex>

        <Table.Root size="1" variant="surface">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>At</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Action</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Properties</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell justify="end">
                Vusers
              </Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            <Table.Row>
              <Table.Cell>
                <Text color="gray">{formatDuration(0)}</Text>
              </Table.Cell>
              <Table.Cell>
                <Text color="gray">Initialize</Text>
              </Table.Cell>
              <Table.Cell colSpan={2}>
                {/* k6 creates every VU before the run starts. */}
                <Text color="gray">Initialize all Vusers simultaneously</Text>
              </Table.Cell>
            </Table.Row>
            {schedule.map((action, index) => (
              <Table.Row
                key={index}
                onClick={() => setSelected(index)}
                aria-selected={index === selected}
                css={css`
                  cursor: pointer;
                  background: ${index === selected
                    ? 'var(--accent-a4)'
                    : 'transparent'};
                `}
              >
                <Table.Cell>{formatDuration(rows[index]?.at ?? 0)}</Table.Cell>
                <Table.Cell>
                  <Text weight="medium">{ACTION_LABELS[action.type]}</Text>
                </Table.Cell>
                <Table.Cell>{describeAction(action)}</Table.Cell>
                <Table.Cell justify="end">{rows[index]?.vus}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>

        {!touched && (
          <Text size="1" color="gray">
            Not applied yet: the run uses the test&apos;s own load profile, as
            graphed below. Edit any action to run this schedule instead.
          </Text>
        )}

        <Flex gap="2" wrap="wrap">
          {(['start', 'duration', 'stop'] as const).map((type) => (
            <Button
              key={type}
              size="1"
              variant="soft"
              disabled={disabled}
              onClick={() => handleAdd(type)}
            >
              <PlusIcon size={12} /> {ACTION_LABELS[type]}
            </Button>
          ))}
        </Flex>

        {current !== undefined && (
          <ActionEditor
            action={current}
            disabled={disabled}
            onChange={handleReplace}
          />
        )}
      </Flex>
    </Card>
  )
}

const HMS_WIDTH = css`
  width: 84px;
`
const COUNT_WIDTH = css`
  width: 60px;
`

/** The Controller's "Edit Action" dialog, inline under the table. */
function ActionEditor({
  action,
  disabled,
  onChange,
}: {
  action: ScheduleAction
  disabled?: boolean
  onChange: (action: ScheduleAction) => void
}) {
  if (action.type === 'duration') {
    return (
      <Flex direction="column" gap="2">
        <PanelTitle>Edit: Duration</PanelTitle>
        <RadioGroup.Root
          size="1"
          value={action.mode}
          disabled={disabled}
          onValueChange={(mode) =>
            onChange({ ...action, mode: mode as typeof action.mode })
          }
        >
          <RadioGroup.Item value="completion">
            Run until completion
          </RadioGroup.Item>
          <Flex gap="2" align="center" mt="1" wrap="wrap">
            <RadioGroup.Item value="runFor" />
            <Text size="2">Run for</Text>
            <TextField.Root
              size="1"
              value={action.runFor}
              disabled={disabled || action.mode !== 'runFor'}
              onChange={(event) =>
                onChange({ ...action, runFor: event.target.value })
              }
              css={HMS_WIDTH}
            />
            <Text size="1" color="gray">
              (HH:MM:SS)
            </Text>
          </Flex>
        </RadioGroup.Root>
      </Flex>
    )
  }

  const verb = action.type === 'start' ? 'Start' : 'Stop'

  return (
    <Flex direction="column" gap="2">
      <PanelTitle>Edit: {ACTION_LABELS[action.type]}</PanelTitle>
      <Flex gap="2" align="center" wrap="wrap">
        <Text size="2">{verb}</Text>
        {action.type === 'stop' && (
          <RadioGroup.Root
            size="1"
            value={action.vus === 'all' ? 'all' : 'some'}
            disabled={disabled}
            onValueChange={(value) =>
              onChange({ ...action, vus: value === 'all' ? 'all' : 10 })
            }
          >
            <Flex gap="3">
              <RadioGroup.Item value="all">All</RadioGroup.Item>
              <RadioGroup.Item value="some">Some</RadioGroup.Item>
            </Flex>
          </RadioGroup.Root>
        )}
        {action.vus !== 'all' && (
          <TextField.Root
            type="number"
            min="1"
            size="1"
            value={String(action.vus)}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...action, vus: Number(event.target.value) })
            }
            css={COUNT_WIDTH}
          />
        )}
        <Text size="1" color="gray">
          Vusers
        </Text>
      </Flex>
      <RadioGroup.Root
        size="1"
        value={action.mode}
        disabled={disabled}
        onValueChange={(mode) =>
          onChange({ ...action, mode: mode as typeof action.mode })
        }
      >
        <RadioGroup.Item value="simultaneous">Simultaneously</RadioGroup.Item>
        <Flex gap="2" align="center" mt="1" wrap="wrap">
          <RadioGroup.Item value="gradual" />
          <TextField.Root
            type="number"
            min="1"
            size="1"
            value={String(action.stepVus)}
            disabled={disabled || action.mode !== 'gradual'}
            onChange={(event) =>
              onChange({ ...action, stepVus: Number(event.target.value) })
            }
            css={COUNT_WIDTH}
          />
          <Text size="2">Vusers every</Text>
          <TextField.Root
            size="1"
            value={action.stepEvery}
            disabled={disabled || action.mode !== 'gradual'}
            onChange={(event) =>
              onChange({ ...action, stepEvery: event.target.value })
            }
            css={HMS_WIDTH}
          />
          <Text size="1" color="gray">
            (HH:MM:SS)
          </Text>
        </Flex>
      </RadioGroup.Root>
    </Flex>
  )
}
