import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { Box, Text } from '@radix-ui/themes'

import { Table } from '@/components/Table'
import { RequestListProps } from '@/components/WebLogView'

import { useMoveRequest } from './RequestListContext'
import { RequestRow } from './RequestRow'

export function RequestTable({
  requests,
  selectedRequestId,
  onSelectRequest,
  filter,
}: RequestListProps) {
  const onMoveRequest = useMoveRequest()
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) {
      return
    }

    onMoveRequest?.(String(active.id), String(over.id))
  }

  if (requests.length === 0) {
    return (
      <Box px="4" py="2">
        <Text size="1" color="gray">
          Empty group. Move requests here with the folder button on a request.
        </Text>
      </Box>
    )
  }

  // Outside the table: DndContext renders a hidden <div> for screen readers,
  // which a <table> cannot hold.
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={requests.map((data) => data.id)}
        strategy={verticalListSortingStrategy}
        disabled={!onMoveRequest}
      >
        <Table.Root
          size="1"
          layout="fixed"
          // Roomier rows than the default so a request reads as one line of data.
          css={{ '--table-cell-min-height': '40px' }}
        >
          <Table.Header css={{ textWrap: 'nowrap' }}>
            <Table.Row>
              <Table.ColumnHeaderCell width="28px" />
              <Table.ColumnHeaderCell width="70px">
                Method
              </Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell width="60px">
                Status
              </Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell width="50px">Type</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell width="20%">Host</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell width="80%">Path</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {requests.map((data) => (
              <RequestRow
                key={data.id}
                data={data}
                isSelected={selectedRequestId === data.id}
                onSelectRequest={onSelectRequest}
                filter={filter}
              />
            ))}
          </Table.Body>
        </Table.Root>
      </SortableContext>
    </DndContext>
  )
}
