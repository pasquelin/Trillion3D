/**
 * THE AVATAR FAMILY (`session/host/families.ts`): the controllers of what the player drives — the
 * character and any avatar `world.controls.possess` takes —, the arm camera they stand the camera on,
 * and the controls' part that possesses them (`createAvatarHands`): the possession, the character let
 * go, the halves of the world's loop an avatar steps. Fetched by the first world whose controls ask for
 * one; a world that plays none never fetches it, nor steps any of it.
 */
import { createCharacterCameraControls } from './characterControls.ts'
import type { ControlCamera } from '../../camera/controls/types.ts'
import { createAvatarCameraControls } from './avatarControls.ts'

/** The controls of the character (`'character'`) or of a possessed avatar (`'avatar'`) over `camera`. */
export const avatarCameraControls = (
  kind: 'character' | 'avatar',
  camera: ControlCamera,
  surface: HTMLElement,
) =>
  kind === 'character'
    ? createCharacterCameraControls(camera, surface)
    : createAvatarCameraControls(camera, surface)
export { createAvatarHands } from './avatarHands.ts'
