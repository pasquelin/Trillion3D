import { viewKey } from './viewKey.ts'

const releasers: ((key: object) => void)[] = []
/** The bytes each stage that counts them holds for a view's key. */
const counters: ((key: object) => number)[] = []

/**
 * The state a stage keeps for each view (`viewKey`): made by the stage at the first image of a view,
 * read and replaced through the view's gpu group, and released with the view — `dispose` runs on the
 * state when it is released or replaced (`release`), and the registry registers it once, so that the
 * release of a view's passes (`disposeViewStates`) lists no stage by name. States are released in the
 * order their stages were first loaded. A stage whose state holds targets gives `bytes`: the view's
 * bytes count them (`viewStateBytes`), its funding and metrics with them.
 */
export function viewState<T extends object>(
  dispose: (state: T) => void,
  bytes?: (state: T) => number,
) {
  const held = new WeakMap<object, T>()
  const release = (key: object) => {
    const state = held.get(key)
    if (!state) return
    held.delete(key)
    dispose(state)
  }
  releasers.push(release)
  if (bytes)
    counters.push((key) => {
      const state = held.get(key)
      return state ? bytes(state) : 0
    })
  return {
    /** The view's state, none before the stage made it. */
    get: (gpu: { viewKey?: object }): T | undefined => held.get(viewKey(gpu)),
    /** Keeps `state` as the view's; the one it replaces is not released. */
    set(gpu: { viewKey?: object }, state: T) {
      held.set(viewKey(gpu), state)
    },
    /** The view's state let go (`dispose`) and forgotten. */
    release: (gpu: { viewKey?: object }) => release(viewKey(gpu)),
  }
}

/** Releases the state every stage kept for the view of `gpu` (`viewState`). */
export function disposeViewStates(gpu: { viewKey?: object }) {
  const key = viewKey(gpu)
  for (const release of releasers) release(key)
}

/** The bytes the states of the view of `gpu` hold, as each stage that counts them says
 *  (`viewState`'s `bytes`): read without giving the view a key, 0 for one that has none. */
export function viewStateBytes(gpu: { viewKey?: object }) {
  const key = gpu.viewKey
  if (!key) return 0
  let sum = 0
  for (const count of counters) sum += count(key)
  return sum
}
