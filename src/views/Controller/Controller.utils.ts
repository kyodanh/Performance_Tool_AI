import { emitScript } from '@/codegen/browser'
import { convertActionsToTest } from '@/codegen/browser/test'
import { BrowserTestFile } from '@/schemas/browserTest'
import { selectFilteredRequests } from '@/store/generator'
import { LoadProfileExecutorOptions } from '@/types/testOptions'
import {
  generateScriptPreview,
  loadGeneratorFile,
  loadHarFile,
} from '@/views/Generator/Generator.utils'

/**
 * Renders a generator into a runnable k6 script without going through the
 * generator store, so the controller can run any generator in the workspace
 * rather than only the one currently open in the editor.
 */
export async function loadGeneratorTest(generatorPath: string) {
  const { data: generator } = await loadGeneratorFile(generatorPath)

  // A generator built purely from manual requests has no recording attached.
  const recording = generator.recordingPath
    ? await loadHarFile(generator.recordingPath)
    : []

  const requests = selectFilteredRequests({
    requests: recording,
    manualRequests: generator.manualRequests ?? [],
    excludedRequests: generator.excludedRequests ?? [],
    disabledRequests: generator.disabledRequests ?? [],
    requestOverrides: generator.requestOverrides ?? {},
    groupMoves: generator.groupMoves ?? {},
    groupRenames: generator.groupRenames ?? {},
    groupOrder: generator.groupOrder ?? [],
    requestOrder: generator.requestOrder ?? [],
    allowlist: generator.allowlist,
    includeStaticAssets: generator.includeStaticAssets,
  })

  const path = await window.studio.fs.getTempScriptPath()
  const content = await generateScriptPreview(path, generator, requests)

  return { path, content, loadProfile: generator.options.loadProfile }
}

export async function loadBrowserTest(filePath: string) {
  const content = await window.studio.fs.openFile(filePath)

  if (content.type !== 'browser-test') {
    throw new Error(`Expected browser test content, got ${content.type}`)
  }

  return content.data
}

/**
 * Renders a browser (TruClient-style) test with the given load profile baked
 * into its `options`. The profile cannot go through `--vus`/`--stage` like an
 * HTTP test: those flags replace the script's scenarios, and with them the
 * `browser: { type: 'chromium' }` option every k6 browser scenario needs.
 */
export function renderBrowserTest(
  test: BrowserTestFile,
  loadProfile: LoadProfileExecutorOptions
) {
  return emitScript(
    convertActionsToTest({
      browserActions: test.actions,
      options: { ...test.options, loadProfile },
    })
  )
}
