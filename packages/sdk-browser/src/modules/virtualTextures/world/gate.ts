import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE VIRTUAL TEXTURES MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.virtualTexturesGate`),
 * so each reads it live (`texturesStream`): whether the session streams the tiles its images ask of
 * its textures (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn
 * before it, as the module is on by default. Not drawn, no feedback is written, read back nor heard,
 * no tile read nor copied, no warm-up asked and no pool grown: every texture is drawn from what its
 * pages hold — its tail, pinned from the preparation, and the tiles already resident. The textures
 * stay worn, streamed again once it is drawn again.
 */
export const createVirtualTexturesGate = (): SlotGate => ({ drawn: true })
