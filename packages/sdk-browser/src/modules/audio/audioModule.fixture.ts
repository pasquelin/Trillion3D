// A world's sound under its own modules, the audio module's life given to them as a world's parts
// give it, and what the audio module's tests read of it: where a context started a sound, the page's
// timers held by hand, the page left with no context open.
import type { TestContext } from 'node:test'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { families } from '../../session/host/families.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { audioWorld } from './audioWorld.fixture.ts'
import type { FakeContext } from './fakeAudio.fixture.ts'

/** A world's sound under its own modules, the audio module's life given to them as a world's
 *  parts give it (`worldParts.ts`); `drawn` counts the times its lights were asked again. */
export function worldOf(t: TestContext) {
  const world = audioWorld()
  let drawn = 0
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => void drawn++,
    lives: { audio: world.listener._life },
  })
  t.after(() => modules.dispose())
  return { ...world, modules, drawn: () => drawn }
}

/** Where each source `context` made for `sound` started in its buffer, in seconds. */
export const startsOf = (context: FakeContext, sound: Sound) =>
  context.sources.filter((source) => source.buffer === sound.buffer).map((s) => s.started?.[1])

/** The page's timers held by hand, from now on: the close of the page's context waits for the
 *  fades of what a stop stopped, `ms` milliseconds of them run by `tick`. */
export function handTimers(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return (ms: number) => t.mock.timers.tick(ms)
}

/** The page left with no context open: whatever it held closed, as a stop closes it. */
export async function noContext() {
  const { heldPageContext } = await families.pageAudio.load()
  heldPageContext().letGo(0)
  await new Promise((settle) => setTimeout(settle, 1))
}
