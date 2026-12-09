import { useState } from 'react'

import { PostmanLink } from '@/schemas/generator/v3/manualRequests'
import { useGeneratorStore } from '@/store/generator'
import { useToast } from '@/store/ui/useToast'

import { parsePostman } from './parsePostman'
import { fetchPostmanCollection, mergePostmanRequests } from './postmanSync'

/**
 * Pulls the connected collection and applies it to the manual requests.
 * `quiet` is for the sync on open: it only speaks up when something changed.
 */
export function usePostmanSync() {
  const [isSyncing, setIsSyncing] = useState(false)
  const showToast = useToast()

  async function sync(link: PostmanLink, { quiet = false } = {}) {
    setIsSyncing(true)

    try {
      const json = await fetchPostmanCollection(link.url)
      const { rules, variables, manualRequests, applyPostmanSync, setPostman } =
        useGeneratorStore.getState()
      // The script's own variables stay placeholders: Postman only holds a
      // stale value for them, the script fills them in at run time.
      const keep = new Set([
        ...rules.flatMap((rule) =>
          rule.type === 'correlation' && rule.extractor.variableName
            ? [rule.extractor.variableName]
            : []
        ),
        ...variables.map(({ name }) => name),
      ])
      const parsed = parsePostman(json, link.environment, keep)

      if (parsed === null) {
        throw new Error('The link did not return a Postman collection.')
      }

      const result = mergePostmanRequests(
        manualRequests,
        parsed.requests,
        Date.now()
      )

      applyPostmanSync(result.manualRequests, result.removedIds)
      setPostman({ ...link, syncedAt: Date.now() })

      const { added, changed, removed } = result

      if (quiet && added + changed + removed === 0) {
        return
      }

      showToast({
        title:
          added + changed + removed === 0
            ? 'Postman: script is up to date'
            : `Postman: ${changed} changed, ${added} added, ${removed} removed`,
        description:
          [
            added + changed + removed > 0
              ? 'Marked in the request list. Use Fix with Claude (✨) or the validator to check them.'
              : '',
            parsed.skipped > 0
              ? `${parsed.skipped} skipped: undefined {{variables}} in the URL or a body that cannot be reproduced. Add the environment file.`
              : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined,
        status: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Postman sync failed',
        description: error instanceof Error ? error.message : String(error),
        status: 'error',
      })
    } finally {
      setIsSyncing(false)
    }
  }

  return { sync, isSyncing }
}
