// A pool's draw words (`drawWords.ts`) and the draw's text a view's plane cuts by: from the pool's
// frame in double precision, the view's axes and plane moved into it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../../sdk-core/src/modules/particles/emitter.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords, writePlaceDraw, writeViewAxes } from './drawWords.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { particleDrawShader } from './gpu/particlesWgsl.ts'
import { PLAIN_LOOK } from '../../gpu/core/engineShaders.particles.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

test('a pool 10 km out is drawn from its origin: the words hold to the millimetre', () => {
  const pool = new ParticleEmitter({ capacity: 8, origin: [1e4, 0, 1e4], size: 0.5 }).pool,
    eye = [1e4 + 0.001, 0, 1e4],
    view = [...IDENTITY.slice(0, 12), -eye[0], -eye[1], -eye[2], 1],
    words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, view)
  // Origin to eye and back, the softness (a pool's size by default): each to the millimetre.
  const got = [12, 13, 15, 28, DRAW.at.softness].map((i) => words[i])
  assert.deepEqual(got, [-0.001, 0, 1, 0.001, 0.5].map(Math.fround))
})

test('a view’s axes are the camera’s, whatever the camera turns to or the view mirrors, and a pool’s words keep them', () => {
  const pool = new ParticleEmitter({ capacity: 8, origin: [3, 0, -2] }).pool,
    words = new Float32Array(DRAW_FLOATS)
  // A camera at the origin turned a quarter to its left looks along −x, its right along −z; the
  // mirrored one has its axes in the other hand, and still looks the same way.
  const turned = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1],
    mirrored = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]
  for (const [world, right] of [
    [turned, [0, 0, -1]],
    [mirrored, [0, 0, 1]],
  ] as const) {
    // A camera of scale 2 has the same unit axes.
    writeViewAxes(
      words,
      world.map((x) => 2 * x),
    )
    writeDrawWords(words, pool, IDENTITY)
    const axes = [DRAW.at.right, DRAW.at.up, DRAW.at.forward].map((at) =>
      Array.from(words.slice(at, at + 3)),
    )
    for (const [got, want] of [
      [axes[0], right],
      [axes[1], [0, 1, 0]],
      [axes[2], [-1, 0, 0]],
    ])
      got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-6, `${got} is not ${want}`))
  }
})

test('a pool takes the view’s clip plane from its origin, none for a view without', () => {
  const pool = new ParticleEmitter({ capacity: 8, origin: [3, 4, -20] }).pool,
    words = new Float32Array(DRAW_FLOATS)
  // The world plane z = -5 keeps what lies above it: a particle at local z, at z - 20 in the world.
  writeDrawWords(words, pool, IDENTITY, [0, 0, 1, 5])
  assert.deepEqual(Array.from(words.slice(DRAW_FLOATS - 4)), [0, 0, 1, -15])
  // Slanted: the offset moves by the normal's dot with the origin.
  writeDrawWords(words, pool, IDENTITY, [0.6, 0, 0.8, 2])
  assert.ok(Math.abs(words[DRAW_FLOATS - 1] - (2 + 0.6 * 3 + 0.8 * -20)) < 1e-6)
  writeDrawWords(words, pool, IDENTITY)
  assert.deepEqual(Array.from(words.slice(DRAW_FLOATS - 4)), [0, 0, 0, 0])
})

test('a device with clip distances cuts the disc in its vertex stage, one without tests each fragment entry, a view without a plane draws with neither', () => {
  const native = particleDrawShader(PLAIN_LOOK, 'distance')
  assert.ok(native.includes('enable clip_distances;'))
  assert.ok(native.includes('@builtin(clip_distances) clipDistances:array<f32,1>'))
  assert.ok(native.includes('-> OutClipped {') && native.includes('OutWithClip(o,1.0)'))
  assert.ok(native.includes('OutWithClip(o,planeDistance(draw.clipPlane, o.local))'))
  assert.ok(!native.includes('particleClipped'))
  const pixel = particleDrawShader(PLAIN_LOOK, 'pixel')
  for (const entry of ['fs(in: Out) -> @location(0) vec4f', 'fsRouted(in: Out) -> Routed'])
    assert.ok(
      pixel.includes(`@fragment fn ${entry} {\n if (particleClipped(in)) { discard; }`),
      entry,
    )
  assert.ok(!pixel.includes('clip_distances'))
  // The module of a view without a plane: no member, no distance, no test.
  const plain = particleDrawShader(PLAIN_LOOK)
  for (const text of ['clip_distances', 'clipPlane', 'particleClipped', 'OutClipped'])
    assert.ok(!plain.includes(text), `${text} is not in the plain module`)
})

test("a draw's words written last are let go with their draw's state: nothing of the module holds them", async () => {
  const words = (() => {
    const out = new Float32Array(DRAW_FLOATS)
    writePlaceDraw(out, { member: 3, slots: { start: 8 } } as Parameters<typeof writePlaceDraw>[1])
    assert.equal(new Uint32Array(out.buffer)[DRAW.at.member], 3)
    return new WeakRef(out)
  })()
  assert.ok(await collectUntil(() => !words.deref()), 'a closed session leaves no words behind')
})
