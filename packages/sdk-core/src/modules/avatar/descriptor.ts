import { defineModule } from '../descriptor.ts'

/**
 * The avatar module: what the player drives — the character (`world.controls.kind = 'character'`),
 * any avatar `world.controls.possess` takes, and the arm camera they stand the camera on —, their
 * controllers the `avatar` family's, fetched by the first world whose controls ask for one. On unless
 * a source switches it off, so a page that says nothing plays as it always did. Off, a world's
 * controls of the character or an avatar are held as declared: the kind, the possession and its
 * callbacks, the arm's settings are taken at the call as while it runs, but no controller is made,
 * nothing of the family is fetched nor waited for, and the camera stands where it stood; its stop
 * gives back the controllers made and the controls' part the family made (the character let go, an
 * avatar's input and its arm's sweep), the avatar left in hand; its start makes them again, the family
 * fetched if it has not come. A world whose controls drive neither holds nothing of it, on or off.
 * It has no parts.
 */
export const AVATAR_MODULE = defineModule({
  name: 'avatar',
  summary:
    'What the player drives: the character, the avatars world.controls.possess takes, and the arm camera their camera stands on.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
