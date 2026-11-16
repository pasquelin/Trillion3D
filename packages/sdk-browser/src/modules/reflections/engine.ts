/**
 * The traced reflections' door to the renderer: what a frame reads of the trace while its code may be
 * absent — its row of the pass slots (`REFLECTIONS_SLOT`) and the code once its family arrived
 * (`reflectionsCode`), which the pre-light step, the transparents, the reflection view's staging and
 * the preparation's kernels call where they called it before it moved, nothing while it is absent —
 * and the types of what the lighting holds for it: its kernels (`vis.reflectionPipelines`), the
 * inputs the trace binds and the groups its kernels are bound with, kept in the trace's state of a
 * view (`lighting/reflections/traceState.ts`). Their code — the trace's kernels, its encode and
 * groups, its stages, the traced translucency — is the `reflections` family's
 * (`./reflectionsCode.ts`). The read side the lighting, the screen probes, the forward programs and
 * the debug views bind whatever the trace does is no part of it (`lighting/reflections/`). Tests
 * read the rest through the kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { families } from '../../session/host/families.ts'

export type { ReflectionPipelines } from './reflectionStages.ts'
export type { SurfaceGroups, TraceInputs } from './trace/traceGroups.ts'
export type { HardwareGroups } from './trace/traceHardwareGroups.ts'

/** The traced reflections' code once its family arrived, none before: read by what the family
 *  holds, never by an ask — a read starts no fetch. Allocation-free. */
export const reflectionsCode = () => families.reflections.held()

/** The traced reflections' row of the pass slots: at no point of the frame — its code is called by
 *  the pre-light step, the transparents and the view's staging where the renderer called it
 *  (`reflectionsCode`) —, wanted by every session, whose preparation made the trace's kernels
 *  whatever its settings say: its kernels are its code's ask (`PassSlotCode.ask`). No lit resource,
 *  switch nor metric: while the code is absent the view is staged and traced by none — the image of
 *  `reflectionQuality: 'off'`. */
export const REFLECTIONS_SLOT: PassSlot = {
  family: 'reflections',
  points: [],
  wanted: () => true,
}
