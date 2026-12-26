import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from './contents.ts'
import { createWorldLink } from './link.ts'

/** The contents of `scene` and a link to them that counts the frames and the lights it asks (`asked`). */
export function contentsLinked(scene: Parameters<typeof createWorldContents>[0]) {
  const contents = createWorldContents(scene, createWorldNotices())
  return { contents, ...linkOf(contents) }
}

/** A link to `contents`, those of a world whose code is still on its way included. */
export function linkOf(contents: ReturnType<typeof createWorldContents>) {
  const lights = { boundsMoved() {}, structure() {}, held: null, holds: () => false }
  const asked = { frames: 0, relights: 0 }
  const link = createWorldLink({
    ...{ contents, lights: lights as never, repicture() {}, schedule() {}, sky() {} },
    notices: { say() {} },
    relight: () => void asked.relights++,
    invalidate: () => void asked.frames++,
  })
  return { asked, link }
}
