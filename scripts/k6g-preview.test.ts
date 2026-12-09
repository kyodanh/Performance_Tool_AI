// Validates a .k6g with the app's own schema + codegen and writes the k6 script.
// K6G=path/to/file.k6g [OUT=path/to/script.js] node_modules/.bin/vitest run scripts/k6g-preview.test.ts
// OUT inside the project's Scripts/ gives a runnable script (data-file paths are relative to it);
// without OUT it goes to the temp dir as a preview only.
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { expect, it } from 'vitest'

import { deserializeGenerator } from '@/handlers/generator/serialization'
import { RecordingSchema } from '@/schemas/recording'
import { selectFilteredRequests } from '@/store/generator'
import { harToProxyData } from '@/utils/harToProxyData'
import { generateScriptPreview } from '@/views/Generator/Generator.utils'

it.skipIf(!process.env.K6G)(
  'k6g parses and generates a script',
  async () => {
    const file = resolve(process.env.K6G!)
    // Same path as the app: relative recording/data paths become absolute.
    const generator = deserializeGenerator(file, readFileSync(file, 'utf-8'))

    // Generators made from a recording (web flow) keep their requests in the HAR.
    const recording = generator.recordingPath
      ? harToProxyData(
          RecordingSchema.parse(
            JSON.parse(readFileSync(generator.recordingPath, 'utf-8'))
          )
        )
      : []

    const requests = selectFilteredRequests({
      ...generator,
      requests: recording,
    })
    const scriptPath = process.env.OUT
      ? resolve(process.env.OUT)
      : join(tmpdir(), basename(file).replace(/\.k6g$/, '.preview.js'))
    const script = await generateScriptPreview(scriptPath, generator, requests)

    // Every {placeholder} must have become a script expression (`${...}`).
    expect(script).not.toMatch(/[^$]\{[A-Za-z_]\w*\}/)
    writeFileSync(scriptPath, script)
    console.log(`script: ${scriptPath}`)
  },
  300_000
) // big HARs take a while to parse
