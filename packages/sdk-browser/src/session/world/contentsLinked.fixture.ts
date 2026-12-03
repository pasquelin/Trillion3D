import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from './contents.ts'
import { createWorldLink } from './link.ts'

/** The contents of `scene` and a link to them that counts the frames it asks (`asked.frames`). */
export function contentsLinked(scene: Parameters<typeof createWorldContents>[0]) {
  const contents = createWorldContents(scene, createWorldNotices())
  const lights = { boundsMoved() {}, held: null, holds: () => false }
  const asked = { frames: 0 }
  const link = createWorldLink({
    ...{ contents, lights: lights as never, relight() {}, repicture() {}, schedule() {}, sky() {} },
    notices: { say() {} },
    invalidate: () => void asked.frames++,
  })
  return { contents, asked, link }
}
