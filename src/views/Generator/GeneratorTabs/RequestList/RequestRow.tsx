import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Badge, Box, Flex, IconButton } from '@radix-ui/themes'
import { GripVerticalIcon } from 'lucide-react'
import { memo } from 'react'

import { HighlightedText } from '@/components/HighlightedText'
import { Table } from '@/components/Table'
import { TextWithTooltip } from '@/components/TextWithTooltip'
import {
  HostCell,
  MethodCell,
  RequestTypeCell,
  RowProps,
  StatusCell,
  TableRow,
} from '@/components/WebLogView'
import { SearchResults } from '@/components/WebLogView/SearchResults'
import { useGeneratorStore } from '@/store/generator'

import { PostmanChangeBadge } from './PostmanChangeBadge'
import { RendezvousBadge } from './RendezvousBadge'
import { useIsRequestDisabled, useMoveRequest } from './RequestListContext'
import { RowActions } from './RowActions'
import { RuleBadges } from './RuleBadges'
import { ThinkTimeBadge } from './ThinkTimeBadge'

/**
 * Memoised because a group holds every one of its requests at once and each row
 * carries a tooltip, a dropdown and a popover - a few hundred components. Only
 * the two rows whose selection changed need to render when a row is clicked,
 * and every prop here is stable: the data comes from a memo and the callback is
 * a `useState` setter.
 *
 * The rule instance the editor has open is deliberately *not* a prop: it is
 * rebuilt on every edit, which would change a prop on all rows and re-render
 * the whole list per keystroke. `RuleBadges` reads it from context instead, so
 * only the badges render.
 */
export const RequestRow = memo(function RequestRow({
  data,
  onSelectRequest,
  isSelected,
  filter,
}: RowProps) {
  // `data` has rules applied, so edit the stored request instead of the row.
  const manualRequest = useGeneratorStore((state) =>
    state.manualRequests.find((request) => request.id === data.id)
  )
  const isDisabled = useIsRequestDisabled(data.id)
  const previewOriginalRequests = useGeneratorStore(
    (state) => state.previewOriginalRequests
  )
  const canMove = useMoveRequest() !== undefined && !previewOriginalRequests
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: data.id, disabled: !canMove })

  return (
    <>
      <TableRow
        ref={setNodeRef}
        style={{
          transform: CSS.Translate.toString(transform),
          transition,
          position: 'relative',
          zIndex: isDragging ? 1 : undefined,
          opacity: isDragging ? 0.5 : undefined,
        }}
        data={data}
        onSelectRequest={onSelectRequest}
        isSelected={isSelected}
        dimmed={isDisabled}
      >
        <Table.Cell css={{ padding: 0, verticalAlign: 'middle' }}>
          {canMove && (
            <IconButton
              ref={setActivatorNodeRef}
              aria-label={`Reorder ${data.request.method} ${data.request.path}`}
              variant="ghost"
              color="gray"
              size="1"
              css={{ margin: '0 0 0 var(--space-2)', cursor: 'grab' }}
              // The row selects on click, a drag should not.
              onClick={(event) => event.stopPropagation()}
              {...attributes}
              {...listeners}
            >
              <GripVerticalIcon size={14} />
            </IconButton>
          )}
        </Table.Cell>
        <MethodCell data={data} isSelected={isSelected} />
        <StatusCell data={data} />
        <RequestTypeCell data={data} />
        <HostCell data={data} />

        <Table.Cell css={{ padding: 0 }}>
          <Flex align="center" height="100%" gap="1">
            <TextWithTooltip
              size="1"
              css={{
                fontFamily: 'var(--code-font-family)',
                textDecoration: isDisabled ? 'line-through' : undefined,
                flex: '0 1 auto',
                minWidth: 0,
              }}
            >
              <HighlightedText
                text={data.request.path}
                matches={data.matches}
                highlightAllMatches
              />
            </TextWithTooltip>
            {isDisabled && (
              <Badge size="1" color="gray" variant="soft">
                Disabled
              </Badge>
            )}
            <PostmanChangeBadge change={manualRequest?.postmanChange} />
            <RuleBadges data={data} />
            <ThinkTimeBadge data={data} />
            <RendezvousBadge data={data} />
            {/* Keeps the row actions grouped at the trailing edge. */}
            <Box flexGrow="1" />
            {/* Keyed off the request as shown, so previewing originals would
                point a think time override at a URL the script never requests. */}
            {!previewOriginalRequests && (
              <Flex justify="end" pr="2" css={{ flex: '0 0 96px' }}>
                <RowActions data={data} manualRequest={manualRequest} />
              </Flex>
            )}
          </Flex>
        </Table.Cell>
      </TableRow>

      <SearchResults
        data={data}
        key={data.id}
        onSelectRequest={onSelectRequest}
        filter={filter}
      />
    </>
  )
})
