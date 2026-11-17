/**
 * The sorted translucency's door to the renderer: what a frame reads of its own passes while their
 * code may be absent — their row of the pass slots (`SORTED_TRANSLUCENCY_SLOT`) and the code once
 * its family arrived (`sortedTranslucencyCode`), which the draw, the frame's entry, the targets, the
 * object shadow's fold and the barriers call where they called it before it moved, nothing while it
 * is absent —
 * and the type of an image's buffers the debug figures copy from. Their code — the buffers, their
 * grants, the combination and its programs, the frame's asks — is the `sortedTranslucency`
 * family's (`./sortedTranslucencyCode.ts`), fetched by the first image of a session whose blend
 * programs collect the layers a pixel sorts. The read side the blend programs, their layouts and the
 * debug views bind whatever the sorting does is no part of it (`blend/oit/`). Tests read the rest
 * through the kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import { sortedTranslucencyRuns } from './world/gate.ts'

export type { OitBuffers } from './oitResources.ts'

/** The sorted translucency's code once its family arrived, none before: read by what the family
 *  holds, never by an ask — a read starts no fetch. Allocation-free. */
export const sortedTranslucencyCode = () => families.sortedTranslucency.held()

/** Whether the session of `rt` may sort its layers: the sorted translucency module runs
 *  (`sortedTranslucencyRuns`, the world's word read live — on where no world opened the session) and
 *  its blend programs hold the stage that collects them (`vis.blendPipelines.oit`: the project switch
 *  `sortedTranslucentPixels` on a device that grants it). Read from the module's word and the scene's
 *  programs alone, allocation-free: a SUPERSET of what the code draws, writes
 *  or asks — the combination is started, the buffers asked and the layers collected only by programs
 *  that hold that stage. */
const sortedTranslucencyWanted = (rt: WebgpuPagesRuntime) =>
  sortedTranslucencyRuns(rt.context) && !!rt.vis.blendPipelines?.oit

/** The sorted translucency's row of the pass slots: at no point of the frame — its code is called
 *  inside the transparents' draw and the frame's steps where the renderer called it
 *  (`sortedTranslucencyCode`) —, wanted where the session's programs collect
 *  (`sortedTranslucencyWanted`). No lit resource, switch nor metric: while the code is absent the
 *  image is the one drawn while the combination compiles — the layers blended in drawing order. */
export const SORTED_TRANSLUCENCY_SLOT: PassSlot = {
  family: 'sortedTranslucency',
  points: [],
  wanted: sortedTranslucencyWanted,
}
