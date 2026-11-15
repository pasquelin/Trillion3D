import { defineModule } from '../descriptor.ts'

/**
 * The animation module: what a world's step advances of the animation — the mixers' clips, with
 * the animation graphs and the montages they play, and, a part of its own (`cinematics`), the
 * playing sequences. On unless a source switches it off, so a page that says nothing animates as
 * it always did. Off, the world's step advances no mixer and no sequence, and its frames wait for
 * none of the animation's code: every mixer, action, sequence and cine camera stays as declared and
 * holds its pose, and goes on from there when it is switched back on — no time it did not live is
 * caught up. The page's makers name no world, so they are the page's whatever a world says: the
 * clips, mixers and their calls are made at once, and `animation.graph`, `animation.sequence`,
 * `animation.curve` and `camera.cine` still fetch their code. The deformation's animation banks
 * are not the module's: their clocks advance whatever it says.
 */
export const ANIMATION_MODULE = defineModule({
  name: 'animation',
  summary:
    "What a world's step advances of the animation: its mixers' clips, with the graphs and montages they play, and its playing sequences.",
  enabledByDefault: true,
  requires: [],
  parts: ['cinematics'],
})
