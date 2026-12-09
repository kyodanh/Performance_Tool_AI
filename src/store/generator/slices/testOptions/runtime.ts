import { DEFAULT_RUNTIME_SETTINGS } from '@/schemas/generator'
import { RuntimeSettings } from '@/types/testOptions'
import { ImmerStateCreator } from '@/utils/typescript'

interface State {
  runtime: RuntimeSettings
}

interface Actions {
  setRuntime: (runtime: RuntimeSettings) => void
}

export type RuntimeStore = State & Actions

export const createRuntimeSlice: ImmerStateCreator<RuntimeStore> = (set) => ({
  runtime: DEFAULT_RUNTIME_SETTINGS,
  setRuntime: (runtime) =>
    set((state) => {
      state.runtime = runtime
    }),
})
