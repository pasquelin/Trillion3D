// Page of the proof of the water's tiles (`water-tiles.gpu.ts`): each case's water over a bed of stripes that a read out of place
// would move, drawn with its passes over the tiles alone, then over whole copies of the scene, twice.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { onGrantedDevices } from '../../kit/device/grantedDevices.ts'
import { inTurn } from '../../kit/turns.ts'
import { frame, HELD_LIGHT, type World } from '../world/appendProof.ts'
import {
  WATER_COPY_PASS,
  WATER_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { CANVAS, CASES, DEPTH, FIELD, type Block, type TilesCase } from './waterTilesCases.ts'
import { flat, shown } from './waterTargetSizePage.ts'

const block = ({ size, at, color }: Block) => {
  const mesh = object.mesh(geometry.box(...size), material.meshBasic({ color }))
  mesh.position.set(...at)
  return mesh
}

/** Water of index 1.33 that scatters and absorbs a little of every colour. */
function water(rough = 0.05) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(0.0005, 0.001, 0.0015))
  g.output('absorptionCoefficients', g.constant(0.004, 0.002, 0.001))
  g.output('roughness', g.constant(rough))
  g.output('refraction', g.constant(1.33))
  return material.meshStandard({ graph: g })
}

/** Stripes of the bed, across one way then the other. */
const stripes = () =>
  Array.from({ length: 48 }, (_, i) => {
    const at = (i % 24) * 0.5 - 6,
      shade = 0.15 + 0.7 * ((i * 7) % 11) * 0.09
    return i < 24
      ? block({ size: [0.16, 0.04, 14], at: [at, -DEPTH, 0], color: [shade, 0.5, 0.2] })
      : block({ size: [14, 0.06, 0.16], at: [0, -DEPTH, at], color: [0.2, shade, 0.6] })
  })

async function draw(world: World, kase: TilesCase, tiled: boolean) {
  world.thinWater = {
    ...kase.settings,
    thinWaterReflectionTemporal: false,
    thinWaterTiledSceneColorCopy: tiled,
  }
  // Where it looks from first: a camera left at the surface would have the scene copied whole.
  world.camera = camera.perspective({ fov: FIELD })
  world.camera.position.set(...kase.eye)
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 2] }))
  world.scene.add(flat(60, 60, [0, -DEPTH, 0], material.meshBasic({ color: [0.3, 0.28, 0.2] })))
  for (const mesh of stripes()) world.scene.add(mesh)
  for (const standing of kase.blocks ?? []) world.scene.add(block(standing))
  for (const { size, at, rough } of kase.waters) world.scene.add(flat(...size, at, water(rough)))
  await frame(world, { eye: [...kase.eye], at: [...kase.at] })
}

const recorded: ReturnType<typeof recordPassLabels>[] = []
const passesOf = (label: string) =>
  recorded.reduce((sum, { counts }) => sum + (counts.get(`render ${label}`) ?? 0), 0)

/** The picture of a case, its sequences frozen, and how many passes copied or laid the water's scene for each that shaded the water. */
async function picture(name: string, tiled: boolean, watch: ReturnType<typeof watchDevices>) {
  const [copied, shaded] = [passesOf(WATER_COPY_PASS), passesOf(WATER_PASS)]
  const image = await shown(name, CANVAS, 1, watch, (world) => draw(world, CASES[name]!, tiled), {
    ...HELD_LIGHT,
    ...(CASES[name]!.reflected && { reflectionQuality: 'ultra' }),
  })
  return {
    ...image,
    copies: (passesOf(WATER_COPY_PASS) - copied) / (passesOf(WATER_PASS) - shaded),
  }
}

/** Each case over its tiles, over whole copies, then over whole copies again: what one more run moves by itself. */
export async function run() {
  const watch = watchDevices(() => false)
  onGrantedDevices((device) => void recorded.push(recordPassLabels(device)))
  const pictures = Object.keys(CASES).flatMap((name) =>
    [true, false, false].map((tiled) => ({ name, tiled })),
  )
  return {
    images: await inTurn(pictures, ({ name, tiled }) => picture(name, tiled, watch)),
  }
}
