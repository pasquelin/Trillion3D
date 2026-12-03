// A ragdoll's root moved from one world's scene into another's: whichever world reconciles first,
// the ragdoll is the world's that holds its root. The world it left lets go of its own bodies and id
// alone — never the link, the bodies, the bones or the status the other world made it with.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'

test("its root moved into another world's scene, that world framed first: the world it left takes nothing of it from the other (no module)", () => {
  const [left, joined] = [ragdollPage(), ragdollPage()]
  const { model, ragdoll } = left.place()
  const handle = ragdoll as RagdollHandle
  left.frame()
  joined.scene.add(model)
  left.touch()
  joined.touch()
  joined.frame()
  const [engine, link] = [ragdoll.parts[0]._engine, handle._session]
  assert.ok(engine >= 0 && link, 'made in the world it joined')
  left.frame()
  assert.equal(ragdoll.parts[0]._engine, engine, "its part's body, the world it joined's")
  assert.equal(handle._session, link, "its link, the world it joined's")
})
