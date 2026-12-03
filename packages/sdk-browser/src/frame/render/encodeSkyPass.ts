import { litBlendPipelines } from '../../blend/draw.ts'
import { blendDepth } from '../../blend/drawColour.ts'
import { skyPass } from '../../blend/skyDraw.ts'
import { skyViewOf } from '../../blend/expand/expansionViews.ts'
import { SKY_SURFACES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { heldDirectLightResources } from '../prepare/contractLight.ts'
import { bindSkySurfaces } from './encodeBlend.ts'
import { setSkyDrawn } from './skyRoots.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { frameRecord } from '../frameRecord.ts'

/**
 * THE SKY PASS: the sky module's backdrop where no surface is (`backdropDrawOf`, the sky's code's: none while it is absent), then the surfaces whose material is a sky material
 * (`MATERIAL_FLAG.sky`) over it, in one pass — the backdrop its first draw; in a pass of its own ahead of it only in an image with no sky
 * surface to draw, or while its program for the pass's targets compiles (`backdropInPass`), never an image without it —, drawn into the lit image right after the opaque surfaces are lit and before the atmosphere, the fog and the
 * clouds are laid over the image (`encodeSkyAndClouds`) — the sky pass of
 * the base pass, ahead of the atmosphere, the clouds and the fog. They show their colour and emission as they are (an unlit surface),
 * at an alpha of one — a cutout keeps its mask —, tested against the depth of the opaque scene and writing none, so the dome lies behind
 * every surface: they are in no layer of the translucency, no front pass, no hierarchical depth, no shadow page marking, no screen
 * trace, no imprint and no shadow (the plan's sky view, `expansionViews.ts`). They take no fog of their own (`FLAG_FOG_FREE`): the fog
 * composition lays it over the image once, the dome in it. `cam` and `inverseViewProj`: the view, as the lit pass sees it. `prepared`: the transparents were prepared (`prepareBlend`), the lights are held. The pass says whether it
 * drew this image (`skyDrawn`): the atmosphere leaves the pixels of the dome alone only when it did (`encodeSkyAndClouds`), the sky pass and
 * the atmosphere of one image taking the same relevance; a backdrop drawn is the sky of every pixel no surface covers.
 */
const colour: GPURenderPassColorAttachment = frameRecord({
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load',
  storeOp: 'store',
})
const drawPass = skyPass(SKY_SURFACES_PASS, colour, blendDepth)

export function encodeSkyPass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  inverseViewProj: ArrayLike<number>,
  prepared: boolean,
) {
  const sky = skyCode()
  // The sky's code where it draws a backdrop this image: none while it is absent, which shows none.
  const backdrop = sky?.backdropDrawOf(rt, cam, inverseViewProj) ? sky : undefined
  const { gpu, blendState } = rt
  const view = skyViewOf(blendState)
  const runs =
    prepared && view >= 0 && !!blendState.runCount && !!blendState.argsBuffer && !!gpu.hdrView
  // The lights are those the lit pass just resolved (`bindSkySurfaces`): the groups are bound once the program that serves them is ready.
  const pipelines =
    runs && gpu.depthView ? litBlendPipelines(rt, device, heldDirectLightResources()) : undefined
  if (!pipelines) {
    setSkyDrawn(rt, !!backdrop?.encodeSkyBackdrop(rt, device, encoder))
    return
  }
  const inPass = !!backdrop?.backdropInPass(device, !!rt.vis.writesFeedback)
  const before = !inPass && !!backdrop?.encodeSkyBackdrop(rt, device, encoder)
  bindSkySurfaces(rt, device, true)
  colour.view = gpu.hdrView!
  blendDepth.view = gpu.depthView!
  // The atmosphere skips the pixels of the dome only when every sky run of the view was drawn: a run waiting for its program is drawn at a later image.
  const drawn = drawPass(
    rt,
    device,
    encoder,
    pipelines,
    view,
    inPass ? backdrop?.drawSkyBackdrop : undefined,
  )
  setSkyDrawn(rt, drawn.first || before || (drawn.encoded > 0 && drawn.waiting === 0))
}
