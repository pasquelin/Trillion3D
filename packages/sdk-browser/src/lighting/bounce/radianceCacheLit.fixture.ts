// Shared builders of the radiance cache's hit lighting state tests: the holder, the lists, the kernels and the lit attempt.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { tracedOf } from '../../modules/bounce/cache/radianceCache.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { cacheLitResourcesFor } from '../../modules/bounce/cache/cacheHitLit.ts'
import { traceLitOrCards, type CacheLitHolder } from '../../modules/bounce/cache/cacheLitState.ts'

export const holder = (over: Partial<CacheLitHolder> = {}): CacheLitHolder => ({
  hitLit: undefined,
  litRefusal: undefined,
  litRefusedSets: new WeakSet(),
  litWord: undefined,
  litWanted: false,
  ...over,
})
export const lists = () => {
  const calls: string[] = []
  return { calls, dispose: () => calls.push('disposed') } as never
}
/** Kernels that stand for one set, whose compile goes through the states a test names. */
export const kernelsAt = (state: 'compiling' | 'refused' | 'ready') => ({
  ready: state === 'ready',
  pending: state === 'compiling',
})
export const settle = (
  kernels: { ready: boolean; pending: boolean },
  state: Parameters<typeof kernelsAt>[0],
) => Object.assign(kernels, kernelsAt(state))
/** One lit attempt as the update makes it, on a ledger of `limit` bytes: the marked atlas first, the lists once it is held, the plain trace after a refusal. */
export function litAttempt(limit: number) {
  const { device } = fakeDevice()
  installGpuDeviceLedger(device, { limit: () => limit })
  const calls = { admit: 0 }
  const group = () => ({})
  const state = {
    ...holder(),
    device,
    traceAtlas: undefined,
    temp: undefined,
    smallTemp: 0,
    smallTrace: 0,
    tracedGroups: group,
    splatGroup: group,
    litGroups: group,
  } as unknown as Parameters<typeof tracedOf>[0]
  const storage = { shape: { light: WORD_LIGHT_FORMAT } } as never
  const traced = (hitLit: boolean) => ({ hitLit, pipeline: () => 'pipeline' }) as never
  const lit = {
    kernels: { traced: traced(true) } as never,
    hit: {} as never,
    admit: () => {
      calls.admit++
      return (state.hitLit = cacheLitResourcesFor(device, state.hitLit, 8))
    },
  }
  const through = (marked: boolean) =>
    tracedOf(
      state,
      {} as never,
      storage,
      {} as never,
      {} as never,
      traced(marked),
      8,
      marked ? lit : undefined,
    )
  const out = traceLitOrCards(
    state,
    8,
    1000,
    () => through(true),
    () => through(false) ?? ({} as { splat?: unknown; lit?: unknown }),
  )
  return { state, out, calls }
}
