import { arrayMove } from '@dnd-kit/sortable'
import { Box, Button, Flex, ScrollArea } from '@radix-ui/themes'
import { GlobeIcon, Undo2Icon } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'

import { EmptyMessage } from '@/components/EmptyMessage'
import { WebLogView } from '@/components/WebLogView'
import { useFilterRequests } from '@/components/WebLogView/Filter.hooks'
import { useProxyDataGroups } from '@/hooks/useProxyDataGroups'
import { useGeneratorStore } from '@/store/generator'
import { useApplyRules } from '@/store/generator/hooks/useApplyRules'
import { useHighlightRequestChanges } from '@/store/generator/hooks/useHighlightRequestChanges'
import { Group, ProxyData } from '@/types'
import { sortByGroupOrder } from '@/utils/groups'
import { exclusionKeys } from '@/utils/thinkTime'

import {
  AddRequestButton,
  ImportPostmanButton,
  PostmanSyncButton,
  ImportVuGenButton,
} from '../../ApiRequest'
import { RecordingSelector } from '../../RecordingSelector'

import { Header } from './Header'
import { RequestListProvider } from './RequestListContext'
import { RequestTable } from './RequestTable'

interface RequestListProps {
  requests: ProxyData[]
  selectedRequest: ProxyData | null
  onSelectRequest: (request: ProxyData | null) => void
  onChangeRecording: (newPath: string) => void
}

export function RequestList({
  requests,
  selectedRequest,
  onSelectRequest,
  onChangeRecording,
}: RequestListProps) {
  const previewOriginalRequests = useGeneratorStore(
    (state) => state.previewOriginalRequests
  )

  const { requestsWithRulesApplied, selectedRuleInstance } = useApplyRules()

  // Rules only run over enabled requests, so a listed request missing from
  // their output is a disabled one. Those are shown as recorded, in place.
  const { shownRequests, disabledRequestIds } = useMemo(() => {
    const withRules = new Map(
      requestsWithRulesApplied.map((request) => [request.id, request])
    )

    return {
      shownRequests: previewOriginalRequests
        ? requests
        : requests.map((request) => withRules.get(request.id) ?? request),
      disabledRequestIds: new Set(
        requests
          .filter((request) => !withRules.has(request.id))
          .map((request) => request.id)
      ),
    }
  }, [previewOriginalRequests, requests, requestsWithRulesApplied])

  const {
    filter,
    setFilter,
    filteredRequests,
    filterAllData,
    setFilterAllData,
  } = useFilterRequests({
    proxyData: shownRequests,
  })
  const allRequests = useGeneratorStore((state) => state.requests)
  const hasManualRequests = useGeneratorStore(
    (state) => state.manualRequests.length > 0
  )

  const usedGroups = useProxyDataGroups(requests)
  const emptyGroups = useGeneratorStore((state) => state.emptyGroups)
  const groupOrder = useGeneratorStore((state) => state.groupOrder)
  const setGroupOrder = useGeneratorStore((state) => state.setGroupOrder)
  const removeGroup = useGeneratorStore((state) => state.removeGroup)
  const setRequestOrder = useGeneratorStore((state) => state.setRequestOrder)
  const renameGroup = useGeneratorStore((state) => state.renameGroup)

  // Groups are derived from the requests, so which one is being renamed can't
  // live on the group itself.
  const [editedGroup, setEditedGroup] = useState<string | null>(null)

  // Groups created by hand only show up while they hold no requests, after
  // that the requests themselves put them in the list. The requests arrive
  // sorted by `groupOrder`, but those empty groups are added here, so the
  // order has to be applied to the whole list.
  const groups = useMemo(
    () =>
      sortByGroupOrder(
        [
          ...usedGroups,
          ...emptyGroups
            .filter((name) => !usedGroups.some((group) => group.id === name))
            .map((name) => ({ id: name, name })),
        ],
        groupOrder,
        (group) => group.id
      ).map((group) => ({ ...group, isEditing: group.id === editedGroup })),
    [usedGroups, emptyGroups, groupOrder, editedGroup]
  )

  // `id` is the current name, so a differing `name` means it was renamed.
  function handleUpdateGroup(group: Group) {
    setEditedGroup(group.isEditing ? group.id : null)

    if (!group.isEditing && group.name !== group.id) {
      renameGroup(group.id, group.name)
    }
  }

  const recordingError = useGeneratorStore((state) => state.recordingError)

  const hasExcludedRequests = useGeneratorStore(
    (state) => state.excludedRequests.length > 0
  )
  const restoreExcludedRequests = useGeneratorStore(
    (state) => state.restoreExcludedRequests
  )

  const allowlist = useGeneratorStore((store) => store.allowlist)

  const setShowAllowlistDialog = useGeneratorStore(
    (store) => store.setShowAllowlistDialog
  )

  const requestWithHighlights = useHighlightRequestChanges(filteredRequests)

  // A fresh function here defeats `memo` on WebLogView, which then renders
  // every group and every row on any change above it.
  const handleRemoveGroup = useCallback(
    ({ name }: Group) => removeGroup(name),
    [removeGroup]
  )

  // Built once for the whole list. Every row needs the request it was generated
  // from to tell whether a rule changed it, and looking that up from the store
  // per row re-ran the request filter a few hundred times per store write.
  const originalRequests = useMemo(
    () => new Map(requests.map((request) => [request.id, request])),
    [requests]
  )

  // Saves the whole listed order, keyed the way the selector sorts by:
  // occurrence key for recorded requests, id for manual ones.
  const handleMoveRequest = useCallback(
    (activeId: string, overId: string) => {
      const ids = requests.map((request) => request.id)
      const from = ids.indexOf(activeId)
      const to = ids.indexOf(overId)

      if (from === -1 || to === -1) {
        return
      }

      const recorded = useGeneratorStore.getState().requests
      const keys = exclusionKeys(recorded)
      const keyById = new Map(recorded.map((r, index) => [r.id, keys[index]!]))

      setRequestOrder(
        arrayMove(ids, from, to).map((id) => keyById.get(id) ?? id)
      )
    },
    [requests, setRequestOrder]
  )

  const listContext = useMemo(
    () => ({
      selectedRuleInstance,
      originalRequests,
      disabledRequestIds,
      onMoveRequest: handleMoveRequest,
    }),
    [
      selectedRuleInstance,
      originalRequests,
      disabledRequestIds,
      handleMoveRequest,
    ]
  )

  if (recordingError !== null && !hasManualRequests) {
    return (
      <EmptyMessage
        px="4"
        message="The selected recording could not be loaded, select another one from the dropdown"
        action={
          <RecordingSelector error onChangeRecording={onChangeRecording} />
        }
      ></EmptyMessage>
    )
  }

  if (allRequests.length === 0 && !hasManualRequests) {
    return (
      <EmptyMessage
        px="4"
        message="Select a recording from the dropdown, add a request by hand, or import a Postman collection or LoadRunner script"
        action={
          <Flex gap="2" align="center">
            <RecordingSelector onChangeRecording={onChangeRecording} />
            <AddRequestButton variant="soft" />
            <ImportPostmanButton variant="soft" />
            <PostmanSyncButton variant="soft" />
            <ImportVuGenButton variant="soft" />
          </Flex>
        }
      />
    )
  }

  if (allowlist.length === 0 && !hasManualRequests) {
    return (
      <EmptyMessage
        px="4"
        message="Get started by selecting hosts you'd like to work on"
        action={
          <Button onClick={() => setShowAllowlistDialog(true)}>
            <GlobeIcon />
            Select hosts
          </Button>
        }
      />
    )
  }

  if (
    filteredRequests.length === 0 &&
    filter.trim() === '' &&
    hasExcludedRequests
  ) {
    return (
      <EmptyMessage
        px="4"
        message="Every request was removed from the test"
        action={
          <Button onClick={restoreExcludedRequests}>
            <Undo2Icon />
            Restore removed requests
          </Button>
        }
      />
    )
  }

  if (filteredRequests.length === 0 && filter.trim() === '') {
    return (
      <EmptyMessage
        px="4"
        message="Selected hosts generated only static requests, enable static assets or select different hosts"
        action={
          <Button onClick={() => setShowAllowlistDialog(true)}>
            <GlobeIcon />
            Select hosts
          </Button>
        }
      />
    )
  }

  return (
    <Flex direction="column" height="100%">
      <Header
        filter={filter}
        filterAllData={filterAllData}
        setFilter={setFilter}
        setFilterAllData={setFilterAllData}
        onChangeRecording={onChangeRecording}
      />

      <ScrollArea scrollbars="vertical">
        <Box px="3" pb="3">
          <RequestListProvider value={listContext}>
            <WebLogView
              requests={requestWithHighlights}
              selectedRequestId={selectedRequest?.id}
              onSelectRequest={onSelectRequest}
              groups={groups}
              filter={filter}
              groupVariant="card"
              onUpdateGroup={handleUpdateGroup}
              onRemoveGroup={handleRemoveGroup}
              onReorderGroups={setGroupOrder}
              ListComponent={RequestTable}
            />
          </RequestListProvider>
        </Box>
      </ScrollArea>
    </Flex>
  )
}
