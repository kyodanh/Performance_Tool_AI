import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'

import { DEFAULT_RUNTIME_SETTINGS } from '@/schemas/generator'
import { ProxyData } from '@/types'
import { GeneratorFileData } from '@/types/generator'
import { exhaustive } from '@/utils/typescript'

import {
  createRecordingSlice,
  createRulesSlice,
  createTestDataSlice,
  createTestOptionsSlice,
  RecordingSliceStore,
  RulesSliceStore,
  TestDataStore,
  TestOptionsStore,
} from './slices'
import { createScriptDataSlice, ScriptDataStore } from './slices/script'

export interface GeneratorStore
  extends
    RecordingSliceStore,
    RulesSliceStore,
    TestDataStore,
    TestOptionsStore,
    ScriptDataStore {
  setGeneratorFile: (
    generatorFile: GeneratorFileData,
    recording?: ProxyData[]
  ) => void
  resetGeneratorFile: () => void
}

export const useGeneratorStore = create<GeneratorStore>()(
  immer((set, ...rest) => ({
    ...createRecordingSlice(set, ...rest),
    ...createRulesSlice(set, ...rest),
    ...createTestDataSlice(set, ...rest),
    ...createTestOptionsSlice(set, ...rest),
    ...createScriptDataSlice(set, ...rest),
    setGeneratorFile: ({
      options: {
        thinkTime,
        loadProfile,
        thresholds,
        cloud,
        rendezvous,
        loops,
        httpTimeout,
        runtime,
      },
      testData: { variables, files },
      recordingPath,
      rules,
      allowlist,
      manualRequests,
      excludedRequests,
      disabledRequests,
      requestOverrides,
      groupMoves,
      groupRenames,
      groupOrder,
      requestOrder,
      includeStaticAssets,
      scriptName,
      wizardUsed,
      postman,
    }) =>
      set((state) => {
        state.selectedRuleId = null
        // options
        state.sleepType = thinkTime.sleepType
        state.timing = thinkTime.timing
        state.thinkTimeOverrides = thinkTime.overrides ?? {}
        state.rendezvous = rendezvous ?? {}
        state.loops = loops ?? {}
        state.loadZones = cloud.loadZones
        state.thresholds = thresholds
        state.httpTimeout = httpTimeout
        state.runtime = runtime ?? DEFAULT_RUNTIME_SETTINGS
        state.executor = loadProfile.executor
        switch (loadProfile.executor) {
          case 'ramping-vus':
            state.stages = loadProfile.stages
            break
          case 'shared-iterations':
            state.iterations = loadProfile.iterations
            state.vus = loadProfile.vus
            break
          default:
            exhaustive(loadProfile)
        }
        // data
        state.variables = variables
        state.files = files
        // recording
        state.recordingPath = recordingPath
        state.allowlist = allowlist
        state.manualRequests = manualRequests
        state.postman = postman
        // Older generator files predate the field, and so does any main
        // process still running from before it existed.
        state.excludedRequests = excludedRequests ?? []
        state.disabledRequests = disabledRequests ?? []
        state.requestOverrides = requestOverrides ?? {}
        state.groupMoves = groupMoves ?? {}
        state.groupRenames = groupRenames ?? {}
        state.groupOrder = groupOrder ?? []
        state.requestOrder = requestOrder ?? []
        state.emptyGroups = []

        state.includeStaticAssets = includeStaticAssets
        state.scriptName = scriptName
        state.wizardUsed = wizardUsed
        // rules
        state.rules = rules
        state.previewOriginalRequests = false
      }),
    resetGeneratorFile: () =>
      set(() => {
        return useGeneratorStore.getInitialState()
      }),
  }))
)
