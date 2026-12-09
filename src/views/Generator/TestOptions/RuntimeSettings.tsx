import {
  Box,
  Flex,
  Heading,
  RadioGroup,
  Separator,
  Switch,
  Text,
  TextField,
} from '@radix-ui/themes'
import { useShallow } from 'zustand/react/shallow'

import { FieldGroup } from '@/components/Form'
import { useGeneratorStore } from '@/store/generator'
import { Pacing, ThinkTimeMode, Timing } from '@/types/testOptions'

import { HttpTimeout } from './HttpTimeout'
import { ThinkTime } from './ThinkTime'

const THINK_TIME_MODES: Record<ThinkTimeMode['type'], ThinkTimeMode> = {
  replay: { type: 'replay' },
  ignore: { type: 'ignore' },
  multiply: { type: 'multiply', factor: 1 },
  random: { type: 'random', min: 50, max: 150 },
}

const PACING_TYPES: Record<Pacing['type'], Pacing> = {
  none: { type: 'none' },
  after: { type: 'after', timing: { type: 'fixed', value: 1 } },
  every: { type: 'every', timing: { type: 'fixed', value: 10 } },
}

/**
 * VuGen's Runtime Settings in one tab: run logic, pacing, think time and the
 * error / timeout behaviour, instead of one tab per option.
 */
export function RuntimeSettings() {
  const runtime = useGeneratorStore((store) => store.runtime)
  const setRuntime = useGeneratorStore((store) => store.setRuntime)

  return (
    <Flex direction="column" gap="3">
      <Section title="Run logic">
        <RunLogic />
      </Section>

      <Section title="Pacing">
        <RadioGroup.Root
          size="2"
          value={runtime.pacing.type}
          onValueChange={(type) =>
            setRuntime({
              ...runtime,
              pacing: PACING_TYPES[type as Pacing['type']],
            })
          }
        >
          <RadioGroup.Item value="none">
            As soon as the previous iteration ends
          </RadioGroup.Item>
          <RadioGroup.Item value="after">
            After the previous iteration ends, wait
          </RadioGroup.Item>
          <RadioGroup.Item value="every">
            Start a new iteration every (fixed interval)
          </RadioGroup.Item>
        </RadioGroup.Root>
        {runtime.pacing.type !== 'none' && (
          <TimingFields
            // Remount on type change so the inputs show the new defaults.
            key={runtime.pacing.type}
            timing={runtime.pacing.timing}
            onChange={(timing) =>
              setRuntime({
                ...runtime,
                pacing: { ...runtime.pacing, timing } as Pacing,
              })
            }
          />
        )}
      </Section>

      <Section title="Think time">
        <ThinkTime />
        <Box mt="3">
          <FieldGroup name="thinkTimeMode" label="Replay mode">
            <RadioGroup.Root
              size="2"
              value={runtime.thinkTimeMode.type}
              onValueChange={(type) =>
                setRuntime({
                  ...runtime,
                  thinkTimeMode:
                    THINK_TIME_MODES[type as ThinkTimeMode['type']],
                })
              }
            >
              <RadioGroup.Item value="replay">As set above</RadioGroup.Item>
              <RadioGroup.Item value="ignore">
                Ignore think time
              </RadioGroup.Item>
              <RadioGroup.Item value="multiply">Multiply by</RadioGroup.Item>
              <RadioGroup.Item value="random">
                Use random percentage of the set think time
              </RadioGroup.Item>
            </RadioGroup.Root>
          </FieldGroup>
          <ThinkTimeModeFields key={runtime.thinkTimeMode.type} />
        </Box>
      </Section>

      <Section title="Miscellaneous">
        <Text as="label" size="2">
          <Flex gap="2" align="center" mb="3">
            <Switch
              size="1"
              checked={runtime.continueOnError}
              onCheckedChange={(continueOnError) =>
                setRuntime({ ...runtime, continueOnError })
              }
            />
            Continue on error — run the rest of the script after a failed
            transaction instead of ending the iteration
          </Flex>
        </Text>
        <HttpTimeout />
      </Section>
    </Flex>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <Box>
      <Heading size="2" mb="2">
        {title}
      </Heading>
      {children}
      <Separator size="4" mt="3" />
    </Box>
  )
}

/**
 * LoadRunner's "number of iterations". Only a shared-iterations profile has a
 * count; a ramping profile runs iterations until its stages end.
 */
function RunLogic() {
  const { executor, iterations, setIterations } = useGeneratorStore(
    useShallow((store) => ({
      executor: store.executor,
      iterations: store.iterations,
      setIterations: store.setIterations,
    }))
  )

  if (executor !== 'shared-iterations') {
    return (
      <Text size="2" color="gray">
        The load profile is duration-based (ramping VUs): every VU repeats the
        script until the stages end. Switch the load profile to fixed iterations
        to set a count.
      </Text>
    )
  }

  return (
    <Box width="50%">
      <FieldGroup name="iterations" label="Number of iterations (total)">
        <NumberInput
          id="iterations"
          value={iterations}
          min={1}
          onChange={(value) => setIterations(Math.round(value))}
        />
      </FieldGroup>
    </Box>
  )
}

function ThinkTimeModeFields() {
  const runtime = useGeneratorStore((store) => store.runtime)
  const setRuntime = useGeneratorStore((store) => store.setRuntime)
  const mode = runtime.thinkTimeMode

  if (mode.type === 'multiply') {
    return (
      <Box width="50%">
        <FieldGroup name="factor" label="Factor">
          <NumberInput
            id="factor"
            value={mode.factor}
            onChange={(factor) =>
              setRuntime({ ...runtime, thinkTimeMode: { ...mode, factor } })
            }
          >
            <TextField.Slot side="right">×</TextField.Slot>
          </NumberInput>
        </FieldGroup>
      </Box>
    )
  }

  if (mode.type === 'random') {
    return (
      <Flex gap="2">
        <Box width="50%">
          <FieldGroup name="randomMin" label="Min">
            <NumberInput
              id="randomMin"
              value={mode.min}
              min={0}
              onChange={(min) =>
                setRuntime({ ...runtime, thinkTimeMode: { ...mode, min } })
              }
            >
              <TextField.Slot side="right">%</TextField.Slot>
            </NumberInput>
          </FieldGroup>
        </Box>
        <Box width="50%">
          <FieldGroup name="randomMax" label="Max">
            <NumberInput
              id="randomMax"
              value={mode.max}
              onChange={(max) =>
                setRuntime({ ...runtime, thinkTimeMode: { ...mode, max } })
              }
            >
              <TextField.Slot side="right">%</TextField.Slot>
            </NumberInput>
          </FieldGroup>
        </Box>
      </Flex>
    )
  }

  return null
}

function TimingFields({
  timing,
  onChange,
}: {
  timing: Timing
  onChange: (timing: Timing) => void
}) {
  const seconds =
    timing.type === 'fixed' ? (timing.value ?? 0) : timing.value.min

  return (
    <Flex gap="2" mt="2" align="end">
      <Text as="label" size="2">
        <Flex gap="2" align="center" mb="2">
          <Switch
            size="1"
            checked={timing.type === 'range'}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? { type: 'range', value: { min: seconds, max: seconds + 5 } }
                  : { type: 'fixed', value: seconds }
              )
            }
          />
          Random
        </Flex>
      </Text>
      {timing.type === 'fixed' ? (
        <NumberInput
          key="fixed"
          id="pacingValue"
          value={timing.value ?? 0}
          min={0}
          onChange={(value) => onChange({ type: 'fixed', value })}
        >
          <TextField.Slot side="right">s</TextField.Slot>
        </NumberInput>
      ) : (
        <>
          <NumberInput
            key="min"
            id="pacingMin"
            value={timing.value.min}
            min={0}
            onChange={(min) =>
              onChange({ type: 'range', value: { ...timing.value, min } })
            }
          >
            <TextField.Slot side="right">s</TextField.Slot>
          </NumberInput>
          <Text size="2" mb="2">
            to
          </Text>
          <NumberInput
            key="max"
            id="pacingMax"
            value={timing.value.max}
            min={0}
            onChange={(max) =>
              onChange({ type: 'range', value: { ...timing.value, max } })
            }
          >
            <TextField.Slot side="right">s</TextField.Slot>
          </NumberInput>
        </>
      )}
    </Flex>
  )
}

// ponytail: uncontrolled, like HttpTimeout — intermediate invalid input is
// ignored instead of validated and shown as an error.
function NumberInput({
  id,
  value,
  min = 0,
  onChange,
  children,
}: {
  id: string
  value: number | undefined
  min?: number
  onChange: (value: number) => void
  children?: React.ReactNode
}) {
  return (
    <TextField.Root
      size="2"
      type="number"
      id={id}
      min={min}
      defaultValue={value}
      onChange={(event) => {
        const next = Number(event.target.value)

        if (event.target.value !== '' && Number.isFinite(next) && next >= min) {
          onChange(next)
        }
      }}
    >
      {children}
    </TextField.Root>
  )
}
