// Page of the proof of the water's targets (`water-target-size.gpu.ts`): a world drawn below its display, at a size whose
// sides are no multiple of eight, seen straight down: an unlit floor with two bars near the image's right and bottom
// edges, once dry, then under thin water of each case's settings. Each world's canvas is read whole, with the size it was
// drawn at, the water's passes it encoded and what its device said.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld, frame, type World } from '../world/appendProof.ts'
import type { WorldSettings } from '../world/proofWorld.ts'
import { STEADY_FILM, sunSteps } from './waterSunSteps.ts'
import {
  BAR,
  BARS,
  CASES,
  EYE,
  FLOOR,
  FOG,
  VIEWS,
  WATER,
  type TargetSizeCase,
} from './waterTargetSizeCases.ts'

/** A horizontal rectangle of `width` by `depth` metres centred on (`x`, `y`, `z`), facing up, worn with `paint`. */
export function flat(width: number, depth: number, [x, y, z]: readonly number[], paint: Material) {
  const mesh = object.mesh(geometry.plane(width, depth), paint)
  mesh.rotation.x = -HALF_PI
  mesh.position.set(x!, y!, z!)
  return mesh
}

/** Pure water of index `index`, absorbing `absorption` per centimetre and scattering `scattering`, nothing by default, polished; `specular` 0 mirrors no light either. */
export function waterMaterial(
  absorption: readonly [number, number, number],
  index: number,
  scattering = 0,
  specular?: number,
) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(scattering, scattering, scattering))
  g.output('absorptionCoefficients', g.constant(...absorption))
  g.output('roughness', g.constant(0.05))
  g.output('refraction', g.constant(index))
  if (specular !== undefined) g.output('specular', g.constant(specular))
  return material.meshStandard({ graph: g })
}

/** The floor and its bars in `world`, under the water and the fog of `kase`, dry and clear where it is none. */
function build(world: World, kase: TargetSizeCase | undefined) {
  world.film = STEADY_FILM
  const bar = material.meshBasic({ color: BAR }),
    middle = BARS.thick / 2
  world.scene.add(
    light.directional({ intensity: 2, position: [6, 6, 0] }),
    flat(80, 80, [0, 0, 0], material.meshBasic({ color: FLOOR })),
    flat(BARS.thick, 80, [BARS.right + middle, 0.01, 0], bar),
    flat(80, BARS.thick, [0, 0.01, BARS.bottom + middle], bar),
  )
  if (!kase) return
  if (kase.fog)
    world.scene.sky = {
      ...{ sun: false, atmosphere: false, clouds: false, skyLight: false },
      heightFog: FOG as { color: [number, number, number]; density: number },
    }
  world.thinWater = { thinWaterReflection: 'disabled', ...kase.settings }
  world.scene.add(flat(40, 40, [0, WATER.height, 0], waterMaterial(WATER.absorption, WATER.index)))
}

/** What a world showed: its canvas (RGBA, bottom row first), the size its image was drawn at, the water's passes and
 *  what its device refused; or why it drew none. */
export interface Shown {
  name: string
  errors: string[]
  passes: string[]
  failed?: string
  canvas?: readonly number[]
  drawn?: readonly (number | null | undefined)[]
  pixels?: number[]
}

/** The world of `kase` on the display `view`, the dry floor where there is none, drawn until its image is held, at the
 *  scale it starts from then at the display's own where the case names one. */
function show(
  name: string,
  view: keyof typeof VIEWS,
  kase: TargetSizeCase | undefined,
  watch: ReturnType<typeof watchDevices>,
): Promise<Shown> {
  const { scale, canvas } = VIEWS[view],
    look = { eye: [0, EYE, 0], at: [0, 0, 0] }
  return shown(name, canvas, kase?.from ?? scale, watch, async (world) => {
    build(world, kase)
    world.camera.up.set(0, 0, -1)
    await frame(world, look)
    if (kase?.from) {
      world.renderScale = scale
      await frame(world, look)
    }
  })
}

/** A world of its own on a display of `size`, at the scale `renderScale`, that `draw` fills and draws until its image is held:
 *  what it shows then. `settings` are the world's besides. */
export async function shown(
  name: string,
  size: readonly [number, number],
  renderScale: number,
  watch: ReturnType<typeof watchDevices>,
  draw: (world: World) => Promise<void>,
  settings: WorldSettings = {},
): Promise<Shown> {
  const { world, canvas, ready } = flatWorld('#000000', { ...settings, renderScale }, size)
  ;(canvas as unknown as { readable: boolean }).readable = true
  const heard = () => {
    const { errors, passes } = watch.take()
    return { errors, passes: passes.filter((label) => label.startsWith('Trillion3D water')) }
  }
  try {
    await ready
    await draw(world)
    const pixels = [...(await canvasImage(world))],
      { width, height } = world.canvas,
      last = lastFrameOf(world)
    const drawn = [last?.renderWidth, last?.renderHeight]
    return { name, canvas: [width, height], drawn, pixels, ...heard() }
  } catch (error) {
    return { name, failed: String(error), ...heard() }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The dry floor of each display, then each case, one world each; then the steps of the separated sun and the mask. */
export async function run() {
  const watch = watchDevices(() => false)
  return {
    dry: await inTurn(['corner', 'odd'] as const, (view) => show(view, view, undefined, watch)),
    wet: await inTurn(Object.entries(CASES), ([name, kase]) =>
      show(name, kase.view ?? 'corner', kase, watch),
    ),
    sun: await sunSteps(watch),
  }
}
