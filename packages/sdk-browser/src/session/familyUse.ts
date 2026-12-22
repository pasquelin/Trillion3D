import { debugMode } from './host/debugMode.ts'
import { families, familiesArriving } from './host/families.ts'
import { frameFamilies, type Held } from './frameFamilies.ts'
import type { MeasuredWorldOptions } from './options.ts'
import type { PageBarrier } from './pageBarrier.ts'

/**
 * What the next frame waits for, as for any resource of its scene: the families it draws with
 * still on their way, started now, and a wait for pages drawing its images (`barrier`,
 * `pageBarrier.ts`). `undefined` when none is: the frame draws. A frame that waits is not drawn —
 * neither in the session's own loop nor in a host-led one (`world.render`) —, and nothing steps
 * ahead of it: the first frame drawn is the one the loop draws first.
 */
export const frameWaits = (held: Held, barrier?: Pick<PageBarrier, 'running'>) =>
  familiesArriving(frameFamilies(held)) ?? barrier?.running

/** The code of the families the next frame draws with that is downloading, in words: a pure read,
 *  which starts none, where `frameWaits` does. */
export const familiesOnTheirWay = (held: Held) =>
  frameFamilies(held)
    .filter((name) => families[name].downloading())
    .map((name) => `the code of the ${name} family`)

/**
 * The families a session opening on `options` loads with its scene (`prepare.ts`): those its
 * first frame draws with, the controls of what the player drives while the world's controls wait
 * for them (the avatar family) — its first image is the character's or the avatar's —, and the
 * measurement's provenance when a diagnostic channel listens or debug mode is on. Started at once,
 * awaited before the session opens; once it is open no frame waits for the avatar family
 * (`frameFamilies`).
 */
export function sessionFamilies(options: MeasuredWorldOptions, listened: boolean) {
  const names = [...frameFamilies(options)]
  if (options.avatars?.waiting) names.push('avatar')
  if (listened || debugMode()) names.push('measurement')
  return familiesArriving(names)
}
