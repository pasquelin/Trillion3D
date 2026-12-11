// What the glass proof keeps of a scene for its replay on the CPU (`glassReplay.test.ts`), read back as the device holds it once
// the image is held: the depth the screen march walks — the Hi-Z level 0, its opaque and front layers (`level0.ts`), and the packed
// pyramid (`pyramid.ts`) —, the view-projection the trace marched in (the reflections' view uniform as the queue last wrote it,
// `viewWrite.ts`), and for each pixel of a pane the ray the ray generation stored (`grids.ts`: the pixel's depth, the direction
// and cone angle in halves, the furthest distance), the fresh texel the trace answered it with (`texelWgsl.ts`) and the front
// layer's normal and roughness there (`frontLayer.ts`).
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { REFLECTION_VIEW_AT } from '../../../packages/sdk-browser/src/lighting/rays/view/viewLayout.ts'

/** The labels of what is kept: the front layer's textures (its grids are made with its label), the Hi-Z's, the view's uniform. */
const FRONT = /^Trillion3D reflection front layer( @t3d:\d+)?$/
const LEVEL0 = 'Trillion3D Hi-Z level 0'
const PYRAMID = 'Trillion3D Hi-Z pyramid'
const VIEW = 'Trillion3D reflection view'

/** A texture a device made, and its label. */
export type Made = { texture: GPUTexture; label: string }

/** What a device made since `followDump` last emptied it: the textures kept by label, and the view uniform with its bytes. */
type Followed = {
  textures: Made[]
  view?: GPUBuffer
  bytes?: Uint8Array
}
const followed = new WeakMap<GPUDevice, Followed>()

/** The bytes a `writeBuffer` call sends: of a typed array its elements from `offset`, `size` of them; of a buffer, bytes. */
function sent(data: GPUAllowSharedBufferSource, offset = 0, size?: number) {
  const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data)
  const each = 'BYTES_PER_ELEMENT' in view ? (view.BYTES_PER_ELEMENT as number) : 1
  const start = view.byteOffset + offset * each
  const length = (size ?? view.byteLength / each - offset) * each
  return new Uint8Array(view.buffer, start, length)
}

/** Hooks `device` so that every texture it makes whose label `keeps` passes is pushed, with its label, on the list `list`
 *  answers at that moment (none: not kept). */
export function keepTextures(
  device: GPUDevice,
  keeps: (label: string) => boolean,
  list: () => Made[] | undefined,
) {
  hookAfter(device as unknown as Proto, 'createTexture', (_self, [descriptor], texture) => {
    const label = (descriptor as GPUTextureDescriptor).label ?? ''
    if (keeps(label)) list()?.push({ texture: texture as GPUTexture, label })
  })
}

/** Keeps what `device` makes from now on for a dump (`dumpOf`): the list emptied, the next engine's alone. */
export function followDump(device: GPUDevice) {
  if (!followed.has(device)) {
    keepTextures(
      device,
      (label) => FRONT.test(label) || label === LEVEL0 || label === PYRAMID,
      () => followed.get(device)?.textures,
    )
    hookAfter(device as unknown as Proto, 'createBuffer', (_self, [descriptor], buffer) => {
      const { label, size } = descriptor as GPUBufferDescriptor
      const into = followed.get(device)
      if (label === VIEW && into)
        [into.view, into.bytes] = [buffer as GPUBuffer, new Uint8Array(size)]
    })
    hookAfter(device.queue as unknown as Proto, 'writeBuffer', (_self, args) => {
      const [buffer, at, data, offset, size] = args as unknown as Parameters<
        GPUQueue['writeBuffer']
      >
      const into = followed.get(device)
      if (into?.bytes && buffer === into.view) into.bytes.set(sent(data, offset, size), at)
    })
  }
  followed.set(device, { textures: [] })
}

/** A kernel that copies every texel of a 2D view, four words a texel, a float's bits as they are. */
const READ = (sample: 'u32' | 'f32') => `@group(0) @binding(0) var source:texture_2d<${sample}>;
@group(0) @binding(1) var<storage,read_write> words:array<vec4u>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(source);
 if(id.x>=size.x||id.y>=size.y){return;}
 words[id.y*size.x+id.x]=${sample === 'u32' ? 'textureLoad(source,id.xy,0)' : 'bitcast<vec4u>(textureLoad(source,id.xy,0))'};
}`

/** Layer `layer` of `texture`, every texel's four words (a narrower format's last ones zero), the top
 *  row first. */
export async function layerOf(
  device: GPUDevice,
  texture: GPUTexture,
  layer: number,
  sample: 'u32' | 'f32',
) {
  const module = device.createShaderModule({ code: READ(sample) })
  const { width, height } = texture
  const view = texture.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 })
  const words = await computeReadback(
    device,
    device.createComputePipeline(autoKernel(module)),
    width * height * 16,
    [ceilDiv(width, 8), ceilDiv(height, 8)],
    { inputs: [view], words: 'u32' },
  )
  return Uint32Array.from(words)
}

/** The first word, or the first `count`, of each texel of a read layer. */
const channels = (words: Uint32Array, count = 1) =>
  Uint32Array.from(
    { length: (words.length / 4) * count },
    (_, i) => words[4 * Math.floor(i / count) + (i % count)],
  )

/** What a scene's device held once its image was held, for the dump (`sceneDump`), or why none: a texture or the view not made. */
export async function dumpOf(device: GPUDevice) {
  const into = followed.get(device)
  const newest = (test: (texture: GPUTexture, label: string) => boolean) =>
    into?.textures.findLast(({ texture, label }) => test(texture, label))?.texture
  const level0 = newest((t, label) => label === LEVEL0 && t.depthOrArrayLayers === 2)
  const pyramid = newest((_t, label) => label === PYRAMID)
  const rays = newest(
    (t, label) => FRONT.test(label) && t.format === 'r32uint' && t.depthOrArrayLayers === 4,
  )
  const fresh = newest((t, label) => FRONT.test(label) && t.format === 'rg32uint')
  const normals = newest((t, label) => FRONT.test(label) && t.format === 'rgba16float')
  if (!into?.bytes || !level0 || !pyramid || !rays || !fresh || !normals)
    return {
      missing: {
        level0: !!level0,
        pyramid: !!pyramid,
        rays: !!rays,
        fresh: !!fresh,
        normals: !!normals,
      },
    }
  const slices = await Promise.all(
    Array.from({ length: pyramid.depthOrArrayLayers }, (_, k) =>
      layerOf(device, pyramid, k, 'u32'),
    ),
  )
  return {
    viewProj: [...new Float32Array(into.bytes.buffer, 4 * REFLECTION_VIEW_AT.viewProj, 16)],
    level0: {
      width: level0.width,
      layers: await Promise.all(
        [0, 1].map(async (k) => channels(await layerOf(device, level0, k, 'f32'))),
      ),
    },
    pyramid: {
      width: pyramid.width,
      height: pyramid.height,
      slices: slices.map((words) => channels(words)),
    },
    rays: {
      width: rays.width,
      layers: await Promise.all(
        [0, 1, 2, 3].map(async (k) => channels(await layerOf(device, rays, k, 'u32'))),
      ),
    },
    fresh: { width: fresh.width, words: channels(await layerOf(device, fresh, 0, 'u32'), 2) },
    normals: { width: normals.width, words: await layerOf(device, normals, 0, 'f32') },
  }
}
export type SceneCapture = Awaited<ReturnType<typeof dumpOf>>

/** The bytes of `words`, in base64: the file keeps every float's bits exactly, a third over their size. */
const base64 = (words: Uint32Array) =>
  Buffer.from(words.buffer, words.byteOffset, words.byteLength).toString('base64')

/** What the dump keeps of a scene (`SceneDump`): the depths whole, and of the pixels `pairs` lists (a pane's, each with the pixel its
 *  mirror ray meets), each one's ray, fresh texel, normal and the radiance the front layer finally held there (`traced`). */
export function sceneDump(
  capture: SceneCapture,
  size: [number, number],
  pairs: [number, number][],
  traced: (p: number) => number[],
) {
  if (capture.missing) return { missing: capture.missing }
  const { viewProj, level0, pyramid, rays, fresh, normals } = capture
  const texel = (p: number, width: number) => Math.floor(p / size[0]) * width + (p % size[0])
  return {
    size,
    viewProj,
    level0: { width: level0.width, layers: level0.layers.map(base64) },
    pyramid: { width: pyramid.width, height: pyramid.height, slices: pyramid.slices.map(base64) },
    pixels: pairs.map(([p, h]) => {
      const [r, f, n] = [texel(p, rays.width), texel(p, fresh.width), texel(p, normals.width)]
      return {
        ...{ p, h, traced: traced(p) },
        ray: rays.layers.map((layer) => layer[r]),
        fresh: [fresh.words[2 * f], fresh.words[2 * f + 1]],
        // The four floats' bits: the normal and the roughness the front pass wrote.
        normal: [...normals.words.subarray(4 * n, 4 * n + 4)],
      }
    }),
  }
}
export type SceneDump = ReturnType<typeof sceneDump>
