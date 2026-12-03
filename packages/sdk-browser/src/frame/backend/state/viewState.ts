import { viewKey } from './viewKey.ts'

/** Each stage that keeps a state by view, registered once as its module loads: its release of a
 *  view's state, and, where its state holds targets, its count of the bytes a view's state holds,
 *  both by the view's key. */
const stages: { release(key: object): boolean; count?(key: object): number }[] = []

/** The count of the bytes a stage's state holds for a view's key, by its `bytes`: none where the
 *  view holds no state. */
const countOf =
  <T extends object>(held: WeakMap<object, T>, bytes: (state: T) => number) =>
  (key: object) => {
    const state = held.get(key)
    return state ? bytes(state) : 0
  }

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
    if (!state) return false
    held.delete(key)
    dispose(state)
    return true
  }
  stages.push({
    release,
    count: bytes && countOf(held, bytes),
  })
  return {
    /** The view's state, none before the stage made it. */
    get: (gpu: { viewKey?: object }): T | undefined => held.get(viewKey(gpu)),
    /** Keeps `state` as the view's; the one it replaces is not released. */
    set(gpu: { viewKey?: object }, state: T) {
      held.set(viewKey(gpu), state)
    },
    /** The view's state let go (`dispose`) and forgotten: whether it held one. A view with no key
     *  of its own held none, and is given none. */
    release: (gpu: { viewKey?: object }) => !!gpu.viewKey && release(gpu.viewKey),
  }
}

/** Releases the state every stage kept for the view of `gpu` (`viewState`). */
export function disposeViewStates(gpu: { viewKey?: object }) {
  const key = viewKey(gpu)
  for (const stage of stages) stage.release(key)
}

/** The bytes the states of the view of `gpu` hold, as each stage that counts them says
 *  (`viewState`'s `bytes`): read without giving the view a key, 0 for one that has none. */
export function viewStateBytes(gpu: { viewKey?: object }) {
  const key = gpu.viewKey
  if (!key) return 0
  let sum = 0
  for (const stage of stages) if (stage.count) sum += stage.count(key)
  return sum
}
