// A plain that rises to dunes, under one lamp that casts, drawn as its pages land and held; its image,
// then the image of the same view once every shadow page was drawn again: the lamp moved, held, put
// back where it was and held. What a page kept from the load's coarse clusters shows apart from the
// second image is a shadow nothing casts.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { buffer } from '../../../packages/sdk-core/src/world/buffer/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { clamp, smoothstep } from '../../../packages/math/src/scalar/reals.ts'
import { openedDevice, proofWorld, settleBy, type WorldSettings } from '../world/proofWorld.ts'

type World = ReturnType<typeof createWorld>

/** Half the side of the ground, the radius its flat part holds and the cells along a side: large
 *  enough for several levels of detail. */
const HALF = 420,
  FLAT = 62,
  CELLS = 160

/** The ground's height: flat about the centre, dunes past `FLAT`. */
const heightAt = (x: number, z: number) =>
  smoothstep(clamp((length2(x, z) - FLAT) / 130, 0, 1)) *
  (9 + 6 * Math.sin(x / 31) * Math.cos(z / 23) + 2 * Math.sin(x / 9 + z / 13))

function ground() {
  const side = CELLS + 1,
    position = new Float32Array(side * side * 3),
    index = new Uint32Array(CELLS * CELLS * 6)
  for (let j = 0, k = 0, at = 0; j < side; j++)
    for (let i = 0; i < side; i++, k++) {
      const x = ((2 * i) / CELLS - 1) * HALF,
        z = ((2 * j) / CELLS - 1) * HALF
      position.set([x, heightAt(x, z), z], k * 3)
      if (i === CELLS || j === CELLS) continue
      index.set([k, k + side, k + 1, k + 1, k + side, k + side + 1], at)
      at += 6
    }
  const shape = geometry.createBuffer({
    position: buffer.float32(position, 3),
    index: buffer.uint32(index, 1),
  })
  shape.computeVertexNormals()
  return shape
}

const LAMPS = {
  sun: () => light.directional({ intensity: 3, position: [-90, 80, 70], castShadow: true }),
  spot: () =>
    light.spot({
      // About the sun's light on the flat, 200 m away.
      intensity: 1.5e5,
      intensityUnits: 'candelas',
      distance: 600,
      outerConeAngle: 0.9,
      innerConeAngle: 0.7,
      position: [-90, 160, 70],
      castShadow: true,
    }),
}
export type LampName = keyof typeof LAMPS

/** Nothing that keeps a history of its own beside the shadow: two images of one state are equal. */
const SETTINGS = {
  exposureMethod: 'manual',
  exposureApplyPhysicalCamera: false,
  freezeTemporalSequences: true,
  bounce: false,
  ambientOcclusionIntensity: 0,
  viewProbes: false,
  reflectionQuality: 'off',
  contactShadowLength: 0,
}

/** `world` drawn as it comes until its view holds; its image, none when it never held. */
async function heldImage(world: World, device: GPUDevice) {
  const held = await settleBy(device, () => (world.render(), lastFrameOf(world)))
  return held && Uint8Array.from(await sessionOf(world).capture())
}

/** One load under `lamp`: how far the held image lies from the one whose shadow pages were all
 *  drawn again; `redraws` false is the engine without the cure (`shadowInvalidateOnLodDelta`). */
async function loadOf(lamp: LampName, redraws: boolean) {
  const { world, close } = proofWorld(
    { ...SETTINGS, shadowInvalidateOnLodDelta: redraws } as WorldSettings,
    [640, 360],
  )
  try {
    await world.ready
    const mesh = object.mesh(ground(), material.meshStandard({ color: '#c8b48a', roughness: 1 })),
      caster = LAMPS[lamp]()
    world.scene.add(mesh, caster, light.hemisphere({ intensity: 0.5 }))
    world.camera.far = 1200
    world.camera.position.set(0, 60, 95)
    world.camera.lookAt(0, 0, -10)
    world.camera.updateMatrixWorld(true)
    const device = await openedDevice(world)
    const loaded = await heldImage(world, device)
    caster.position.x += 0.5
    const moved = await heldImage(world, device)
    caster.position.x -= 0.5
    const redrawn = await heldImage(world, device)
    if (!loaded || !moved || !redrawn) return { held: false, differing: 0, maxChannelError: 0 }
    const { differentPixels, maxChannelError } = compareImages(loaded, redrawn, { alpha: false })
    return { held: true, differing: differentPixels, maxChannelError }
  } finally {
    close()
  }
}

export async function run() {
  const readings = {} as Record<
    LampName,
    Record<'cured' | 'kept', Awaited<ReturnType<typeof loadOf>>>
  >
  for (const lamp of Object.keys(LAMPS) as LampName[])
    readings[lamp] = { cured: await loadOf(lamp, true), kept: await loadOf(lamp, false) }
  return readings
}
