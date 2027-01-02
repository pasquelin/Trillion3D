/**
 * A WRITE HELD ON ITS PROGRAMS IS FOLLOWED ONCE, WHENEVER THEY LAND (#1592): the shadows over a
 * surface written in place are drawn again in the image that takes the write, its programs landed
 * `LATE` frames later or before the next image; and what else waits for its programs comes when they
 * land that soon.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { type Change, LATE, opened } from './runtimeChange.fixture.ts'
import { ROWS } from './runtimeChangeRows.fixture.ts'

/** The frames that enter a caster's boxes in the shadow pages to draw again. */
function followed(world: Awaited<ReturnType<typeof opened>>['world']) {
  const { writes } = world.gpu,
    frames: number[] = []
  let from = writes.length
  const note = (frame: number) => {
    const boxes = writes
      .slice(from)
      .some(({ buffer }) => /invalidateCastPages\.boxes/.test((buffer as GPUBuffer).label))
    if (boxes) frames.push(frame)
    from = writes.length
  }
  return { frames, note }
}

/** The rows whose record is held in place; a graph put on places its object anew, its shadows with it. */
const WRITTEN = [
  'a surface that comes to emit',
  'an emission beside a displaced surface',
  'a surface cut out in place',
  'a coat written in place',
]
const twice =
  (change: Change): Change =>
  (s) => {
    change(s)
    s.world.runtime.beforeFrame()
    s.paint.roughness = 0.3
  }
for (const name of WRITTEN)
  for (const soon of [true, false])
    for (const again of [false, true])
      test(`${name}, ${again ? 'written twice, ' : ''}its programs ${soon ? 'landed before the next image' : 'late'}: its shadows are drawn again once`, async (t) => {
        const { change, shows, ...world } = ROWS[name]
        const s = await opened(t, { ...world, soon, stepped: true })
        const { frames, note } = followed(s.world)
        const { held, arrived } = await s.changed(again ? twice(change) : change, shows, note)
        assert.deepEqual(held, [])
        assert.equal(frames.length, 1, `followed at frames ${frames}`)
        assert.equal(frames[0] < LATE, soon, `followed at frame ${frames[0]}`)
        assert.ok(arrived >= 0 && arrived <= frames[0], `it came at frame ${arrived}`)
      })

for (const name of [
  'a particle pool',
  'a pool of premultiplied particles',
  'a lit lamp given a contact shadow',
  'a lit lamp given a light pattern',
  'the atmosphere',
  'the automatic exposure',
  'a motion blur',
])
  test(`${name}, its programs landed at once: it comes, no frame held`, async (t) => {
    const { change, shows, first, ...world } = ROWS[name]
    const s = await opened(t, { ...world, soon: true })
    if (first) await s.changed(first)
    const { held, arrived } = await s.changed(change, shows)
    assert.deepEqual(held, [])
    // At no given frame: its code may still be loading.
    assert.ok(arrived >= 0, 'the change never came')
  })
