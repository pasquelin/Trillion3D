// Generated scenes under the shadows' filtered read (no ray, the default), side by side in one world, drawn in three fresh
// worlds, a device each: with the edge test (`'test'`, the engine's), with the sixteen taps alone
// (`'taps'`) and with the test's answers swapped (`'flip'`). Each world frames the scenes in turn, settles, and its
// suns' and local lights' masks are read back word for word. The test's masks against the taps': every word the same.
// Against the swapped answers': the pixels whose window the test answered, without a tap — the suns' alone, the local
// lights' pass taking no test (`projectionWgsl.ts`, `traceDeps`).
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import {
  edgeProofText,
  type EdgeProof,
} from '../../../packages/sdk-browser/src/lighting/shadows/vsm/trace/edgeProof.fixture.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import { settleBy } from '../world/proofWorld.ts'
import { openedDevice } from './perLightShadowPage.ts'

// The runtime of each world, read for its masks.
const runtime = keepWorldRuntime()

const WIDTH = 400,
  HEIGHT = 225

const floor = (side: number) => {
  const mesh = object.mesh(
    geometry.box(side, 0.2, side),
    material.meshStandard({ color: '#c9bba5' }),
  )
  mesh.position.set(0, -0.1, 0)
  return mesh
}
const block = (w: number, h: number, d: number, at: [number, number, number]) => {
  const mesh = object.mesh(geometry.box(w, h, d), material.meshStandard({ color: '#a8784c' }))
  mesh.position.set(...at)
  return mesh
}
const sun = (at: [number, number, number]) => {
  const made = light.directional({ intensity: 3, castShadow: true })
  made.position.set(...at)
  return made
}
/** Four hundred pebbles, flattened balls of 8 cm on a jittered grid 8 m across round (`x`, `z`), as the open world's bed. */
const pebbles = (x: number, z: number) => {
  const shape = geometry.sphere(0.08, 12, 12)
  const stone = material.meshStandard({ color: '#9d8f7c' })
  return Array.from({ length: 400 }, (_, k) => {
    const mesh = object.mesh(shape, stone)
    const [i, j] = [(k % 20) - 9.5, Math.floor(k / 20) - 9.5]
    const [dx, dz] = [0.4 * i + 0.12 * Math.sin(7 * k), 0.4 * j + 0.12 * Math.cos(5 * k)]
    mesh.position.set(x + dx, 0.03, z + dz)
    mesh.scale.set(1.2, 0.7, 1)
    return mesh
  })
}
/** Eight shadowed point lamps on a ring 6 m round (`x`, `z`), 1.4 m high, reaching 9 m: the open world's. */
const lamps = (x: number, z: number) =>
  Array.from({ length: 8 }, (_, k) => {
    const turn = (k / 8) * TAU
    const position: [number, number, number] = [x + 6 * Math.cos(turn), 1.4, z + 6 * Math.sin(turn)]
    const color = k % 2 ? '#ffb45e' : '#8ec5ff'
    return light.point({ color, intensity: 14, distance: 9, position })
  })

/** The generated scenes, side by side in one world under one sun: what each sets out, and the camera's place and aim
 *  that frames it. */
const SCENES = {
  /** A block's shadow on a floor, its edge across the view. */
  softEdge: {
    casters: () => [block(2, 2, 2, [0, 1, 0])],
    camera: [
      [4, 6, 8],
      [0, 0, 0],
    ],
  },
  /** A wall standing on the floor, the sun lighting both: the concave crease where they meet, lit. */
  litCrease: {
    casters: () => [block(14, 5, 0.4, [60, 2.5, -2])],
    camera: [
      [61, 2.5, 6],
      [60, 0.6, -2],
    ],
  },
  /** The floor receding 200 m under a row of posts: the clipmap's levels change across the view. */
  levelSeam: {
    casters: () => Array.from({ length: 25 }, (_, k) => block(1, 3, 1, [-58, 1.5, -8 * k])),
    camera: [
      [-60, 4, 6],
      [-59, 0, -50],
    ],
  },
  /** A spot's shadow of a block, the spot above it: a local light's map. */
  localLight: {
    casters: () => {
      const spot = light.spot({
        color: '#ffd4a3',
        intensity: 900,
        intensityUnits: 'candelas',
        distance: 30,
        outerConeAngle: 0.7,
        innerConeAngle: 0.3,
        position: [118.5, 6, 1.5],
        castShadow: true,
      })
      spot.lookAt(120, 0, 0)
      return [block(1.2, 1.2, 1.2, [120, 0.6, 0]), spot]
    },
    camera: [
      [121.5, 4.2, 7.5],
      [120, 0.3, 0],
    ],
  },
  /** The pebbles under a ring of eight lamps, the sun over them: several shadowed local lights at a pixel. */
  lampRing: {
    casters: () => [...pebbles(-150, 80), ...lamps(-150, 80)],
    camera: [
      [-147.8, 0.9, 83.2],
      [-151, 0, 79],
    ],
  },
}
export type SceneName = keyof typeof SCENES

/** The words of a mask's every texel, `channels` a texel, read by a kernel (its formats hold no copy). */
async function maskWords(
  device: GPUDevice,
  texture: GPUTexture,
  kind: 'f32' | 'u32',
  channels: number,
) {
  const view = texture.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 })
  const read =
    kind === 'f32' ? 'bitcast<vec4u>(textureLoad(mask,id.xy,0))' : 'textureLoad(mask,id.xy,0)'
  const code = `@group(0) @binding(0) var mask:texture_2d<${kind}>;
@group(0) @binding(1) var<storage,read_write> words:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(mask);
 if(any(id.xy>=size)){return;}
 let texel=${read};
 for(var c=0u;c<${channels}u;c++){words[(id.y*size.x+id.x)*${channels}u+c]=texel[c];}
}`
  const pipeline = device.createComputePipeline(autoKernel(device.createShaderModule({ code })))
  const groups = [ceilDiv(texture.width, 8), ceilDiv(texture.height, 8)] as const
  const bytes = texture.width * texture.height * channels * 4
  return computeReadback(device, pipeline, bytes, groups, { inputs: [view], words: 'u32' })
}

const CHANNELS = { r32uint: 1, rg32uint: 2, rgba32uint: 4 } as const

type Masks = { suns: number[]; locals: number[]; channels: number }

/** The masks of every scene, framed in turn and settled, drawn in a fresh world under the switch `mode`. */
async function masksOf(mode: EdgeProof) {
  // The shaders the world's device makes take the proof's edge test (`edgeProof.fixture.ts`).
  const device = GPUDevice.prototype
  const made = device.createShaderModule
  device.createShaderModule = function (descriptor) {
    return made.call(this, { ...descriptor, code: edgeProofText(descriptor.code, mode) })
  }
  const canvas = document.createElement('canvas')
  canvas.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px;display:block`
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    exposureMethod: 'manual',
    exposureApplyPhysicalCamera: false,
    freezeTemporalSequences: true,
  } as Parameters<typeof createWorld>[1])
  try {
    await world.ready
    world.exposure = 1
    world.scene.background = math.color('#15171d')
    world.camera.far = 400
    world.scene.add(
      floor(500),
      sun([6, 10, 4]),
      light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.5 }),
    )
    for (const { casters } of Object.values(SCENES))
      for (const caster of casters()) world.scene.add(caster)
    const opened = await openedDevice(world)
    if (!opened) throw new Error(`${mode}: no device`)
    const masks = {} as Record<SceneName, Masks>
    for (const [scene, { camera }] of Object.entries(SCENES) as [
      SceneName,
      (typeof SCENES)[SceneName],
    ][]) {
      world.camera.position.set(...(camera[0] as [number, number, number]))
      world.camera.lookAt(...(camera[1] as [number, number, number]))
      world.camera.updateMatrixWorld(true)
      const held = await settleBy(opened, () => {
        world.render()
        return lastFrameOf(world)
      })
      if (!held) throw new Error(`${scene} (${mode}): the view did not hold`)
      await world.awaitPages()
      const mask = runtime()?.lights.vsm?.mask
      if (!mask) throw new Error(`${scene} (${mode}): no shadow mask`)
      const channels = mask.locals ? CHANNELS[mask.localFormat] : 0
      masks[scene] = {
        suns: await maskWords(opened, mask.suns, 'f32', 1),
        locals: mask.locals ? await maskWords(opened, mask.locals, 'u32', channels) : [],
        channels,
      }
    }
    return masks
  } finally {
    world.dispose()
    canvas.remove()
    device.createShaderModule = made
  }
}

/** Words that differ between two masks, and pixels that do (`channels` words a pixel). */
const apart = (a: number[], b: number[], channels: number) => {
  let words = 0
  const pixels = new Set<number>()
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) {
      words++
      pixels.add(Math.floor(i / channels))
    }
  return { words, pixels: pixels.size }
}

/** The pixels whose local lights' mask holds two shares or more that let light through: four bits a light, `channels`
 *  words a pixel (`maskFormat.ts`). */
const twoLightsOf = (words: number[], channels: number) => {
  let pixels = 0
  for (let at = 0; channels > 0 && at < words.length; at += channels) {
    let lights = 0
    for (let c = 0; c < channels; c++)
      for (let word = words[at + c]!; word !== 0; word >>>= 4) if (word & 15) lights++
    if (lights >= 2) pixels++
  }
  return pixels
}

/** Each scene's reading: the words compared, those the test's masks differ by from the taps', the pixels it answered
 *  without a tap and their share of the view, and the pixels two local lights or more reach. */
export async function read() {
  const [tested, taps, flipped] = [
    await masksOf('test'),
    await masksOf('taps'),
    await masksOf('flip'),
  ]
  return (Object.keys(SCENES) as SceneName[]).map((scene) => {
    const [t, a, f] = [tested[scene], taps[scene], flipped[scene]]
    const pixels = t.suns.length
    const answered = {
      suns: apart(t.suns, f.suns, 1).pixels,
      locals: t.channels ? apart(t.locals, f.locals, t.channels).pixels : 0,
    }
    return {
      scene,
      pixels,
      words: t.suns.length + t.locals.length,
      sizes: [t.suns.length, a.suns.length, t.locals.length, a.locals.length],
      differing: {
        suns: apart(t.suns, a.suns, 1).words,
        locals: apart(t.locals, a.locals, Math.max(1, t.channels)).words,
      },
      answered,
      share: { suns: answered.suns / pixels, locals: answered.locals / pixels },
      twoLights: twoLightsOf(t.locals, t.channels),
    }
  })
}
