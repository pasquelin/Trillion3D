// The screen probes about the van's face at an image (`vanPose.ts`, #1598): the face's pixel in the
// image drawn and the window of tiles about it, the probes read from what the image left
// (`vanProbes.ts`: the uniform ones and the adaptive ones the tiles list), the face pixel's pick as
// the integration makes it (`vanPick.ts`) and the census of the image's cells a probe behind the
// surface touches (`walkCensus.ts`), all submitted before the next frame, then said
// (`vanProbesLines.ts`, `vanPickReport.ts`, `censusLine`).
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import type { Engine } from './vanPoseProbe.ts'
import { CM, pixelOf, type RayCamera } from './vanPoseReport.ts'
import { readPick } from './vanPick.ts'
import { readCensus } from './walkCensus.ts'
import { pickLines, pickOf } from './vanPickReport.ts'
import { readScreenProbes, type ScreenKernel } from './vanProbes.ts'
import { probeLines } from './vanProbesLines.ts'
import {
  adaptiveBlocks,
  f32,
  faceTexels,
  imagePixel,
  probeBlocks,
  probeWindow,
} from './vanProbesReport.ts'

export { openScreenKernel } from './vanProbes.ts'

/**
 * The screen probes about the face (e) puts the pixel on — the point `line` names, centimetres, and
 * its outward normal —, read from what the image left and said: the face's pixel in the image drawn,
 * the window of tiles about it, the pixel's view depth; and the census of the image's cells, said
 * where the face is not in view as well. A line alone where the view casts no probes.
 */
export function faceProbes(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  kernel: ScreenKernel,
  view: { camera: RayCamera; canvas: GPUTexture | null },
  line: { origin: readonly number[]; normal: readonly number[] },
): Promise<string[]> {
  const say = (what: string) => Promise.resolve([`[bench] van-pose   (s) ${what}`])
  const probes = rt.gpu.screenProbes
  const g = probes?.image
  const image = view.canvas
  if (!probes || !g || !image) return say('no screen probes this image')
  // The census reads the whole image: encoded first, said whether the face is in view or not.
  const counted = readCensus(io, engine, rt)
  const point = line.origin.map((v) => v / CM)
  const size = [image.width, image.height]
  const canvas = pixelOf(view.camera, size[0], size[1], point)
  if (!canvas)
    return counted.then((census) => [`[bench] van-pose   (s) the face lies behind the eye`, census])
  const pixel = imagePixel(canvas, size, [g.width, g.height])
  const window = probeWindow(g, g, pixel, probes.kernels?.features.integrate ?? 1)
  const m = view.camera.matrixWorld.elements
  const depth = -[0, 1, 2].reduce((sum, k) => sum + (point[k] - m[12 + k]) * m[8 + k], 0)
  const face = { point, normal: line.normal, depth, canvas }
  // The reads are encoded now, before the next frame writes over what the image left.
  const reads = [
    readScreenProbes(io, engine, rt, kernel, window),
    readPick(io, engine, rt, window),
    counted,
  ] as const
  return Promise.all(reads).then(([read, pick, census]) => {
    if (!('words' in read)) return [`[bench] van-pose   (s) ${read.error}`]
    const { words, at } = engine.screen.SCREEN_PROBE_PARAMS
    const texels = faceTexels(read.words, window, words)
    const lines = probeLines(face, window, probeBlocks(read.words, window), texels, at, read)
    if (read.error) lines.push(`[bench] van-pose   (s) the read's error: ${read.error}`)
    const scale = f32(texels.params[at.weights])
    const adaptive = adaptiveBlocks(read.words, window)
    if (pick.words) appendAll(lines, pickLines(face, pickOf(pick.words, window), adaptive, scale))
    if (pick.error) lines.push(`[bench] van-pose   (s) the pick's error: ${pick.error}`)
    lines.push(census)
    return lines
  })
}
