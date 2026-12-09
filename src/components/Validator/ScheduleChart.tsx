import { css } from '@emotion/react'

import { LoadProfileExecutorOptions } from '@/types/testOptions'
import { parseK6Duration } from '@/utils/k6/loadProfile'

import { formatDuration } from './format'

const WIDTH = 360
const HEIGHT = 200
const PAD = { top: 10, right: 12, bottom: 34, left: 36 }

const TIME_STEPS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400,
]

/** Smallest of `steps` that splits `total` into at most `ticks` intervals. */
function pickStep(total: number, ticks: number, steps: number[]) {
  return steps.find((step) => total / step <= ticks) ?? total / ticks
}

/** 1, 2, 5, 10, 20, 50… — the steps a VU axis reads naturally in. */
function vuSteps(max: number) {
  const steps: number[] = []

  for (let power = 1; power <= max * 10; power *= 10) {
    steps.push(power, power * 2, power * 5)
  }

  return steps
}

/**
 * VUs over time for the profile k6 will run, drawn like the Controller's
 * schedule graph. Plotted from the stages themselves rather than the schedule
 * form, so a hand-edited profile is drawn as it will actually run: k6 moves
 * linearly between stage targets, which is exactly a polyline through them.
 */
export function ScheduleChart({
  profile,
  elapsed,
}: {
  profile: LoadProfileExecutorOptions
  /** Seconds into the current run, drawn as a marker. */
  elapsed?: number
}) {
  if (profile.executor !== 'ramping-vus' || profile.stages.length === 0) {
    return null
  }

  let time = 0
  const points = [{ time: 0, vus: 0 }]

  for (const stage of profile.stages) {
    time += parseK6Duration(stage.duration)
    points.push({ time, vus: stage.target })
  }

  const peak = Math.max(1, ...points.map((point) => point.vus))
  const vuStep = pickStep(peak, 4, vuSteps(peak))
  const maxVus = Math.ceil(peak / vuStep) * vuStep
  // Extra room past the end, so the final stop is not drawn on the frame.
  const total = Math.max(60, time * 1.1)
  const timeStep = pickStep(total, 5, TIME_STEPS)

  const plotWidth = WIDTH - PAD.left - PAD.right
  const plotHeight = HEIGHT - PAD.top - PAD.bottom
  const x = (seconds: number) => PAD.left + (seconds / total) * plotWidth
  const y = (vus: number) => PAD.top + plotHeight - (vus / maxVus) * plotHeight

  const timeTicks: number[] = []
  for (let tick = 0; tick <= total; tick += timeStep) timeTicks.push(tick)
  const vuTicks: number[] = []
  for (let tick = 0; tick <= maxVus; tick += vuStep) vuTicks.push(tick)

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`Schedule: peak ${peak} Vusers over ${formatDuration(time)}`}
      css={css`
        width: 100%;
        display: block;
        font-size: 9px;
        fill: var(--gray-11);
      `}
    >
      {vuTicks.map((tick) => (
        <g key={`v${tick}`}>
          <line
            x1={PAD.left}
            x2={WIDTH - PAD.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke="var(--gray-5)"
          />
          <text x={PAD.left - 4} y={y(tick) + 3} textAnchor="end">
            {tick}
          </text>
        </g>
      ))}
      {timeTicks.map((tick) => (
        <g key={`t${tick}`}>
          <line
            x1={x(tick)}
            x2={x(tick)}
            y1={PAD.top}
            y2={PAD.top + plotHeight}
            stroke="var(--gray-5)"
          />
          <text x={x(tick)} y={PAD.top + plotHeight + 12} textAnchor="middle">
            {formatDuration(tick)}
          </text>
        </g>
      ))}
      <text x={PAD.left + plotWidth / 2} y={HEIGHT - 4} textAnchor="middle">
        Time
      </text>
      <text
        transform={`translate(9 ${PAD.top + plotHeight / 2}) rotate(-90)`}
        textAnchor="middle"
      >
        Vusers
      </text>
      <polyline
        points={points
          .map((point) => `${x(point.time)},${y(point.vus)}`)
          .join(' ')}
        fill="none"
        stroke="var(--red-10)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {elapsed !== undefined && elapsed > 0 && (
        <line
          x1={x(Math.min(elapsed, total))}
          x2={x(Math.min(elapsed, total))}
          y1={PAD.top}
          y2={PAD.top + plotHeight}
          stroke="var(--accent-9)"
          strokeDasharray="3 2"
        />
      )}
    </svg>
  )
}
