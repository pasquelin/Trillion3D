// The depth pyramid built again over the scene's depth (`encodeFromDepth`, `sceneDepthSource.ts`)
// on the machine's device, against the build over level 0 it stands in for where a raster drew
// nothing into the depth after the image's build. Level 0 holds the image's depth; the scene's depth
// attachment is written from it by the engine's own export (`depthExportShader`, `frag_depth`), as
// every image writes it. The build over level 0 (`encodePyramid`, `encodeFull`) is read back —
// level 0 and both layers of the pyramid —; level 0 is then overwritten with garbage and the build
// over the scene's depth run: level 0 must come back with its words and the pyramid with its own,
// bit for bit. A word that differs is named by its layer and index.
import { standaloneHiz } from '../../kit/device/standaloneHiz.ts'
import type { Pyramid } from '../../../packages/sdk-browser/src/visibility/hiz/gpu/pyramid.ts'
import { pyramidBytes } from '../../../packages/sdk-browser/src/visibility/hiz/gpu/oracle.ts'
import { hizTextureSize } from '../../../packages/sdk-browser/src/visibility/hiz/gpu/pyramidTexture.ts'
import { hizSceneDepthPipelines } from '../../../packages/sdk-browser/src/visibility/hiz/gpu/pipelines.ts'
import {
  depthExportShader,
  EXPORT_SCENE_DEPTH,
} from '../../../packages/sdk-browser/src/visibility/raster/exportWgsl.ts'
import { fullscreenDescriptor } from '../../../packages/sdk-browser/src/lighting/deferred/fullscreen.ts'
import {
  DEPTH_FORMAT,
  DEPTH_WRITTEN_WHOLE,
} from '../../../packages/sdk-browser/src/scene/targetFormats.ts'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

export type SceneDepthCase = { width: number; height: number; seed: number; full: boolean }

/** An image's depth: reverse-Z, the background 0 on a share of it, the near plane 1, and the
 *  depths a scene spreads, finer toward the far. */
function imageDepth(width: number, height: number, seed: number) {
  const rand = lcgRandom(seed)
  return Float32Array.from({ length: width * height }, () => {
    const r = rand()
    if (r < 0.1) return 0
    if (r < 0.12) return 1
    return rand() ** 4
  })
}

export async function testSceneDepth(cases: SceneDepthCase[]) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('WebGPU must be available')
  const { device } = gpu
  const mismatches: string[] = []
  const { build, full } = hizSceneDepthPipelines(device)
  await Promise.all([build.prepare(), full.prepare()])
  if (!build.get() || !full.get())
    throw new Error('the build over the scene depth does not compile')
  const exportLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'unfilterable-float' },
      },
    ],
  })
  const exported = device.createRenderPipeline({
    ...fullscreenDescriptor(
      device,
      device.createShaderModule({ code: depthExportShader(false) }),
      exportLayout,
      EXPORT_SCENE_DEPTH,
      [],
    ),
    depthStencil: DEPTH_WRITTEN_WHOLE,
  })
  for (const { width, height, seed, full: traces } of cases) {
    const label = `${width}×${height}${traces ? ' full' : ''}`
    const { hiz } = await standaloneHiz(device, width, height)
    const pyramid = hiz.swap(undefined) as Pyramid
    hiz.swap(pyramid)
    hiz.planes(traces)
    const depth = imageDepth(width, height, seed)
    const writeLevel0 = (words: Float32Array<ArrayBuffer>) =>
      device.queue.writeTexture({ texture: hiz.level0 }, words, { bytesPerRow: width * 4 }, [
        width,
        height,
      ])
    writeLevel0(depth)
    // The scene's depth from level 0, by the export.
    const scene = device.createTexture({
      size: [width, height],
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    const sceneView = scene.createView()
    {
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: sceneView,
          depthClearValue: 0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      })
      pass.setPipeline(exported)
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: exportLayout,
          entries: [{ binding: 0, resource: hiz.level0View }],
        }),
      )
      pass.draw(3)
      pass.end()
      device.queue.submit([encoder.finish()])
    }
    const size = pyramidBytes(width, height)
    const { width: pw, height: ph } = hizTextureSize(size)
    const readAll = async () => {
      const level0 = new Uint32Array(
        (await readTexture(device, hiz.level0, 4, { width, height })).buffer,
      )
      const layers: Uint32Array[] = []
      for (let layer = 0; layer < 2; layer++)
        layers.push(
          new Uint32Array(
            (await readTexture(device, pyramid.pyramid, 4, { layer, width: pw, height: ph }))
              .buffer,
          ),
        )
      return { level0, layers }
    }
    const run = (encode: (open: { pass: GPUComputePassEncoder }) => void) => {
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      encode({ pass })
      pass.end()
      device.queue.submit([encoder.finish()])
    }
    run((open) => (traces ? hiz.encodeFull(open) : hiz.encodePyramid(open)))
    const before = await readAll()
    // Level 0 lost: the build over the scene's depth must write it again.
    writeLevel0(Float32Array.from(depth, (_, i) => -1 - i))
    let encoded = false
    run((open) => (encoded = hiz.encodeFromDepth(open, sceneView, traces)))
    if (!encoded) mismatches.push(`${label}: the build over the scene depth encoded nothing`)
    const after = await readAll()
    const differ = (what: string, got: Uint32Array, want: Uint32Array) => {
      const wrong: number[] = []
      for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) wrong.push(i)
      if (wrong.length)
        mismatches.push(
          `${label}: ${wrong.length} words of ${what} differ, first ${wrong
            .slice(0, 6)
            .map((i) => `${i} ${got[i]!.toString(16)} for ${want[i]!.toString(16)}`)
            .join('; ')}`,
        )
    }
    differ('level 0', after.level0, before.level0)
    differ('level 0 and the depth written', after.level0, new Uint32Array(depth.buffer))
    for (let layer = 0; layer < 2; layer++)
      differ(`the pyramid's layer ${layer}`, after.layers[layer]!, before.layers[layer]!)
    scene.destroy()
    hiz.dispose()
  }
  const { court: adapter } = await gpu.fermer()
  return { adapter, mismatches, errors: gpu.errors }
}
