import type { TestContext } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import { drawInto, frameInto, heldBySession, settleInto } from './returnsWalk.fixture.ts'

/** The world of `tops` and a session that draws it, its poses composed where `composed`: `image`,
 *  what stands; `frame`, resolved and seated once; `settle`, till nothing is left to seat. */
export async function drawnWorld(t: TestContext, tops: readonly Object3D[], composed: boolean) {
  const scene = object.group()
  for (const top of tops) scene.add(top)
  const { contents, link } = contentsLinked(scene),
    held = heldBySession(composed)
  t.after(() => (contents.dispose(), contents.cuts.dispose()))
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await settleInto(contents, scene, held)
  return {
    ...{ scene, contents, held },
    image: () => drawInto(contents, scene, held),
    frame: () => frameInto(contents, scene, held),
    settle: () => settleInto(contents, scene, held),
  }
}
