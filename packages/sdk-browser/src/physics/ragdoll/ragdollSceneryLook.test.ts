// How a row's scenery is drawn (`ragdollScenery.ts`), with no module: each thing with its need's
// look — the page's, else a plain standard one —, casting its shadow; what stands for a thing drawn
// too — a trampoline's posts, a car's cabin as it collides —; the mud's surface drawn where the
// world's mud is laid, casting none. Lengths in metres.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { buildNeed, layScenery } from './ragdollScenery.ts'
import { AT, BODY, sceneryOf, stubWorld } from './ragdollScenery.fixture.ts'

test("each thing is drawn with its need's look — the page's, else a plain standard one — and casts its shadow", () => {
  const stone = new Material('meshStandard', { color: '#808080' })
  const { s } = sceneryOf(stubWorld(), Infinity, { ledge: stone })
  buildNeed(s, { kind: 'ledge', height: 0.5, ahead: 0.1 })
  buildNeed(s, { kind: 'wall', height: 0.5, ahead: 0.55 })
  const [ledge] = s.nodes.get('ledge')! as Mesh[]
  const [wall] = s.nodes.get('wall')! as Mesh[]
  assert.ok(ledge.material === stone, "the page's look")
  assert.ok(wall.material !== stone, 'a need it gave none, its own')
  assert.ok(ledge.castShadow && wall.castShadow, 'both cast their shadows')
})

test("a trampoline's frame is drawn — a post under each corner, no body of its own — beside its bed", () => {
  const { world, s } = sceneryOf()
  buildNeed(s, { kind: 'trampoline', height: 0.3, give: 0.08, bounce: 0.3 })
  layScenery(s)
  const [bed, ...posts] = s.nodes.get('trampoline')! as Mesh[]
  assert.ok(bed.physics, 'its bed a body')
  assert.equal(posts.length, 4, 'four posts')
  assert.ok(
    posts.every((post) => !post.physics && post.castShadow),
    'drawn alone, casting',
  )
  assert.equal(world.added.length, 1, "the bed's spring alone joins the world")
})

test("a car's cabin is drawn as it collides: its floor the body's own mesh, its other parts carried by it", () => {
  const { s } = sceneryOf()
  buildNeed(s, { kind: 'vehicle', speed: 12, ahead: 40 })
  const body = s.object!
  const parts = body.children.filter((child): child is Mesh => child instanceof Mesh)
  // Cushion, seat back, dashboard, bonnet and two sills, beside its floor.
  assert.equal(parts.length, 6, 'its six other parts drawn on it')
  assert.ok(
    parts.every((part) => !part.physics),
    'drawn alone: the compound is its body',
  )
})

test("the mud's surface is drawn where the world's mud is laid, before the bank, casting no shadow", () => {
  const { world, s } = sceneryOf()
  buildNeed(s, { kind: 'mud', height: 0.18, ahead: 0.3, density: 1700, yield: 4000, suction: 8000 })
  layScenery(s)
  assert.ok(!s.nodes.has('mud'), 'none before it is staged')
  for (const begin of s.begins) begin()
  const [surface] = s.nodes.get('mud')! as Mesh[]
  assert.ok(Math.abs(surface.position.y - world.physics.water!.level) < 1e-12, 'at its level')
  assert.ok(
    Math.abs(surface.position.y - (AT.y + 0.18 * BODY.height)) < 1e-12,
    "level with the bank's top",
  )
  assert.ok(!surface.castShadow, 'no shadow')
  assert.ok(s.nodes.get('ledge')!.length === 1, 'its bank a ledge')
})
