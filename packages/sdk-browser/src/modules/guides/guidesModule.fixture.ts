// What the guides module's tests share: a world's modules over a guide set alone, the life of its
// guides giving back a pass, and a set that counts the frames it asks.
import type { TestContext } from 'node:test'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { releaseGuidePass } from '../../frame/render/encodeGuides.ts'
import { createGuideSet, type GuideSet } from './guideSet.ts'
import { createGuidesLife } from './guidesLife.ts'

/** A segment ten units ahead of a camera at the origin. */
export const segment = [0, 0, -10, 1, 0, -10]

/** What a release gives back: a session's GPU state, its guide pass and its device. */
export type Gpu = Parameters<typeof releaseGuidePass>[0]

/** A world's modules over `guides`, the life of the guides giving back `gpu`'s pass: whether each
 *  release found one. */
export function modulesOver(t: TestContext, guides: GuideSet, gpu: Gpu = {} as Gpu) {
  const released: boolean[] = []
  const life = createGuidesLife(guides, () => void released.push(releaseGuidePass(gpu)))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { guides: life },
  })
  t.after(() => modules.dispose())
  return { page: modules.page, released }
}

/** Guides that count the frames they ask, under a world's modules. */
export function worldOf(t: TestContext) {
  const asked = { frames: 0 }
  const guides = createGuideSet(() => asked.frames++)
  return { guides, asked, ...modulesOver(t, guides) }
}
