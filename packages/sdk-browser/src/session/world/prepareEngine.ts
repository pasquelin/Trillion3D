import { families } from '../host/families.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { keepWorldDevice, pageDeviceDrawn } from './sharedDevice.ts'
import { pageHidden, pageShown } from './pageLeave.ts'
import { warmOpening } from './runtimeParts.ts'
import type { WorldLoading } from './loading/state.ts'
import type { WorldOptions } from './options.ts'

/** What `prepareEngine` hands back: when the engine is prepared, and what it does meanwhile. */
export interface EnginePreparation {
  /** Settles once every program is compiled and all but the device and its programs given back;
   *  at once where there is nothing to prepare (a world draws already, no document). Never
   *  rejects: what fails here fails again in the world, which says it. */
  readonly ready: Promise<void>
  /** The step under way and its count, as a world's loading says them (`world.loading`); `null`
   *  before it starts and once it ended. */
  readonly loading: WorldLoading | null
}

const NOTHING: EnginePreparation = Object.freeze({ ready: Promise.resolve(), loading: null })

/** Each preparation by the device it prepares (the page's) or the engine's device it keeps. */
const preparations = new WeakMap<object, EnginePreparation>()

/**
 * Prepares the engine before any world: asks for the WebGPU device the worlds will draw on and
 * compiles on it every program a world of `options` draws its first image with, so a world created
 * after it opens without compiling them again — a first image waits only for its own content. Under
 * `'auto'` it compiles at the levels such a world opens with — the hardware benchmark's result kept
 * for the adapter, else the level drawn while it measures —, and runs no benchmark itself. The
 * device is kept until the first world takes it or the page is hidden, and while the preparation
 * runs, whatever world comes and goes meanwhile. Call it at page start,
 * while the person reads or picks a project; it never blocks, and a second call prepares nothing
 * more.
 * @param options - The options the world will be created with (`createWorld`): its quality and
 *   settings choose the programs; left out, the defaults'. `device` prepares the page's own.
 * @example prepareEngine({ quality: { preset: 'fine' } })
 * // later: createWorld('viewer', { quality: { preset: 'fine' } })
 */
export function prepareEngine(options: WorldOptions = {}): EnginePreparation {
  if (!globalThis.document) return NOTHING
  const { device } = options
  if (device) return pageDeviceDrawn(device) ? NOTHING : preparationOn(device, device, options)
  if (pageHidden()) return afterShown(options)
  const kept = keepWorldDevice()
  if (!kept) return NOTHING
  const granted = kept.ready.then(() => kept.gpuDevice)
  return preparationOn(kept.key, granted, options, kept.preparing)
}

/** A preparation asked on a hidden page: made once the page is shown, the device kept from then. */
function afterShown(options: WorldOptions): EnginePreparation {
  let shown: EnginePreparation | undefined
  const ready = pageShown().then(() => (shown = prepareEngine(options)).ready)
  return {
    ready,
    get loading() {
      return shown?.loading ?? null
    },
  }
}

/** The preparation of `key`, made on the `device` it settles with where none was; a new one handed
 *  to `holding`, which holds the device until it settles. */
function preparationOn(
  key: object,
  device: GPUDevice | Promise<GPUDevice | undefined>,
  options: WorldOptions,
  holding?: (settled: Promise<void>) => void,
) {
  const known = preparations.get(key)
  if (known) return known
  const state = { loading: null as WorldLoading | null }
  const ready = (async () => {
    await yieldToEventLoop() // the page's own task ends first
    const granted = await device
    if (!granted) return
    // What prepares is the session's code (`prepareEngineCode.ts`), which it opens one with: all its
    // opening loads is asked beside it, never after.
    warmOpening('engine' in options)
    await (await families.session.load()).preparedOn(granted, options, state)
  })()
    .catch(() => {})
    .finally(() => void (state.loading = null))
  const preparation: EnginePreparation = {
    ready,
    get loading() {
      return state.loading
    },
  }
  holding?.(ready)
  preparations.set(key, preparation)
  return preparation
}
