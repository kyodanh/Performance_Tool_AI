import { vi } from 'vitest'

import {
  DEFAULT_HTTP_TIMEOUT,
  DEFAULT_RUNTIME_SETTINGS,
} from '@/schemas/generator'
import { GeneratorStore } from '@/store/generator'
import { GeneratorFileData } from '@/types/generator'

export function createGeneratorData(
  data?: Partial<GeneratorFileData>
): GeneratorFileData {
  return {
    allowlist: [],
    manualRequests: [],
    groupMoves: {},
    groupRenames: {},
    groupOrder: [],
    requestOrder: [],
    includeStaticAssets: false,
    options: {
      loadProfile: {
        executor: 'ramping-vus',
        stages: [],
      },
      thinkTime: {
        sleepType: 'groups',
        timing: {
          type: 'fixed',
          value: 1,
        },
      },
      rendezvous: {},
      loops: {},
      thresholds: [],
      httpTimeout: DEFAULT_HTTP_TIMEOUT,
      cloud: {
        loadZones: {
          distribution: 'even',
          zones: [],
        },
      },
    },
    recordingPath: '',
    excludedRequests: [],
    disabledRequests: [],
    requestOverrides: {},
    rules: [],
    scriptName: 'script.js',
    testData: {
      variables: [],
      files: [],
    },
    version: '3.0',
    wizardUsed: false,
    ...data,
  }
}

export function createGeneratorState(
  state?: Partial<GeneratorStore>
): GeneratorStore {
  return {
    metadata: {
      requestJsonPaths: [],
      responseJsonPaths: [],
    },
    httpTimeout: DEFAULT_HTTP_TIMEOUT,
    setHttpTimeout: vi.fn(),
    runtime: DEFAULT_RUNTIME_SETTINGS,
    setRuntime: vi.fn(),
    addRule: vi.fn(),
    setRules: vi.fn(),
    cloneRule: vi.fn(),
    deleteRule: vi.fn(),
    toggleEnableRule: vi.fn(),
    rules: [],
    previewOriginalRequests: false,
    swapRules: vi.fn(),
    updateRule: vi.fn(),
    setPreviewOriginalRequests: vi.fn(),

    includeStaticAssets: false,
    setIncludeStaticAssets: vi.fn(),

    scriptName: 'script.js',
    setScriptName: vi.fn(),

    wizardUsed: false,
    setWizardUsed: vi.fn(),

    recordingPath: '',
    recordingError: null,
    setRecordingPath: vi.fn(),
    setRecordingError: vi.fn(),
    setGeneratorFile: vi.fn(),
    resetGeneratorFile: vi.fn(),
    resetRecording: vi.fn(),
    setRecording: vi.fn(),

    allowlist: [],
    setAllowlist: vi.fn(),
    showAllowlistDialog: false,
    setShowAllowlistDialog: vi.fn(),

    selectedRuleId: '',
    setSelectedRuleId: vi.fn(),

    executor: 'ramping-vus',
    setExecutor: vi.fn(),

    iterations: 1,
    setIterations: vi.fn(),

    requests: [],
    manualRequests: [],
    postman: undefined,
    applyPostmanSync: vi.fn(),
    setPostman: vi.fn(),
    clearPostmanChanges: vi.fn(),
    addManualRequest: vi.fn(),
    replaceImportedRequests: vi.fn(),
    updateManualRequest: vi.fn(),
    removeManualRequest: vi.fn(),
    excludedRequests: [],
    disabledRequests: [],
    toggleExcludedRequest: vi.fn(),
    toggleDisabledRequest: vi.fn(),
    restoreExcludedRequests: vi.fn(),
    requestOverrides: {},
    groupMoves: {},
    groupRenames: {},
    setRequestOverride: vi.fn(),
    clearRequestOverride: vi.fn(),
    setRequestGroup: vi.fn(),
    clearRequestGroup: vi.fn(),
    emptyGroups: [],
    groupOrder: [],
    requestOrder: [],
    setGroupOrder: vi.fn(),
    setRequestOrder: vi.fn(),
    addGroup: vi.fn(),
    renameGroup: vi.fn(),
    removeGroup: vi.fn(),

    sleepType: 'groups',
    setSleepType: vi.fn(),

    thinkTimeOverrides: {},
    setThinkTimeOverride: vi.fn(),

    rendezvous: {},
    toggleRendezvous: vi.fn(),

    loops: {},
    setLoop: vi.fn(),

    stages: [],
    setStages: vi.fn(),

    timing: {
      type: 'fixed',
      value: 1,
    },
    setTiming: vi.fn(),

    variables: [],
    files: [],
    setVariables: vi.fn(),
    setFiles: vi.fn(),

    vus: 1,
    setVus: vi.fn(),

    thresholds: [],
    setThresholds: vi.fn(),

    loadZones: {
      distribution: 'even',
      zones: [],
    },
    setLoadZones: vi.fn(),
    setLoadProfile: vi.fn(),

    ...state,
  }
}
