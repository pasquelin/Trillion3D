// The nodes of a loaded model taken out, written, and put back in part (#1787, `returns.ts`): the
// model is written for the node that came back, never for one still out.
//
// Mutant of every test: the node written marked in `entered`, not the one back, red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { drawInto, heldBySession, rowsDrawn, settleInto } from './returnsWalk.fixture.ts'

const writes: Record<string, (node: Object3D) => void> = {
  visible: (node) => (node.visible = false),
  castShadow: (node) => (node.castShadow = !node.castShadow),
  pose: (node) => (node.position.x = 5),
}

for (const composed of [false, true])
  for (const [field, write] of Object.entries(writes))
    for (const back of ['both', 'the second alone', 'their model with the second'])
      test(`two parts out, their ${field} written, ${back} back, poses ${composed ? '' : 'not '}composed: each back is drawn as written`, async (t) => {
        const { loaded, drawn } = loadedModel(meshLinks(2))
        drawn.forEach((mesh, k) => (mesh.name = `part ${k}`))
        const parts = drawn.map(({ name }) => loaded.getObjectByName(name)!),
          parents = parts.map((part) => part.parent!)
        const scene = object.group().add(loaded),
          { contents, link } = contentsLinked(scene),
          held = heldBySession(composed)
        t.after(() => (contents.dispose(), contents.cuts.dispose()))
        scene.traverse((node) => (node._link = link))
        contents.changed(scene)
        await settleInto(contents, scene, held)
        const row = (k: number) => rowsDrawn(contents, held, [loaded])[`0 mesh ${k} 0`]
        const before = [row(0), row(1)]
        const whole = back.startsWith('their'),
          both = back === 'both'
        if (whole) scene.remove(loaded)
        parts.forEach((part, k) => parents[k].remove(part))
        parts.forEach(write)
        if (both) parents[0].add(parts[0])
        parents[1].add(parts[1])
        if (whole) scene.add(loaded)
        const wanted = (k: number) => {
          if (field === 'visible') return [0]
          const row = [...before[k]]
          if (field === 'pose') row[12] = 5
          else row[17] ^= SHADOWLESS_ROOT
          return row
        }
        for (const settle of [false, true]) {
          if (settle) await settleInto(contents, scene, held)
          else drawInto(contents, scene, held)
          for (const k of both ? [0, 1] : [1])
            assert.deepEqual(row(k), wanted(k), `part ${k}, ${settle ? 'settled' : 'first image'}`)
        }
      })
