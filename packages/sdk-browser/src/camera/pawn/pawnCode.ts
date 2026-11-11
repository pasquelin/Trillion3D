/**
 * THE PAWN FAMILY (`session/host/families.ts`): the controllers of what the player drives — the
 * character and any pawn `world.controls.possess` takes —, the spring arm they stand the camera on,
 * and the controls' part that possesses them (`createPawnHands`): the possession, the character let
 * go, the halves of the world's loop a pawn steps. Fetched by the first world whose controls ask for
 * one; a world that plays none never fetches it, nor steps any of it.
 */
import { createCharacterCameraControls } from '../controls/characterControls.ts'
import type { ControlCamera } from '../controls/types.ts'
import { createPawnCameraControls } from './pawnControls.ts'

/** The controls of the character (`'character'`) or of a possessed pawn (`'pawn'`) over `camera`. */
export const pawnCameraControls = (
  kind: 'character' | 'pawn',
  camera: ControlCamera,
  surface: HTMLElement,
) =>
  kind === 'character'
    ? createCharacterCameraControls(camera, surface)
    : createPawnCameraControls(camera, surface)
export { createPawnHands } from '../../session/world/controls/pawnHands.ts'
