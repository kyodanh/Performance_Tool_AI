import { Button } from '@radix-ui/themes'
import { useQueryClient } from '@tanstack/react-query'
import log from 'electron-log/renderer'
import { UploadIcon } from 'lucide-react'
import { useRef } from 'react'

import { useToast } from '@/store/ui/useToast'
import { parseResultsFile } from '@/utils/k6/importResults'

interface ImportResultsButtonProps {
  /** The test the imported run is saved under, so it is one version away. */
  testName: string | undefined
  onImported: (id: string) => void
}

/**
 * Brings a JMeter results file (.jtl / .csv) or a LoadRunner Analysis HTML
 * summary into the Results folder as one more version — then it is compared
 * against a k6 run with the compare picker like any other.
 */
export function ImportResultsButton({
  testName,
  onImported,
}: ImportResultsButtonProps) {
  const input = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const showToast = useToast()

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Lets the same file be picked again after a failed import.
    event.target.value = ''

    if (file === undefined) {
      return
    }

    const tool = /\.html?$/i.test(file.name) ? 'LoadRunner' : 'JMeter'

    try {
      const stats = parseResultsFile(file.name, await file.text())
      const id = await window.studio.ui.saveResult(
        testName ?? file.name.replace(/\.[^.]+$/, ''),
        stats,
        `${tool} · ${file.name}`
      )

      if (id === null) {
        throw new Error('The run could not be saved to the Results folder.')
      }

      await queryClient.invalidateQueries({ queryKey: ['run-results'] })
      onImported(id)
      showToast({ title: `${tool} results imported`, status: 'success' })
    } catch (error) {
      log.error(error)
      showToast({
        title: `Failed to import ${file.name}`,
        description: error instanceof Error ? error.message : undefined,
        status: 'error',
      })
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".jtl,.csv,.html,.htm"
        hidden
        onChange={(event) => void handleFile(event)}
      />
      <Button
        variant="soft"
        color="gray"
        radius="full"
        onClick={() => input.current?.click()}
      >
        <UploadIcon size={14} /> Import results
      </Button>
    </>
  )
}
