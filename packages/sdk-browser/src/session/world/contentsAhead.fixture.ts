// What the tests of a world whose session's code arrives late share (`contentsAhead.test.ts`,
// `contentsAheadMembers.test.ts`, `lateCode.test.ts`): a box of a width, the width a cut was made
// at, the page's digests held, a scene's contents ahead of their code.
import type { TestContext } from 'node:test'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { worldContents } from './contentsAhead.ts'
import { contentsOn } from './contents.ts'
import type { Cut } from './cuts.ts'

export const box = (width: number) =>
  object.mesh(geometry.box(width, 1, 1), material.meshStandard()) as Mesh

/** The width of the box `cut` was made of. */
export function widthOf({ drawn: { positions } }: Cut) {
  let most = 0
  for (let at = 0; at < positions.length; at += 3) most = Math.max(most, positions[at] * 2)
  return most
}

/** The digests of the page held (`crypto.subtle.digest`), each let through by the test: the read of
 *  a mesh's content waits for its own. */
export function heldDigests(t: TestContext) {
  const real = crypto.subtle.digest.bind(crypto.subtle)
  const held: (() => void)[] = []
  t.mock.method(crypto.subtle, 'digest', async (name: string, data: BufferSource) => {
    await new Promise<void>((through) => held.push(through))
    return real(name, data)
  })
  return held
}

type Family = NonNullable<Parameters<typeof worldContents>[4]>

/** The family of the contents' code, landing once `land` is called. */
function lateFamily() {
  const told: (() => void)[] = []
  let landed = () => {}
  const landing = new Promise<void>((resolve) => (landed = resolve))
  const family: Family = {
    arrived: false,
    load: () => landing.then(() => ({ contentsOn })),
    waitArrival: (holder, tell) => void told.push(() => tell(holder, { contentsOn })),
  }
  const land = () => {
    family.arrived = true
    for (const tell of told) tell()
    landed()
  }
  return { family, land }
}

/** A scene of `nodes` and its contents, their code on its way. */
export function ahead(nodes: Parameters<ReturnType<typeof object.group>['add']>) {
  const scene = object.group()
  for (const node of nodes) scene.add(node)
  const { family, land } = lateFamily()
  const notices = createWorldNotices()
  const { contents, code } = worldContents(scene, notices, undefined, {}, family)
  let asked = 0
  contents.watch.asked = () => void asked++
  contents.changed(scene)
  return { scene, contents, code, land, notices, asks: () => asked }
}

/** The scene changed by `change`, told, and its meshes cut. */
export function changed({ scene, contents, code }: ReturnType<typeof ahead>, change: () => void) {
  change()
  contents.changed(scene)
  code.cut()
}
