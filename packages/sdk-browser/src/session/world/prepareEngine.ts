import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { holdKeptPipelines, lingerPipelines } from '../../gpu/core/pipelineCache.ts'
import { holdUntilOpened, keepWorldDevice, pageDeviceDrawn } from './sharedDevice.ts'
import { pageHidden, pageShown } from './pageLeave.ts'
import type { WorldLoading } from './loading/state.ts'
import type { WorldOptions } from './options.ts'
import { openWorld } from './world.ts'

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

/** The side of the canvas a preparation draws on, pixels: no program depends on its size, and its
 *  targets weigh next to nothing. */
const PREPARED_SIDE = 64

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
    if (granted) await preparedOn(granted, options, state)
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

/** The scene a preparation draws: one mesh of the default material under a sun that casts
 *  shadows, what a world's first image binds besides its own content. */
function preparedScene() {
  const shape = geometry.box(1, 1, 1),
    surface = material.meshStandard()
  const nodes = [
    object.mesh(shape, surface),
    light.directional({ intensity: 3, position: [4, 5, 2], castShadow: true }),
  ]
  return { nodes, dispose: () => (shape.dispose(), surface.dispose()) }
}

/**
 * The world's own opening, for a world of `options` on `device`, on a canvas of no page: its
 * session prepared and its first image drawn (`world.awaitPages`), every compile in flight landed
 * (`pipelinesSettled`) through the device's caches (`pipelineCache.ts`), then the world disposed —
 * its buffers and textures with it. The world is a preparation's (`openWorld`, `prepares`): its
 * image shown to none, its `'auto'` measures nothing. The pipelines its session held are held for
 * the first session a world opens on the device (`holdKeptPipelines`, `holdUntilOpened`), then
 * linger as any let go; held by none where a world opened its session meanwhile, which holds what
 * it binds. No second list of programs: what the world compiles is what any world of `options`
 * compiles.
 */
async function preparedOn(
  device: GPUDevice,
  options: WorldOptions,
  state: { loading: WorldLoading | null },
) {
  const owner = {}
  // A world's session opened before the preparation ends binds what it needs: nothing held for it.
  let opened = false
  holdUntilOpened(device, () => {
    opened = true
    lingerPipelines(owner)
  })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PREPARED_SIDE
  const world = openWorld(
    canvas,
    {
      ...options,
      device,
      interactive: false,
      controls: 'none',
      physics: false,
      loadingIndicator: false,
      signal: undefined,
    },
    undefined,
    true,
  )
  const unheard = world.onLoading((loading) => void (state.loading = loading))
  const scene = preparedScene()
  for (const node of scene.nodes) world.scene.add(node)
  world.camera.position.set(0, 1.5, 4)
  world.camera.lookAt(0, 0.5, 0)
  try {
    // A device lost or given back meanwhile (the page hidden) ends the preparation.
    const lost = device.lost.then(() => true)
    if (await Promise.race([world.awaitPages().then(() => false), lost])) return
    for (let left = pipelinesSettled(device); left; left = pipelinesSettled(device)) await left
    if (!opened) holdKeptPipelines(device, owner)
  } finally {
    unheard()
    world.dispose()
    scene.dispose()
  }
}
