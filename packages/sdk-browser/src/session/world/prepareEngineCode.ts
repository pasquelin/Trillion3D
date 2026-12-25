import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { holdKeptPipelines, lingerPipelines } from '../../gpu/core/pipelineCache.ts'
import { holdUntilOpened } from './sharedDevice.ts'
import type { WorldLoading } from './loading/state.ts'
import type { WorldOptions } from './options.ts'
import { openWorld } from './world.ts'

/** The side of the canvas a preparation draws on, pixels: no program depends on its size, and its
 *  targets weigh next to nothing. */
const PREPARED_SIDE = 64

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
export async function preparedOn(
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
