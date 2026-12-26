// The world's HLOD the cook publishes (`worldRootsDag`), read through the runtime's `worldRootDag`, each
// actor in the shape the cut rule's fixtures read (`RuleDag`): shared by the world's proofs.
import { worldRootDag } from './worldHlod.ts'
import { worldRootPages } from './worldRootPages.ts'
import { worldRootsDag, worldRootsFixture } from './worldRootsPages.fixture.ts'
import {
  encodeWorldRoots,
  encodeWorldRootsDag,
  type WorldRootsSpec,
} from '../../../../sdk-core/src/manifest/worldRootsRecords.fixture.ts'
import { readWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import type { RuleDag } from '../cut/cutRule.fixture.ts'

/** The world HLOD `spec` states, its DAG `cooked`, encoded and read as a session reads it: its
 *  binary at `world-roots.bin`. */
export const hlodOf = (spec: WorldRootsSpec, cooked: Parameters<typeof encodeWorldRootsDag>[0]) =>
  worldRootDag(
    readWorldRoots(encodeWorldRoots(spec)),
    'world-roots.bin',
    encodeWorldRootsDag(cooked, spec.version),
    worldRootPages,
  )!

/** The world the cook publishes, as the runtime reads it: its chain, placed once, and each cell's
 *  actor, whose pages, all of them in `pages` as the cut packs them, name their cell (`hlod`), the
 *  group that replaces them and the leaf units they cover, so a coverage check can read them. */
export function worldDag(merged = false) {
  const {
    chain,
    actors: read,
    pagesOf,
  } = hlodOf(worldRootsFixture(undefined, true).spec, worldRootsDag(merged))
  const actors = read.map((actor) => {
    const { cell } = actor.hlod,
      owners = actor.structure!.owners
    // The cut's `RulePage` reads a world page as the runtime reads it: a cluster carries no manifest
    // `source`, and its `primitive` names the primitive it wears, not a surface.
    const pages = pagesOf(actor.hlod).map((page, at) => ({
      ...page,
      hlod: cell,
      units: [cell, cell + 1],
      group: owners[at] < 0 ? null : owners[at],
      source: null,
    }))
    const world = { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) }
    return { ...actor, structure: actor.structure!, pages, world, leaves: read.length }
  })
  return {
    chain: { ...chain, instances: 1 },
    leaves: actors.length,
    actors: actors as unknown as (RuleDag & Pick<(typeof actors)[number], 'hlod'>)[],
    pages: actors.flatMap(({ pages }) => pages),
  }
}
