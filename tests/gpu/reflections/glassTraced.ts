// What the glass proof reads of the reflections' front layer beside its images (`glassPage.ts`, `frontLayer.ts`): the
// radiance the trace wrote for the transparents' front surface (`FRONT_TRACED_FORMAT`, its base lobe's word as
// `frontUnpack` reads it) and the flags the front pass wrote there (the physical model's where the pane is written as a
// surface that reflects), each a pixel of the proof's image. One run then tells where a pane's reflection is lost:
// never written as a reflecting surface, written but not answered by the trace, answered without meeting the other
// pane, or answered and not read by the pane's own fragment (`glass.gpu.ts`).
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { FRONT_TRACED_FORMAT } from '../../../packages/sdk-browser/src/lighting/reflections/frontLayer.ts'
import { SURFACE_FORMATS } from '../../../packages/sdk-browser/src/materials/surface/surfaceBuffer.ts'
import { HEIGHT, WIDTH } from './glassView.ts'

/** The front layer's textures' label (`frontLayer.ts`), with the suffix a view's resources may carry. */
const FRONT_LABEL = /^Trillion3D reflection front layer( @t3d:\d+)?$/

/** The front layer's textures each device made since `followFront` last emptied its list, oldest first. */
const made = new WeakMap<GPUDevice, GPUTexture[]>()

/** Keeps the front layer's textures `device` makes from now on: the list emptied, the next engine's alone. */
export function followFront(device: GPUDevice) {
  if (!made.has(device))
    hookAfter(device as unknown as Proto, 'createTexture', (_self, [descriptor], texture) => {
      if (FRONT_LABEL.test((descriptor as GPUTextureDescriptor).label ?? ''))
        made.get(device)?.push(texture as GPUTexture)
    })
  made.set(device, [])
}

/** Every texel of a texture of words, four words each (a narrower format's last ones zero), the top row first. */
const READ = `@group(0) @binding(0) var source:texture_2d<u32>;
@group(0) @binding(1) var<storage,read_write> words:array<vec4u>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(source);
 if(id.x>=size.x||id.y>=size.y){return;}
 words[id.y*size.x+id.x]=textureLoad(source,id.xy,0);
}`

async function wordsOf(device: GPUDevice, texture: GPUTexture) {
  const module = device.createShaderModule({ code: READ })
  const { width, height } = texture
  return computeReadback(
    device,
    device.createComputePipeline(autoKernel(module)),
    width * height * 16,
    [Math.ceil(width / 8), Math.ceil(height / 8)],
    { inputs: [texture.createView()], words: 'u32' },
  )
}

/** A radiance word of the front layer (`frontPack`: nine bits a channel on a shared exponent). */
const unpack = (w: number) =>
  [w & 511, (w >>> 9) & 511, (w >>> 18) & 511].map((m) => m * 2 ** ((w >>> 27) - 24))

/** What the front layer held at each pixel of the proof's image: the trace's radiance of the base lobe (RGB), the front
 *  pass's flags, and the sizes of the two textures read (a texel each while nothing reflects). */
export type FrontReading = { rgb: number[]; flags: number[]; sizes: [number, number][] }

/** The newest of the front layer's textures `device` made that `test` passes, read a pixel of the image each: `at`
 *  gives a pixel's first word, scaled to the texture's width (its rows past the image's height are not read). */
async function pixelsOf(device: GPUDevice, test: (texture: GPUTexture) => boolean) {
  const texture = made.get(device)?.findLast(test)
  if (!texture) return undefined
  const words = await wordsOf(device, texture)
  const scale = texture.width / WIDTH
  const at = (p: number) =>
    4 *
    (Math.floor(Math.floor(p / WIDTH) * scale) * texture.width + Math.floor((p % WIDTH) * scale))
  return { words, at, size: [texture.width, texture.height] as [number, number] }
}

/** The front layer as the last image drawn left it (`FrontReading`), undefined where the engine made none. */
export async function frontOf(device: GPUDevice): Promise<FrontReading | undefined> {
  const has = (texture: GPUTexture, usage: number) => (texture.usage & usage) !== 0
  // The traced radiance is a kernel's texture, never drawn into; the flags are the pass's target.
  const traced = await pixelsOf(
    device,
    (t) => t.format === FRONT_TRACED_FORMAT && !has(t, GPUTextureUsage.RENDER_ATTACHMENT),
  )
  const flags = await pixelsOf(
    device,
    (t) => t.format === SURFACE_FORMATS[3] && has(t, GPUTextureUsage.RENDER_ATTACHMENT),
  )
  if (!traced || !flags) return undefined
  const pixels = Array.from({ length: WIDTH * HEIGHT }, (_, p) => p)
  return {
    rgb: pixels.flatMap((p) => unpack(traced.words[traced.at(p)] ?? 0)),
    flags: pixels.map((p) => flags.words[flags.at(p)] ?? 0),
    sizes: [traced.size, flags.size],
  }
}
