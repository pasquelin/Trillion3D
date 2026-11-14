// Page of the graph edits proof (`graph-edits.gpu.ts`): a world draws graph materials — a box
// transparent (`runEdits`), cut and moved by its graph under a sun that casts shadows on a floor
// (`runCutEdits`), a post-process material over the image (`runPostEdits`), the sun's light function
// (`runLightFunctionEdits`) —, then gives each a graph of a new shape `ROUNDS` times — a material
// edited node by node —, each drawn until the compiles it asked landed and its image settled; after
// each, the collector run until the device holds no more pipelines nor modules of a program than
// after the first edit (twenty turns at most), the pipelines the device keeps and those an owner or
// the engine holds are read (`pipelinesKept`), and its modules alive that hold a material's program
// (`programModulesLive`). Then the shapes before the last are given back: the compiles that asks
// are counted. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { pipelinesSettled } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import {
  pipelinesKept,
  programModulesLive,
} from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../../packages/sdk-browser/src/gpu/core/sessionHandle.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { changed, flatWorld, type Look, type World } from './appendProof.ts'

/** The graphs of new shapes given in turn. */
const ROUNDS = 10
/** The edits that fill what keeps the shapes before: the classes a census released, standing two
 *  censuses before they are let go (`LET_GO`, `materials/graph/surfaceClasses.ts`). */
const WARM = 4
/** Before and above the box. */
const LOOK: Look = { eye: [0, 2, 4], at: [0, 0, 0] }

type Graph = ReturnType<typeof material.graph>

/** A transparent surface graph of a shape of its own: a red tint times a noise of `seed`'s scale,
 *  half opaque. */
export function shaped(seed: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(0.9, 0.2, 0.2), g.noise({ scale: 1 + seed })))
  g.output('opacity', g.constant(0.5))
  return g
}

/** Stripes along the first texture axis, `4 + seed` of them, of graph `g`: read by the rasters,
 *  which have no world position. */
const stripesOf = (g: Graph, seed: number) =>
  g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(4 + seed)))

/** An opaque surface graph of a shape of its own, cut in `seed`'s stripes: what the visibility and
 *  the shadow maps' rasters hold the program of. */
function cutShaped(seed: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.2, 0.6, 0.9))
  g.output('opacityMask', stripesOf(g, seed))
  return g
}

/** An opaque surface graph of a shape of its own, its vertices pushed up along `seed`'s stripes:
 *  what the visibility, the tessellation and the motion vectors hold the program of. */
function movedShaped(seed: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.9, 0.6, 0.2))
  g.output('worldPositionOffset', g.multiply(g.constant(0, 0.05, 0), stripesOf(g, seed)))
  return g
}

/** A lit world that holds its image as the shadow proofs' do: its sequences frozen, its exposure
 *  fixed, no occlusion, reflection nor bounce gathering over the frames. */
const HELD_LIGHT = {
  freezeTemporalSequences: true,
  exposureMethod: 'manual',
  exposureApplyPhysicalCamera: false,
  ambientOcclusionIntensity: 0,
  reflectionQuality: 'off',
} as Parameters<typeof flatWorld>[1]

/** The pipelines `device` is asked to compile from now on, counted. */
function countCompiles(device: GPUDevice) {
  const counted = { compiles: 0, labels: [] as string[] }
  const target = device as unknown as Record<string, (descriptor: never) => Promise<unknown>>
  for (const name of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const make = target[name].bind(device)
    target[name] = (descriptor: never) => (
      counted.compiles++,
      counted.labels.push(String((descriptor as { label?: string }).label)),
      make(descriptor)
    )
  }
  return counted
}

/** `world` drawn until the compiles its device was asked landed and its image settled. */
export async function settled(world: World, device: GPUDevice, image: string) {
  image = await changed(world, image, LOOK)
  for (let landing = pipelinesSettled(device); landing; landing = pipelinesSettled(device))
    await landing
  return changed(world, image, LOOK)
}

/** The sun of a lit proof. */
type Sun = ReturnType<typeof light.directional>

/** What a proof edits: `stage` adds it to `world` — the `at`th of `of`, under `sun` where lit —,
 *  `give` gives it a graph of shape `seed`. */
type Edited = {
  stage(world: World, at: number, of: number, sun?: Sun): void
  give(seed: number): void
}

/** A box worn with `paint`, given graphs of `shape` in turn, casting its shadow where `casts`. */
const boxEdited = (
  paint: ReturnType<typeof material.meshStandard>,
  shape: (seed: number) => Graph,
  casts = true,
): Edited => ({
  stage(world, at, of) {
    const box = object.mesh(geometry.box(0.8, 0.8, 0.8), paint)
    box.position.x = (at - (of - 1) / 2) * 1.2
    box.castShadow = casts
    world.scene.add(box)
  },
  give: (seed) => void (paint.graph = shape(seed)),
})

/** A post-process material over the image: the image times a shade of `seed`'s. */
function postEdited(): Edited {
  const paint = material.postProcess({})
  return {
    stage: (world) => void world.effects.blendables.add(paint),
    give(seed) {
      const g = material.graph('postProcess')
      const image = g.channel(g.sceneTexture('postProcessInput0'), 'rgb')
      g.output('emissive', g.multiply(image, g.constant(1 - seed / 100)))
      paint.graph = g
    },
  }
}

/** The sun's light function, in `seed`'s stripes. */
function lightFunctionEdited(): Edited {
  const paint = material.lightFunction({})
  return {
    stage: (_world, _at, _of, sun) => void (sun!.lightFunction = paint),
    give(seed) {
      const g = material.graph('lightFunction')
      g.output('emissive', g.multiply(g.constant(1, 1, 1), stripesOf(g, seed)))
      paint.graph = g
    },
  }
}

/** What a proof reads after an edit: the pipelines the device keeps and holds (`pipelinesKept`),
 *  and its modules alive that hold a material's program (`programModulesLive`). */
type Read = { kept: number; held: number; modules: number }

/** A world on the proofs' canvas, lit by a sun casting its shadow on a floor where `lit` — the
 *  surface cache's bounce on where `bounce`, its lights evaluating their light functions apart from
 *  the atlas (`lightFunctionBounce` off: `standaloneMask.ts`) —, `parts` staged on it. */
async function stagedWorld(parts: readonly Edited[], lit: boolean, bounce: boolean) {
  const apart = bounce ? { lightFunctionBounce: false } : {}
  const opened = flatWorld('#000000', lit ? { ...HELD_LIGHT, ...apart } : {})
  const { world } = opened
  await opened.ready
  let sun: Sun | undefined
  if (lit) {
    world.bounce = bounce
    world.scene.add(
      (sun = light.directional({ intensity: 3, position: [3, 8, 5], castShadow: true })),
    )
    const floor = object.mesh(geometry.plane(8, 8), material.meshStandard({ color: '#808080' }))
    floor.rotation.x = -HALF_PI
    floor.position.y = -0.6
    world.scene.add(floor)
  }
  for (const part of parts) part.give(0)
  for (const [at, part] of parts.entries()) part.stage(world, at, parts.length, sun)
  return opened
}

/** What the device keeps and holds after each edit of `parts`, each given a graph of its shape in
 *  turn, and the compiles the shapes before the last asked, given back. */
async function edited(parts: readonly Edited[], lit: boolean, bounce = false) {
  const { world, canvas } = await stagedWorld(parts, lit, bounce)
  try {
    let image = await changed(world, '', LOOK)
    const device = sessionOf(world).gpuDevice!
    const shared = sharedGpuDevice(device)
    const read = (): Read => ({ ...pipelinesKept(shared), modules: programModulesLive(shared) })
    const give = (seed: number) => parts.forEach((part) => part.give(seed))
    const kept: Read[] = []
    let lastEdit = 0
    for (let round = 1; round <= ROUNDS; round++) {
      lastEdit = performance.now()
      give(round)
      image = await settled(world, device, image)
      // The collector run till nothing grew past the warm edits — its twenty turns through them.
      const warm = kept[WARM - 1]
      await collectUntil(
        () => {
          const now = read()
          return !!warm && now.held <= warm.held && now.modules <= warm.modules
        },
        20,
        20,
      )
      kept.push(read())
    }
    // The last edit's shape let go since: kept a while by the device (`LINGER_MS`).
    const sinceLastEdit = performance.now() - lastEdit
    const counted = countCompiles(device)
    give(ROUNDS - 1)
    await settled(world, device, image)
    return {
      kept,
      back: counted.compiles,
      labels: counted.labels,
      sinceLastEdit,
      warm: WARM,
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** A transparent box edited in turn. */
export const runEdits = () =>
  edited(
    [
      boxEdited(
        material.meshStandard({ color: '#ffffff', transparent: true, opacity: 0.5 }),
        shaped,
      ),
    ],
    false,
  )

/** Under a sun, a box cut by its graph casting its shadow on a floor, and one its graph moves —
 *  casting none: a moved caster's shadow is drawn again at every frame —, edited in turn. */
export const runCutEdits = () =>
  edited(
    [
      boxEdited(material.meshStandard({ color: '#ffffff', alphaTest: 0.5 }), cutShaped),
      boxEdited(material.meshStandard({ color: '#ffffff' }), movedShaped, false),
    ],
    true,
  )

/** A post-process material over the image, and a box beneath, edited in turn. */
export const runPostEdits = () =>
  edited([postEdited(), boxEdited(material.meshStandard({ color: '#ffffff' }), shaped)], false)

/** The sun's light function, over a box and the floor, edited in turn: drawn into the atlas the
 *  image reads, and apart from it for the surface cache's bounce. */
export const runLightFunctionEdits = () =>
  edited(
    [lightFunctionEdited(), boxEdited(material.meshStandard({ color: '#ffffff' }), cutShaped)],
    true,
    true,
  )
