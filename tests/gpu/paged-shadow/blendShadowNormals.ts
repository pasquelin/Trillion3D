// What the blended receiver's proof reads of the normals where its undenoised front mask parts from the opaque one (#1679,
// `blendShadowPage.ts`, `Readings.parted`): the opaque surfaces' normal (the surface colours' normal layer) and the front layer's
// (its normals target), each read by a kernel that loads them — no copy of a target the engine does not let copy —, and how far
// apart they lie: their angle, their components' gaps in half-float steps, and the shift of a ray's origin the normal bias makes of
// that gap (`pagedShadowNormalOffsetLength`: the bias of `shadowNormalBias`, 0.5 mm a metre of distance over the inverse tangent
// of the half field of view, at the receiver's distance from the camera).
import { keepTextures, layerOf, type Made } from '../reflections/glassDump.ts'
import { DEG2RAD, RAD2DEG } from '../../../packages/math/src/constants.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'

/** The labels of the opaque surfaces' colours and of the front layer's targets, with the suffix a view's resources may carry. */
const COLOURS = /^Trillion3D surface colours( @t3d:\d+)?$/
const FRONT = /^Trillion3D reflection front layer( @t3d:\d+)?$/
/** The depth pyramid's level 0: its opaque depth (layer 0) and its transparents' front depth (layer 1, a step behind). */
const LEVEL0 = /^Trillion3D Hi-Z level 0( @t3d:\d+)?$/
/** The opaque surfaces' words (their flags, layer 0) and lobes, which the projection reads its receiver from (`blendShadowReceiver.ts`). */
const WORDS = /^Trillion3D surface words( @t3d:\d+)?$/
const LOBES = /^Trillion3D physical lobes( @t3d:\d+)?$/
/** The surface colours' normal layer (`SURFACE_COLOUR_LAYERS.normal`). */
const NORMAL_LAYER = 1

/** The receiver's normal offset length (metres): the default bias over a metre (0.5 mm), its distance from the camera (0.8 m), over
 *  the inverse tangent of the half field of view (55°), held to the floor (0.2 mm). */
const OFFSET = Math.max(0.0002, (0.0005 * 0.8) / (1 / Math.tan((55 / 2) * DEG2RAD)))

/** The textures `device` makes from now on that the normals are read from, kept on a list while `follow` asks. */
export function followNormals(device: GPUDevice) {
  const made: Made[] = []
  let on = false
  keepTextures(
    device,
    (label) => [COLOURS, FRONT, LEVEL0, WORDS, LOBES].some((test) => test.test(label)),
    () => (on ? made : undefined),
  )
  return {
    /** Keeps what the next engine makes, the list emptied. */
    follow() {
      made.length = 0
      on = true
    },
    /** Keeps nothing more. */
    stop() {
      made.length = 0
      on = false
    },
    /** The floats of the newest target `test` names, at layer `layer`: three a texel. */
    async read(test: (made: Made) => boolean, layer: number) {
      const texture = made.findLast(test)?.texture
      if (!texture) return undefined
      const words = await layerOf(device, texture, layer, 'f32')
      const f = new Float32Array(words.buffer)
      return { width: texture.width, at: (i: number) => [f[4 * i], f[4 * i + 1], f[4 * i + 2]] }
    },
    /** The four words of each texel of the newest target `test` names, at layer `layer`; throws where none was made. */
    async words(test: (made: Made) => boolean, layer: number, name: string) {
      const texture = made.findLast(test)?.texture
      if (!texture) throw new Error(`blendShadowNormals: no ${name} target was made since follow()`)
      const words = await layerOf(device, texture, layer, 'u32')
      const { width, height } = texture
      return {
        width,
        height,
        at: (x: number, y: number) =>
          Array.from(words.subarray(4 * (y * width + x), 4 * (y * width + x) + 4)),
      }
    },
  }
}

/** The opaque surfaces' normal layer, and the front layer's normals target (half floats, four channels). */
export const OPAQUE_NORMALS = (m: Made) => COLOURS.test(m.label)
export const OPAQUE_LAYER = NORMAL_LAYER
export const FRONT_NORMALS = (m: Made) => FRONT.test(m.label) && m.texture.format === 'rgba16float'
/** The depth pyramid's level 0 (its opaque depth in layer 0, its front depth in layer 1). */
export const DEPTHS = (m: Made) => LEVEL0.test(m.label)
/** The opaque surfaces' words (flags in layer 0), their lobes, and the front layer's flags (one layer, unlike its four-layer rays). */
export const OPAQUE_WORDS = (m: Made) => WORDS.test(m.label)
export const OPAQUE_LOBES = (m: Made) => LOBES.test(m.label)
export const FRONT_FLAGS = (m: Made) =>
  FRONT.test(m.label) && m.texture.format === 'r32uint' && m.texture.depthOrArrayLayers === 1

/** How far behind its surface the front pass writes the front depth into the pyramid (`frontStageWgsl.ts`'s `FRONT_BEHIND`). */
const FRONT_BEHIND = 1 - 1 / 1024

/** A float's bits. */
const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]

/** At each pixel `at`, the opaque receiver's depth (`opaque`: the opaque image's pyramid, layer 0) and the front layer's (`front`:
 *  the blended image's, layer 1, brought back from its step behind), and their gap in the last place of a float (ulps). */
export function depthsApart(at: number[][], opaque: Normals, front: Normals) {
  return at.map(([x, y]) => {
    const a = opaque ? opaque.at(y * opaque.width + x)[0] : 0
    const b = front ? Math.fround(front.at(y * front.width + x)[0] / FRONT_BEHIND) : 0
    return { at: [x, y], opaque: a, front: b, ulps: Math.abs(bitsOf(a) - bitsOf(b)) }
  })
}

/** The pixels two images part at by more than two steps of luminance. */
export function apartCount(
  a: Uint8Array,
  b: Uint8Array,
  luminance: (p: Uint8Array, i: number) => number,
) {
  let apart = 0
  for (let i = 0; i < a.length / 4; i++)
    if (Math.abs(luminance(a, i) - luminance(b, i)) > 2) apart++
  return apart
}

/** A half float's steps between two floats of it (their bit patterns' gap, the sign apart). */
function halfSteps(a: number, b: number) {
  const bits = (x: number) => {
    const f = new Float32Array([Math.abs(x)])
    const u = new Uint32Array(f.buffer)[0]
    return (((u >>> 23) & 0xff) - 112) * 1024 + ((u >>> 13) & 0x3ff)
  }
  return Math.sign(a) === Math.sign(b) || a === 0 || b === 0
    ? Math.abs(bits(a) - bits(b))
    : bits(a) + bits(b)
}

type Normals = Awaited<ReturnType<ReturnType<typeof followNormals>['read']>>

/** The two normals at each pixel `at` ([x, y] of the image, the targets at its size), their angle (degrees), their components' gaps in half-float
 *  steps and the shift of the ray's origin they make (micrometres). */
export function normalsApart(at: number[][], opaque: Normals, front: Normals) {
  return at.map(([x, y]) => {
    const pick = (n: Normals) => (n ? n.at(y * n.width + x) : [0, 0, 0])
    const [a, b] = [pick(opaque), pick(front)]
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const gap = length3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    return {
      at: [x, y],
      opaque: a.map((v) => Math.round(v * 1e5) / 1e5),
      front: b.map((v) => Math.round(v * 1e5) / 1e5),
      degrees:
        Math.round(
          Math.acos(
            Math.min(1, dot / (length3(a[0], a[1], a[2]) * length3(b[0], b[1], b[2]) || 1)),
          ) *
            RAD2DEG *
            1e4,
        ) / 1e4,
      halfSteps: a.map((v, k) => halfSteps(v, b[k])),
      shiftMicrons: Math.round(gap * OFFSET * 1e7) / 10,
    }
  })
}
