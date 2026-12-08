// What the glass proof reads of the reflections' front layer beside its images (`glassPage.ts`, `frontLayer.ts`): the
// radiance the trace wrote for the transparents' front surface (`FRONT_TRACED_FORMAT`, its base lobe's word as
// `frontUnpack` reads it) and the flags the front pass wrote there (the physical model's where the pane is written as a
// surface that reflects), each a pixel of the proof's image. One run then tells where a pane's reflection is lost:
// never written as a reflecting surface, written but not answered by the trace, answered without meeting the other
// pane, or answered and not read by the pane's own fragment (`glass.gpu.ts`).
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { layerOf } from './glassDump.ts'
import { FRONT_TRACED_FORMAT } from '../../../packages/sdk-browser/src/lighting/reflections/frontLayer.ts'
import { SURFACE_FORMATS } from '../../../packages/sdk-browser/src/materials/surface/surfaceBuffer.ts'
import { HEIGHT, WIDTH } from './glassView.ts'
import type { ReflectionFrameMetrics } from '../../../packages/sdk-core/src/contracts/reflectionMetrics.ts'

/** The front layer's textures' labels (`frontLayer.ts`), with the suffix a view's resources may carry: the traced radiance's
 *  apart (`TRACED_LABEL`), since the layer's history has its format and usage and is made after it. */
const FRONT_LABEL = /^Trillion3D reflection front layer( traced)?( @t3d:\d+)?$/
const TRACED_LABEL = /^Trillion3D reflection front layer traced( @t3d:\d+)?$/

/** A texture of the front layer and its label. */
type Made = { texture: GPUTexture; label: string }

/** The front layer's textures each device made since `followFront` last emptied its list, oldest first. */
const made = new WeakMap<GPUDevice, Made[]>()

/** Keeps the front layer's textures `device` makes from now on: the list emptied, the next engine's alone. */
export function followFront(device: GPUDevice) {
  if (!made.has(device))
    hookAfter(device as unknown as Proto, 'createTexture', (_self, [descriptor], texture) => {
      const label = (descriptor as GPUTextureDescriptor).label ?? ''
      if (FRONT_LABEL.test(label)) made.get(device)?.push({ texture: texture as GPUTexture, label })
    })
  made.set(device, [])
}

/** A radiance word of the front layer (`frontPack`: nine bits a channel on a shared exponent). */
const unpack = (w: number) =>
  [w & 511, (w >>> 9) & 511, (w >>> 18) & 511].map((m) => m * 2 ** ((w >>> 27) - 24))

/** What the front layer held at each pixel of the proof's image: the trace's radiance of the base lobe (RGB), the front
 *  pass's flags, and the sizes of the two textures read (a texel each while nothing reflects); the page adds the
 *  reflections' counters of the last image counted (`census`, `glassPage.ts`). */
export type FrontReading = {
  rgb: number[]
  flags: number[]
  sizes: [number, number][]
  census?: ReflectionFrameMetrics | null
}

/** The newest of the front layer's textures `device` made that `test` passes, read a pixel of the image each: `at`
 *  gives a pixel's first word, scaled to the texture's width (its rows past the image's height are not read). */
async function pixelsOf(device: GPUDevice, test: (entry: Made) => boolean) {
  const texture = made.get(device)?.findLast(test)?.texture
  if (!texture) return undefined
  const words = await layerOf(device, texture, 0, 'u32')
  const scale = texture.width / WIDTH
  const at = (p: number) =>
    4 *
    (Math.floor(Math.floor(p / WIDTH) * scale) * texture.width + Math.floor((p % WIDTH) * scale))
  return { words, at, size: [texture.width, texture.height] as [number, number] }
}

/** The front layer as the last image drawn left it (`FrontReading`), undefined where the engine made none. */
export async function frontOf(device: GPUDevice): Promise<FrontReading | undefined> {
  // The traced radiance by its own label; the flags are the pass's target, the one texture of their format it draws into.
  const traced = await pixelsOf(
    device,
    ({ texture, label }) => TRACED_LABEL.test(label) && texture.format === FRONT_TRACED_FORMAT,
  )
  const flags = await pixelsOf(
    device,
    ({ texture }) =>
      texture.format === SURFACE_FORMATS[3] &&
      (texture.usage & GPUTextureUsage.RENDER_ATTACHMENT) !== 0,
  )
  if (!traced || !flags) return undefined
  const pixels = Array.from({ length: WIDTH * HEIGHT }, (_, p) => p)
  return {
    rgb: pixels.flatMap((p) => unpack(traced.words[traced.at(p)] ?? 0)),
    flags: pixels.map((p) => flags.words[flags.at(p)] ?? 0),
    sizes: [traced.size, flags.size],
  }
}
