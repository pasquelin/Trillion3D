// Whether an image would draw the decals with their code, read while the code has not arrived
// (`DECALS_SLOT.wanted`, `./engine.ts`): from the scene's decals, the view and the module's word
// alone, so a frame that wants none fetches no byte of the decals.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** The decals the session's views draw: its scene's, none while the decals module is off
 *  (`EngineContext.decalsGate`) — the one reading of the row and the code (`./decalFrame.ts`), so
 *  what the row wants follows what the code draws. */
export const drawnDecals = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  slotGateRuns(rt.context.decalsGate) ? rt.context.sceneDecals : undefined

/**
 * Whether the image would draw the decals: the module on, the scene holding one, in a view the
 * resolve does not paint (`drawsLit`). A SUPERSET of what the code draws or writes at both its
 * points: it asks a program (`askDecalPrograms`) and lays a decal (`encodeDecals`) only under
 * those three — the frustum, the surfaces' targets and the programs landed narrowing further —,
 * and adds an emission (`encodeDecalEmission`) only of a decal it laid in the same image. What it
 * writes beside — the uniforms and programs of a store emptied, let go — is its own release, once
 * it arrived.
 */
export const decalsWanted = (rt: WebgpuPagesRuntime) =>
  !!drawnDecals(rt)?.count && drawsLit(rt.run.diagnostic)
