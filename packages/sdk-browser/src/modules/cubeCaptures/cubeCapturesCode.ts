// THE CUBE CAPTURES' CODE, the `cubeCaptures` family (`session/host/families.ts`): the
// captures made and kept — each drawn aside from its point through the six faces of a cube, its
// mips, filter and diffuse light made, the records the lighting reads written —, their look at the
// main view's image submitted and their start of the one due, lent to the renderer's sky light step
// as this loads (`./capturesLent.ts`), and what the module's stop and a session's close give back,
// as the pass slots call it once the family arrived (`frame/slots/run.ts`). Their row stands at no
// point of an image: the captures are drawn between two images. What the frame reads of them while
// this is absent — their row, the read set's stand-in, the held captures' count the lit key reads —
// is the renderer's and the lighting's (`./engine.ts`, `lighting/cubeCapture/`,
// `frame/render/cubeCaptureState.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { lendCubeCaptures } from './capturesLent.ts'
import {
  cubeCapturesSubmitted,
  releaseCubeCaptures,
  startCubeCapture,
} from './encodeCubeCapture.ts'

export const passSlot: PassSlotCode = {
  release: releaseCubeCaptures,
}

lendCubeCaptures({ submitted: cubeCapturesSubmitted, start: startCubeCapture })
