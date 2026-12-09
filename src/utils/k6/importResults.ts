import {
  LOCAL_SOURCE,
  parseCsvLine,
  Percentiles,
  RunStats,
  RunStatsCollector,
} from './stats'

/**
 * Results produced by other tools, turned into the `RunStats` a saved k6 run
 * carries — so the Analysis view lists and compares them like any other run.
 */

/** k6's CSV columns, in the order `RunStatsCollector` reads by default. */
const K6_COLUMNS = [
  'metric_name',
  'timestamp',
  'metric_value',
  'check',
  'error',
  'error_code',
  'expected_response',
  'group',
  'method',
  'name',
  'proto',
  'scenario',
  'service',
  'status',
  'subproto',
  'tls_version',
  'url',
  'extra_tags',
  'metadata',
] as const

type K6Field = (typeof K6_COLUMNS)[number]

function k6Line(fields: Partial<Record<K6Field, string | number>>): string {
  return K6_COLUMNS.map((column) => {
    const value = String(fields[column] ?? '')

    return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
  }).join(',')
}

/** JMeter writes this as the message of a Transaction Controller sample. */
const TRANSACTION_MESSAGE = /^Number of samples in transaction/i

/**
 * A JMeter CSV results file (`.jtl` / `.csv`, written with the field names
 * header — JMeter's default). Every sampler becomes a k6 request sample, every
 * Transaction Controller a group, so the same tables and percentiles apply.
 *
 * A transaction's pass/fail is kept as a check named after it: JMeter has no
 * other place that records it.
 *
 * ponytail: reads the whole file into memory. Fine for runs of a few million
 * samples; stream it from the main process if JTLs grow past that.
 */
export function parseJtl(text: string): RunStats {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  const header = parseCsvLine(lines[0] ?? '')

  if (!header.includes('timeStamp') || !header.includes('elapsed')) {
    throw new Error(
      lines[0]?.trimStart().startsWith('<')
        ? 'This is an XML JTL. Save the results as CSV in JMeter (jmeter.save.saveservice.output_format=csv).'
        : 'Not a JMeter CSV results file: the header row with timeStamp and elapsed is missing.'
    )
  }

  const index = (name: string) => header.indexOf(name)
  const col = {
    timeStamp: index('timeStamp'),
    elapsed: index('elapsed'),
    label: index('label'),
    responseCode: index('responseCode'),
    responseMessage: index('responseMessage'),
    success: index('success'),
    failureMessage: index('failureMessage'),
    bytes: index('bytes'),
    allThreads: index('allThreads'),
    url: index('URL'),
    latency: index('Latency'),
    connect: index('Connect'),
  }

  const samples = lines
    .slice(1)
    .map(parseCsvLine)
    .map((row) => ({ row, start: Number(row[col.timeStamp]) }))
    .filter(({ start }) => Number.isFinite(start))
    // Threads write out of order; the collector expects time order.
    .sort((a, b) => a.start - b.start)

  const collector = new RunStatsCollector()

  for (const { row, start } of samples) {
    const field = (column: number) => (column === -1 ? '' : (row[column] ?? ''))
    const elapsed = Number(field(col.elapsed)) || 0
    const label = field(col.label)
    const passed = field(col.success) !== 'false'
    const timestamp = Math.floor((start + elapsed) / 1000)
    const push = (fields: Partial<Record<K6Field, string | number>>) =>
      collector.push(k6Line({ timestamp, ...fields }), LOCAL_SOURCE)

    const threads = Number(field(col.allThreads))

    if (Number.isFinite(threads) && field(col.allThreads) !== '') {
      push({ metric_name: 'vus', metric_value: threads })
    }

    if (TRANSACTION_MESSAGE.test(field(col.responseMessage))) {
      const group = `::${label}`

      push({ metric_name: 'group_duration', metric_value: elapsed, group })
      push({
        metric_name: 'checks',
        metric_value: passed ? 1 : 0,
        check: label,
        group,
      })
      continue
    }

    const request = {
      name: label,
      url: field(col.url),
      status: field(col.responseCode),
    }

    push({
      metric_name: 'http_reqs',
      metric_value: 1,
      ...request,
      ...(!passed && {
        error: field(col.failureMessage) || field(col.responseMessage),
        error_code: field(col.responseCode),
      }),
    })
    push({
      metric_name: 'http_req_failed',
      metric_value: passed ? 0 : 1,
      ...request,
    })
    push({
      metric_name: 'http_req_duration',
      metric_value: elapsed,
      ...request,
    })

    if (field(col.latency) !== '') {
      push({
        metric_name: 'http_req_waiting',
        metric_value: Number(field(col.latency)),
        ...request,
      })
    }

    if (field(col.connect) !== '') {
      push({
        metric_name: 'http_req_connecting',
        metric_value: Number(field(col.connect)),
      })
    }

    if (field(col.bytes) !== '') {
      push({
        metric_name: 'data_received',
        metric_value: Number(field(col.bytes)),
      })
    }
  }

  if (!collector.hasData) {
    throw new Error('The JMeter results file has no samples.')
  }

  return collector.snapshot()
}

/** `1,234.5` → 1234.5. LoadRunner prints thousands separators. */
function number(text: string | undefined): number {
  const value = Number((text ?? '').replace(/[,\s]/g, ''))

  return Number.isFinite(value) ? value : 0
}

function cellTexts(row: Element): string[] {
  return [...row.querySelectorAll('td, th')].map(
    (cell) => cell.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  )
}

/**
 * The value printed next to a label in LoadRunner's summary, e.g. the cell
 * after "Total Hits:". Searched across every table row, since the layout
 * differs between LoadRunner versions.
 */
function statistic(rows: string[][], label: RegExp): number | undefined {
  for (const cells of rows) {
    const at = cells.findIndex((cell) => label.test(cell))

    if (at !== -1) {
      const value = cells.slice(at + 1).find((cell) => /\d/.test(cell))

      if (value !== undefined) {
        return number(value)
      }
    }
  }

  return undefined
}

/**
 * LoadRunner Analysis' HTML report — the summary page (`summary.html`, or the
 * single-file HTML report): the Transaction Summary table and the Statistics
 * Summary. LoadRunner reports transaction times in seconds; they are stored in
 * milliseconds like every other duration here.
 *
 * Only what the summary prints comes across: per-transaction times and
 * pass/fail, hits, throughput, errors and peak Vusers. There is no
 * per-second series and no per-URL breakdown, so those charts stay empty.
 */
export function parseLoadRunnerHtml(html: string): RunStats {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const rows = [...document.querySelectorAll('tr')].map(cellTexts)

  const headerAt = rows.findIndex(
    (cells) =>
      cells.some((cell) => /^Transaction Name$/i.test(cell)) &&
      cells.some((cell) => /^Average$/i.test(cell))
  )

  if (headerAt === -1) {
    throw new Error(
      'No Transaction Summary table found. Open the LoadRunner Analysis summary report (summary.html).'
    )
  }

  const header = rows[headerAt] ?? []
  const column = (pattern: RegExp) =>
    header.findIndex((cell) => pattern.test(cell))
  const at = {
    name: column(/^Transaction Name$/i),
    min: column(/^Minimum$/i),
    avg: column(/^Average$/i),
    max: column(/^Maximum$/i),
    std: column(/^Std\.? Deviation$/i),
    p90: column(/^90 ?(Percent|%)$/i),
    p95: column(/^95 ?(Percent|%)$/i),
    p99: column(/^99 ?(Percent|%)$/i),
    pass: column(/^Pass$/i),
    fail: column(/^Fail$/i),
  }

  const seconds = (cells: string[], index: number) =>
    index === -1 ? 0 : number(cells[index]) * 1000

  const groups: RunStats['groups'] = []

  for (const cells of rows.slice(headerAt + 1)) {
    const name = cells[at.name] ?? ''

    // The table ends where the rows stop looking like transactions.
    if (name === '' || cells.length < header.length) {
      break
    }

    // vuser_init / vuser_end and the Action wrapper are not business transactions.
    if (/^(vuser_init|vuser_end|Action)(_Transaction)?$/i.test(name)) {
      continue
    }

    const passed = number(cells[at.pass])
    const failed = number(cells[at.fail])
    const optional = (index: number) =>
      index === -1 ? undefined : seconds(cells, index)

    groups.push({
      name,
      count: passed + failed,
      failed,
      avg: seconds(cells, at.avg),
      max: seconds(cells, at.max),
      min: seconds(cells, at.min),
      std: seconds(cells, at.std),
      // LoadRunner prints the 90th, the rest only when configured. A column the
      // report lacks stays undefined — every reader shows it as "—" — rather
      // than being filled with a number that was never measured.
      percentiles: {
        p50: undefined,
        p90: optional(at.p90),
        p95: optional(at.p95),
        p99: optional(at.p99),
      } as unknown as Percentiles,
      last: 0,
      series: [],
    })
  }

  const hits = statistic(rows, /^Total Hits:?$/i) ?? 0
  const hitsPerSecond = statistic(rows, /^Average Hits per Second:?$/i) ?? 0
  const bytes = statistic(rows, /^Total Throughput \(bytes\):?$/i) ?? 0
  const errors = statistic(rows, /^Total Errors:?$/i) ?? 0
  const vusers = statistic(rows, /^Maximum Running Vusers:?$/i) ?? 0
  const transactions = groups.reduce((sum, group) => sum + group.count, 0)
  const failedTransactions = groups.reduce(
    (sum, group) => sum + group.failed,
    0
  )

  // ponytail: count-weighted over transactions — LoadRunner's summary has no
  // run-wide response time, and this is what its overview graph shows.
  const avgDuration =
    transactions === 0
      ? 0
      : groups.reduce((sum, group) => sum + group.avg * group.count, 0) /
        transactions

  return {
    buckets: [],
    // The summary prints hits/s, not the duration; hits over hits/s is it.
    elapsed: hitsPerSecond > 0 ? hits / hitsPerSecond : 0,
    vus: 0,
    vusMax: vusers,
    requests: hits,
    failedRequests: errors,
    iterations: 0,
    failedIterations: 0,
    failedIterationsCapped: false,
    droppedIterations: 0,
    checksPassed: transactions - failedTransactions,
    checksFailed: failedTransactions,
    dataReceived: bytes,
    avgDuration,
    maxDuration: Math.max(0, ...groups.map((group) => group.max)),
    timings: {
      blocked: 0,
      connecting: 0,
      tlsHandshaking: 0,
      sending: 0,
      waiting: 0,
      receiving: 0,
    },
    groups,
    requestStats: [],
    checks: groups.map((group) => ({
      name: group.name,
      group: group.name,
      request: '',
      passes: group.count - group.failed,
      fails: group.failed,
    })),
    errors: [],
    generators: [],
  }
}

/** Picks the parser by file name: `.htm(l)` is LoadRunner, the rest JMeter. */
export function parseResultsFile(fileName: string, text: string): RunStats {
  return /\.html?$/i.test(fileName) ? parseLoadRunnerHtml(text) : parseJtl(text)
}
