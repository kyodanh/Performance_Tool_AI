import { describe, expect, it } from 'vitest'

import {
  parseJtl,
  parseLoadRunnerHtml,
  parseResultsFile,
} from './importResults'

const JTL = `timeStamp,elapsed,label,responseCode,responseMessage,threadName,dataType,success,failureMessage,bytes,sentBytes,grpThreads,allThreads,URL,Latency,IdleTime,Connect
1700000000000,200,GET /home,200,OK,TG 1-1,text,true,,1000,100,1,2,https://x.test/home,150,0,10
1700000000300,400,POST /login,500,Server Error,TG 1-2,text,false,"Expected 200, got 500",500,100,2,2,https://x.test/login,350,0,0
1700000000000,700,Login,200,"Number of samples in transaction : 2, number of failing samples : 1",TG 1-2,,false,,1500,200,2,2,null,0,0,0
1700000001000,100,GET /home,200,OK,TG 1-1,text,true,,1000,100,1,2,https://x.test/home,80,0,5`

describe('parseJtl', () => {
  const stats = parseJtl(JTL)

  it('counts samplers as requests and their failures', () => {
    expect(stats.requests).toBe(3)
    expect(stats.failedRequests).toBe(1)
    expect(stats.maxDuration).toBe(400)
    expect(stats.dataReceived).toBe(2500)
    expect(stats.vusMax).toBe(2)
  })

  it('keeps a transaction controller as a transaction with its verdict', () => {
    expect(stats.groups).toEqual([
      expect.objectContaining({ name: 'Login', count: 1, failed: 1, avg: 700 }),
    ])
  })

  it('reports the failure message as an error', () => {
    expect(stats.errors[0]).toMatchObject({
      message: 'Expected 200, got 500',
      url: 'POST /login',
    })
  })

  it('rejects an XML JTL with a hint', () => {
    expect(() => parseJtl('<?xml version="1.0"?><testResults>')).toThrow(
      /XML JTL/
    )
  })
})

const LR_HTML = `<html><body>
<table>
  <tr><td>Maximum Running Vusers:</td><td>50</td></tr>
  <tr><td>Total Throughput (bytes):</td><td>1,200,000</td></tr>
  <tr><td>Total Hits:</td><td>6,000</td></tr>
  <tr><td>Average Hits per Second:</td><td>20</td></tr>
  <tr><td>Total Errors:</td><td>12</td></tr>
</table>
<table>
  <tr><th>Transaction Name</th><th>SLA Status</th><th>Minimum</th><th>Average</th><th>Maximum</th><th>Std. Deviation</th><th>90 Percent</th><th>Pass</th><th>Fail</th><th>Stop</th></tr>
  <tr><td>Action_Transaction</td><td></td><td>1</td><td>2</td><td>3</td><td>0.1</td><td>2.5</td><td>100</td><td>0</td><td>0</td></tr>
  <tr><td>01_Login</td><td></td><td>0.5</td><td>1.2</td><td>4.25</td><td>0.3</td><td>1.8</td><td>98</td><td>2</td><td>0</td></tr>
  <tr><td>02_Search</td><td></td><td>0.2</td><td>0.6</td><td>1</td><td>0.1</td><td>0.9</td><td>1,000</td><td>0</td><td>0</td></tr>
</table>
</body></html>`

describe('parseLoadRunnerHtml', () => {
  const stats = parseLoadRunnerHtml(LR_HTML)

  it('reads the transaction summary in milliseconds, skipping Action', () => {
    expect(stats.groups.map((group) => group.name)).toEqual([
      '01_Login',
      '02_Search',
    ])
    expect(stats.groups[0]).toMatchObject({
      count: 100,
      failed: 2,
      avg: 1200,
      max: 4250,
      percentiles: { p90: 1800, p95: undefined },
    })
    expect(stats.groups[1]?.count).toBe(1000)
  })

  it('reads the statistics summary', () => {
    expect(stats).toMatchObject({
      vusMax: 50,
      requests: 6000,
      failedRequests: 12,
      dataReceived: 1_200_000,
      elapsed: 300,
    })
  })

  it('rejects a page without a transaction summary', () => {
    expect(() => parseLoadRunnerHtml('<html><body>nope</body></html>')).toThrow(
      /Transaction Summary/
    )
  })
})

it('picks the parser by extension', () => {
  expect(parseResultsFile('summary.html', LR_HTML).vusMax).toBe(50)
  expect(parseResultsFile('run.jtl', JTL).requests).toBe(3)
})
