import { readTessellationSetting } from '../../../../sdk-core/src/contracts/tessellationOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuTileStreamer } from '../../materials/virtual/streamer/streamer.ts'
import type { TessellationInput } from './input.ts'
import { withGrowth } from './growth.ts'
import { recordRoom, type TessellationCapacity } from './uniform.ts'
import { warmDisplacements } from './warm.ts'
import { displacementWanted, tessellationArrived } from '../../modules/displacement/engine.ts'
import { cutPyramid, previousPyramid } from '../../frame/render/pyramidSources.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/**
 * Whether the image may tessellate: the setting is on and the scene holds a surface that is
 * displaced (`displacementWanted`, the rule of the displacement's row of the pass slots), and the
 * displacement's code arrived (`tessellationArrived`), which a session that may tessellate fetches
 * (`modules/displacement/`). What a frame's entry makes and asks of the tessellation reads it — the
 * raster's instance, its programs, the displaced shading classes —; what the image draws reads the
 * image's word (`tessellationWanted`). Otherwise nothing of the tessellation is allocated.
 */
export const tessellationDrawable = (rt: WebgpuPagesRuntime) =>
  displacementWanted(rt) && tessellationArrived()

/** The image's word on the tessellation of each runtime, written once a frame's entry
 *  (`followTessellationReady`, `./ready.ts`). */
const words = new WeakMap<WebgpuPagesRuntime, boolean>()

/** Writes the image's word (`./ready.ts` alone). */
export const noteTessellating = (rt: WebgpuPagesRuntime, on: boolean) => void words.set(rt, on)

/**
 * Whether the image tessellates — ONE word an image, which every reader of it reads: the cut and
 * its raster's input (`tessellationInput`, `../raster/judgement.ts`), the visibility uniform's
 * `tessellation` word (`../passes/uniforms.ts`), the displaced shading classes (`displacedKeys`),
 * the velocity stage's program, the shadow maps' chain and their cache —, written at the frame's
 * entry (`followTessellationReady`): on where the image may tessellate and every program it binds
 * of the tessellation is compiled, or, before the session's first image, asked, the image waiting
 * for them. Off, the displaced surfaces are drawn flat — the visibility uniform's word zero, the
 * raster given no input —, as while the code is on its way or the set swapped in compiles.
 */
export const tessellationWanted = (rt: WebgpuPagesRuntime) => words.get(rt) === true

/** The capacity the settings name and the room the displaced surfaces' records need, in a record held
 *  from one image to the next. */
const asked: TessellationCapacity = { candidate: 0, visible: 0, records: 0 }
export function tessellationAsked(rt: WebgpuPagesRuntime) {
  asked.candidate = readTessellationSetting(rt, 'tessellationMaxCandidatePatches')
  asked.visible = readTessellationSetting(rt, 'tessellationMaxVisiblePatches')
  asked.records = recordRoom(rt.vis.materialTable.displaced.ints.length)
  // What the session grew to on a loss is the floor of the next instance (`growth.ts`): the image after the reading asks it.
  return withGrowth(rt.gpu.device, asked)
}

/** What the image gives the raster, held from one image to the next and rewritten at each. */
const input: TessellationInput = frameRecord({
  displaced: { ints: new Uint32Array(0), version: 0 },
  view: { projection: 1, height: 1, threshold: 1, lodScale: 1 },
  settings: { tessellationDicingRate: 2, tessellationMaxPatchesPerGroup: 5 },
  occlusion: {
    previous: undefined,
    current: () => (drawn.runtime ? cutPyramid(drawn.runtime) : undefined),
    uniforms: {
      prevViewProj: undefined,
      depthMap: [0, 0],
      prevDepthMap: undefined,
      prevSize: undefined,
    },
  },
})
/** The runtime the post pass's pyramid is read from (`TessellationOcclusion.current`): the one whose
 *  image the input was written for, let go with the rest at a session's close. */
const drawn = frameRecord({ runtime: undefined as WebgpuPagesRuntime | undefined })

/**
 * The image's input to the raster, `undefined` where it does not tessellate (`tessellationWanted`):
 * the surfaces' records, the view's projection and the pixels it draws (`size`), the cut's threshold
 * in pixels an edge may span, and the settings; the height maps' tiles asked for
 * (`warmDisplacements`). The one object, rewritten here.
 */
export function tessellationInput(
  rt: WebgpuPagesRuntime,
  textures: Pick<WebgpuTileStreamer, 'warm'>,
  size: readonly number[],
) {
  if (!tessellationWanted(rt)) return (drawn.runtime = undefined)
  const { settings, view } = input
  input.displaced = rt.vis.materialTable.displaced
  view.projection = rt.run.gate.cam.projection[5]!
  view.height = size[1]!
  view.threshold = rt.run.selectionUniforms.pixelError
  settings.tessellationDicingRate = readTessellationSetting(rt, 'tessellationDicingRate')
  settings.tessellationMaxPatchesPerGroup = readTessellationSetting(
    rt,
    'tessellationMaxPatchesPerGroup',
  )
  drawn.runtime = rt
  input.occlusion.previous = previousPyramid(rt)
  input.occlusion.uniforms = rt.run.selectionUniforms
  warmDisplacements(
    textures,
    input.displaced,
    Math.max(size[0]!, size[1]!),
    settings.tessellationDicingRate,
    rt.run.frame,
  )
  return input
}
