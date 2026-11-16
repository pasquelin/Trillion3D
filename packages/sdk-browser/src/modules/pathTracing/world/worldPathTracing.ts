import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE PATH TRACING MODULE'S WORD ON A WORLD'S VIEWS, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.pathTracingGate`), so
 * each reads it live (`pathTracingOn`): `drawn`, whether the world's views are drawn by the path
 * tracer — written in place by the module's life (`createSlotLife`), off before its first
 * start, as the module is by default. A session opened with none, a measurement's, reads its own
 * `pathTracing` setting instead.
 */
export const createPathTracingGate = (): SlotGate => ({ drawn: false })
