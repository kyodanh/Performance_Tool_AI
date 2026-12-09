import { Badge, Tooltip } from '@radix-ui/themes'

import { ProxyData } from '@/types'

const LABEL = {
  added: { text: 'New in Postman', color: 'green' },
  changed: { text: 'Changed in Postman', color: 'amber' },
  removed: { text: 'Removed from Postman', color: 'red' },
} as const

/** What the last Postman sync did to this request, until the marks are cleared. */
export function PostmanChangeBadge({
  change,
}: {
  change: ProxyData['postmanChange']
}) {
  if (!change) {
    return null
  }

  const { text, color } = LABEL[change.status]
  const when = new Date(change.at).toLocaleString()

  return (
    <Tooltip
      content={
        change.previousUrl
          ? `Synced ${when}. Was: ${change.previousUrl}`
          : change.status === 'removed'
            ? `Synced ${when}. Switched off; enable or delete it.`
            : `Synced ${when}`
      }
    >
      <Badge size="1" color={color} variant="soft">
        {text}
      </Badge>
    </Tooltip>
  )
}
