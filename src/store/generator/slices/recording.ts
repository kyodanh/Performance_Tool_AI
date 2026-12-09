import { DEFAULT_GROUP_NAME } from '@/constants'
import { PostmanLink } from '@/schemas/generator/v3/manualRequests'
import { ProxyData } from '@/types'
import { requestKey } from '@/utils/thinkTime'
import { ImmerStateCreator } from '@/utils/typescript'

import {
  extractUniqueJsonPaths,
  shouldResetAllowList,
  shouldShowAllowListDialog,
} from './recording.utils'

interface State {
  requests: ProxyData[]
  // Requests added by hand instead of coming from the recording. Kept apart
  // from `requests` because loading a recording replaces that list wholesale.
  manualRequests: ProxyData[]
  // Groups created by hand that hold no requests yet. Only a place to move
  // requests into, so they are not saved with the generator file.
  emptyGroups: string[]
  // The order groups run in, by name. Set by dragging groups in the request
  // list; groups missing from it keep the order their requests give them.
  groupOrder: string[]
  // The order requests run in, by occurrence key (recorded) or id (manual).
  // Set by dragging requests in the list; applied before `groupOrder`.
  requestOrder: string[]
  // Recorded requests removed from the test, by `requestKey`. Kept as keys
  // rather than ids so the removal survives reloading the recording.
  excludedRequests: string[]
  // Requests shown in the list but left out of the script. Recorded ones by
  // occurrence key, manual ones by id.
  disabledRequests: string[]
  // Recorded requests edited by hand, by the occurrence key from
  // `exclusionKeys`. Keyed for the same reason as `excludedRequests`: a
  // recording repeats the same method and URL, so `requestKey` alone would put
  // one row's edited body on every identical request.
  requestOverrides: Record<string, ProxyData>
  // Recorded requests moved to another group, by the occurrence key from
  // `exclusionKeys`. A recording repeats the same request across groups, so a
  // move cannot be keyed by `requestKey` like an override is - that would drag
  // every identical request along with the one that was moved.
  groupMoves: Record<string, string>
  // Group renames, from the name in the recording to the current one. Renaming
  // a recorded request in place would be undone by the next recording load.
  groupRenames: Record<string, string>
  recordingPath: string
  recordingError: unknown
  allowlist: string[]
  showAllowlistDialog: boolean
  includeStaticAssets: boolean
  // The Postman collection the manual requests follow, when connected.
  postman: PostmanLink | undefined
}

interface Actions {
  setRecordingPath: (path: string) => void
  setRecording: (recording: ProxyData[]) => void
  setRecordingError: (error: unknown) => void
  addManualRequest: (request: ProxyData) => void
  replaceImportedRequests: (
    source: NonNullable<ProxyData['source']>,
    requests: ProxyData[]
  ) => void
  // Applies a Postman sync: the merged list, and requests gone from Postman
  // switched off rather than deleted so they stay one click from use.
  applyPostmanSync: (requests: ProxyData[], removedIds: string[]) => void
  setPostman: (postman: PostmanLink | undefined) => void
  clearPostmanChanges: () => void
  updateManualRequest: (id: string, request: ProxyData) => void
  removeManualRequest: (id: string) => void
  toggleExcludedRequest: (key: string) => void
  toggleDisabledRequest: (key: string) => void
  setRequestOverride: (key: string, request: ProxyData) => void
  clearRequestOverride: (key: string) => void
  setRequestGroup: (occurrenceKey: string, group: string) => void
  clearRequestGroup: (occurrenceKey: string) => void
  restoreExcludedRequests: () => void
  addGroup: (name: string) => void
  renameGroup: (from: string, to: string) => void
  removeGroup: (name: string) => void
  setGroupOrder: (order: string[]) => void
  setRequestOrder: (order: string[]) => void
  resetRecording: () => void
  setAllowlist: (value: string[]) => void
  setIncludeStaticAssets: (value: boolean) => void
  setShowAllowlistDialog: (value: boolean) => void
}

export type PreGeneratedJsonPaths = {
  requestJsonPaths: string[]
  responseJsonPaths: string[]
}
export type RecordingSliceStore = State &
  Actions & {
    metadata: PreGeneratedJsonPaths
  }

export const createRecordingSlice: ImmerStateCreator<RecordingSliceStore> = (
  set
) => ({
  metadata: {
    requestJsonPaths: [],
    responseJsonPaths: [],
  },
  requests: [],
  manualRequests: [],
  postman: undefined,
  emptyGroups: [],
  groupOrder: [],
  requestOrder: [],
  excludedRequests: [],
  disabledRequests: [],
  requestOverrides: {},
  groupMoves: {},
  groupRenames: {},
  recordingPath: '',
  recordingError: null,
  allowlist: [],
  includeStaticAssets: false,
  showAllowlistDialog: false,
  setRecordingPath: (path: string) =>
    set((state) => {
      state.recordingPath = path
    }),
  setRecording: (requests: ProxyData[]) =>
    set((state) => {
      if (shouldResetAllowList({ requests, allowList: state.allowlist })) {
        state.allowlist = []
      }

      if (
        shouldShowAllowListDialog({
          previousRequests: state.requests,
          requests,
          allowList: state.allowlist,
        })
      ) {
        state.showAllowlistDialog = true
      }

      state.requests = requests

      const { requestJsonPaths, responseJsonPaths } =
        extractUniqueJsonPaths(requests)

      state.metadata = {
        requestJsonPaths,
        responseJsonPaths,
      }
    }),
  setRecordingError: (error: unknown) =>
    set((state) => {
      state.recordingError = error
    }),
  addManualRequest: (request: ProxyData) =>
    set((state) => {
      state.manualRequests.push(request)
    }),
  // Re-importing a script means the script changed, so its previous requests
  // are stale. Only that importer's own requests go, hand-added ones stay.
  replaceImportedRequests: (source, requests) =>
    set((state) => {
      // Generators saved before requests carried `source` hold untagged rows a
      // previous import left behind, and dropping every untagged row would
      // take the hand-written ones with it. A row the incoming script imports
      // again is the stale copy by definition, so match those by key.
      const imported = new Set(requests.map(requestKey))
      const kept = state.manualRequests.filter(
        (request) =>
          request.source !== source &&
          !(request.source === undefined && imported.has(requestKey(request)))
      )
      const removed = new Set(
        state.manualRequests
          .filter((request) => !kept.includes(request))
          .map(({ id }) => id)
      )

      state.manualRequests = [...kept, ...requests]
      state.disabledRequests = state.disabledRequests.filter(
        (key) => !removed.has(key)
      )
    }),
  applyPostmanSync: (requests, removedIds) =>
    set((state) => {
      state.manualRequests = requests
      state.disabledRequests = [
        ...new Set([...state.disabledRequests, ...removedIds]),
      ]
    }),
  setPostman: (postman) =>
    set((state) => {
      state.postman = postman
    }),
  clearPostmanChanges: () =>
    set((state) => {
      state.manualRequests.forEach((request) => {
        delete request.postmanChange
      })
    }),
  updateManualRequest: (id: string, request: ProxyData) =>
    set((state) => {
      const index = state.manualRequests.findIndex(
        (manualRequest) => manualRequest.id === id
      )

      if (index !== -1) {
        // The edit form only knows the request itself: keep what it can't
        // see (comment, importer source, Postman link) instead of dropping it.
        state.manualRequests[index] = {
          ...state.manualRequests[index],
          ...request,
        }
      }
    }),
  removeManualRequest: (id: string) =>
    set((state) => {
      state.manualRequests = state.manualRequests.filter(
        (request) => request.id !== id
      )
    }),
  toggleExcludedRequest: (key: string) =>
    set((state) => {
      state.excludedRequests = state.excludedRequests.includes(key)
        ? state.excludedRequests.filter((excluded) => excluded !== key)
        : [...state.excludedRequests, key]
    }),
  toggleDisabledRequest: (key: string) =>
    set((state) => {
      state.disabledRequests = state.disabledRequests.includes(key)
        ? state.disabledRequests.filter((disabled) => disabled !== key)
        : [...state.disabledRequests, key]
    }),
  setRequestOverride: (key: string, request: ProxyData) =>
    set((state) => {
      state.requestOverrides[key] = request
    }),
  clearRequestOverride: (key: string) =>
    set((state) => {
      delete state.requestOverrides[key]
    }),
  setRequestGroup: (occurrenceKey: string, group: string) =>
    set((state) => {
      state.groupMoves[occurrenceKey] = group
    }),
  clearRequestGroup: (occurrenceKey: string) =>
    set((state) => {
      delete state.groupMoves[occurrenceKey]
    }),
  restoreExcludedRequests: () =>
    set((state) => {
      state.excludedRequests = []
    }),
  addGroup: (name: string) =>
    set((state) => {
      if (!state.emptyGroups.includes(name)) {
        state.emptyGroups.push(name)
      }
    }),
  renameGroup: (from: string, to: string) =>
    set((state) => {
      // Requests loaded from a recording have no group of their own when the
      // HAR has no pageref, so they answer to the default name.
      const rename = (request: ProxyData) => {
        if ((request.group || DEFAULT_GROUP_NAME) === from) {
          request.group = to
        }
      }

      state.requests.forEach(rename)
      state.manualRequests.forEach(rename)
      // Follow any earlier rename of the same group, so the mapping always
      // points from the recorded name to the current one.
      Object.keys(state.groupRenames).forEach((recorded) => {
        if (state.groupRenames[recorded] === from) {
          state.groupRenames[recorded] = to
        }
      })
      state.groupRenames[from] = to
      Object.values(state.requestOverrides).forEach(rename)
      // Moves already name a current group, so a later rename has to rewrite
      // them rather than being applied on top through `groupRenames`.
      Object.keys(state.groupMoves).forEach((key) => {
        if (state.groupMoves[key] === from) {
          state.groupMoves[key] = to
        }
      })
      state.emptyGroups = state.emptyGroups.map((group) =>
        group === from ? to : group
      )
      state.groupOrder = state.groupOrder.map((group) =>
        group === from ? to : group
      )
    }),
  removeGroup: (name: string) =>
    set((state) => {
      state.emptyGroups = state.emptyGroups.filter((group) => group !== name)
      state.groupOrder = state.groupOrder.filter((group) => group !== name)
    }),
  setGroupOrder: (order: string[]) =>
    set((state) => {
      state.groupOrder = order
    }),
  setRequestOrder: (order: string[]) =>
    set((state) => {
      state.requestOrder = order
    }),
  resetRecording: () =>
    set((state) => {
      state.requests = []
      state.emptyGroups = []
      state.groupOrder = []
      state.requestOrder = []
      state.allowlist = []
      state.excludedRequests = []
      state.disabledRequests = []
      state.requestOverrides = {}
      state.groupMoves = {}
      state.recordingPath = ''
    }),
  setAllowlist: (value) =>
    set((state) => {
      state.allowlist = value
    }),
  setIncludeStaticAssets: (value) =>
    set((state) => {
      state.includeStaticAssets = value
    }),

  setShowAllowlistDialog: (value) =>
    set((state) => {
      state.showAllowlistDialog = value
    }),
})
