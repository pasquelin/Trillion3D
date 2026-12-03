import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { SelectionUniforms } from '../../gpu/core/selection.ts'
import { writeClipDepth } from '../../gpu/core/selectionProjection.ts'
import type { CutPyramid } from '../../geometry/dag/occlusion.ts'
import { OCCLUSION_TWO_PASS } from '../../geometry/dag/shader/occlusionWgsl.ts'
import { HIZ_LEVELS } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { matrixAtRenderOrigin } from '../../../../math/src/projection/renderOrigin.ts'
import { taaRenderMatrix } from '../../post/taa/frame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { builtPrime, type PrimeBuilt } from './primeBuilt.ts'
import { follows, markDrawn, markEncoded } from '../../geometry/dag/bornMarks.ts'
import { cutPyramid, pyramidSources, standingSource } from './pyramidSources.ts'

/**
 * THE PYRAMID THE CUT'S OCCLUSION READS (`../../geometry/dag/shader/occlusionWgsl.ts`), and what it
 * was built from. Each view's Hi-Z pyramid (`WebgpuView.hiz`) is built from its image's whole depth
 * once the image drew both passes (`../../visibility/passes/passes.ts`): the next image's main pass
 * tests against it, projected with the matrix, the depth map and the size that image drew with, and
 * read through the levels uniform it was built with — copied on the GPU behind the build, since a
 * render scale that moves rewrites the Hi-Z's own before the next image's main pass reads it
 * (`GpuHiz.extent`) —, all kept here, the view's own, as the image notes its pyramid built
 * (`notePyramidBuilt`), standing once that image is submitted (`notePyramidDrawn`). The poses the last frame drew are the cut's
 * (`../../geometry/dag/previousPoses.ts`).
 *
 * A pyramid stands for the view's next image while it is the one in place — the texture a resize
 * makes again is another — and the view was not cut since (`PyramidSource.revision`), whatever size
 * that image draws at: a box is tested in the previous image's pixels (`prevSize`). Then, and only when the host asks it (`cutTwoPassOcclusion`,
 * `cutOcclusionCulling`), the view's cut — the main one, or a view's aside — runs its two passes;
 * otherwise one, no pyramid hiding anything: a view's first image, a capture's only one.
 */
/** The first rank of the placements a pyramid drawn at this image's placements never saw: none. */
const NONE_BORN = 0xffffffff

/** Bytes of a levels uniform. */
const LEVELS_BYTES = HIZ_LEVELS.words * 4

/** The drawn view's pyramid was built from its image, drawn under `cam`, into `encoder`: what the
 *  view's next main pass tests against when it holds the image's `whole` depth, nothing otherwise.
 *  A source of another pyramid, or of none, goes, its levels retired — this image's main pass may
 *  bind them (`../../gpu/core/frameRetire.ts`). */
export function notePyramidBuilt(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  whole: boolean,
) {
  const pyramid = cutPyramid(rt),
    device = rt.gpu.device!
  let source = pyramidSources.get(rt.gpu)
  if (source && (!pyramid || !whole || source.view !== pyramid.view)) {
    pyramidSources.release(rt.gpu)
    source = undefined
  }
  if (!pyramid || !whole) return
  source ??= {
    viewProj: new Float64Array(16),
    depthMap: [0, 0],
    size: [0, 0],
    view: pyramid.view,
    device,
    levels: device.createBuffer({
      label: 'Trillion3D cut pyramid levels',
      size: LEVELS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    revision: 0,
    drawn: false,
    born: { bornFirst: 0 },
    pending: { bornFirst: 0 },
    taken: false,
  }
  source.revision = rt.run.gate.temporalRevision
  source.drawn = false
  // The placements it sees: those made before now, its encode (`../../geometry/dag/bornMarks.ts`).
  const kept = rt.run.gpuSelection?.poses.kept
  source.taken = !!kept
  if (kept) markEncoded(kept, source.pending)
  source.viewProj.set(taaRenderMatrix(rt, cam))
  writeClipDepth(source.depthMap, cam.projection)
  source.size[0] = rt.gpu.targetSize[0]
  source.size[1] = rt.gpu.targetSize[1]
  encoder.copyBufferToBuffer(pyramid.levels, 0, source.levels, 0, LEVELS_BYTES)
  pyramidSources.set(rt.gpu, source)
}

/** The pair of numbers of the depth map and of the size the occlusion reads of the pyramid it tests against. */
function holdPrevious(
  uniforms: SelectionUniforms,
  from: ArrayLike<number>,
  fromSize: ArrayLike<number>,
) {
  const depthMap = (uniforms.prevDepthMap ??= [0, 0]),
    size = (uniforms.prevSize ??= [0, 0])
  depthMap[0] = from[0]
  depthMap[1] = from[1]
  size[0] = fromSize[0]
  size[1] = fromSize[1]
}

/**
 * The occlusion `uniforms` run, written under `cam` for the drawn view: two passes when `asked` and
 * the view's last pyramid stands for this image — its previous render matrix at this image's eye,
 * depth map and size then written —, one otherwise. Returns the pyramid the main pass reads — its
 * texture, through the levels it was built with —, none for a cut in one pass.
 */
export function writeCutOcclusion(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  uniforms: SelectionUniforms,
  asked: boolean,
): CutPyramid | undefined {
  const primed = asked ? builtPrime(rt) : undefined
  if (primed) return primedOcclusion(uniforms, primed)
  const source = asked ? standingSource(rt) : undefined
  uniforms.occlusion = source ? OCCLUSION_TWO_PASS : 0
  if (!source) return undefined
  // The placements made since that image was submitted, which its pyramid never saw: counted for
  // its pyramid alone, whatever other views drew between; every one where the cut's poses do not
  // count them (a cut made anew).
  const kept = rt.run.gpuSelection?.poses.kept
  uniforms.bornFirst = kept && follows(kept, source.born) ? source.born.bornFirst : 0
  const prevViewProj = (uniforms.prevViewProj ??= new Float32Array(16))
  matrixAtRenderOrigin(prevViewProj, source.viewProj, cam.eye)
  holdPrevious(uniforms, source.depthMap, source.size)
  return { view: source.view, levels: source.levels }
}

/**
 * The occlusion `uniforms` run in two passes against the primed pyramid (`primeHiz.ts`), the one
 * taken in place of the previous image's: its matrix is this image's own,
 * its depth map this image's, its size the primed draw's. Returns the pyramid the main pass reads.
 */
function primedOcclusion(uniforms: SelectionUniforms, primed: PrimeBuilt): CutPyramid {
  uniforms.occlusion = OCCLUSION_TWO_PASS
  // Drawn at this image's placements: none was made since.
  uniforms.bornFirst = NONE_BORN
  const prevViewProj = (uniforms.prevViewProj ??= new Float32Array(16))
  prevViewProj.set(uniforms.viewProj)
  holdPrevious(uniforms, uniforms.depthMap, primed.size)
  return { view: primed.view, levels: primed.levels }
}

/** The drawn view's image was submitted (`../render/gpuCut.ts`, `encodeImage`): the pyramid it
 *  built — noted as it was encoded (`notePyramidBuilt`) — is the one its next image's main pass
 *  tests against. Until then none stands: an image built and never submitted leaves in the texture
 *  the pyramid of an image before, which its matrix does not describe. */
export function notePyramidDrawn(rt: WebgpuPagesRuntime) {
  const source = pyramidSources.get(rt.gpu)
  if (!source) return
  source.drawn = true
  // The placements made since its encode are the ones it never saw (`../../geometry/dag/bornMarks.ts`).
  // In the cut that holds it now, the one it was taken in or the one that replaced it meanwhile.
  if (source.taken) markDrawn(source.born, source.pending)
  source.taken = false
}
