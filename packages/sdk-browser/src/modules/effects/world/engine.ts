/**
 * The effects' light door to the core: the world's gate on its chain (`EffectsGate`), which its
 * settings hold and every session reads; whether its chain can draw — what a frame waits for the
 * effects' code for —; the life the module's hooks switch; and the bytes the chain's targets take,
 * which the memory budget reserves (`../effectChainBytes.ts`). Its files are the passes' switches
 * and sizes alone, no code of a kind: the passes load behind the code families
 * (`check:module-borders`), the renderer reads the rest through `../engine.ts`.
 */
export { chainMayDraw, createEffectsGate, type EffectsGate } from './gate.ts'
export { createEffectsLife } from './effectsLife.ts'
export { effectChainBytesAt } from '../effectChainBytes.ts'
