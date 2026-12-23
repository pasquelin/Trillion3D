// A metal before a mirror (`mirrorMetalsPage.ts`, #1740): in the image of a planar reflection a polished metal ball holds the sky's light, as
// the reflection rays show it in a twin world without the mirror, within `APART` levels of 255 a channel, and the light a cube capture
// holds of a wall behind the eye. Red before the mirrored view's surfaces read the sky light and the captures: the ball black in the mirror.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/mirror-metals.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'
import type { run } from './mirrorMetalsPage.ts'

type Readings = Awaited<ReturnType<typeof run>>
type Reading = Exclude<Readings['mirror'], { error: string }>

/** The levels of 255 the ball in the mirror may stand from the traced one, a channel. */
const APART = 16
/** The levels of 255 the wall's red stands over the sky's blue at least, where the ball reflects it. */
const REDDER = 60
/** The most of 255 the ball may hold in the closed room, a tenth of white in linear light: under the daylight over the room the sky's blue is whole white. */
const INDOORS = 89

let readings: Promise<Readings> | undefined
async function readingOf(name: keyof Readings) {
  readings ??= runPageProof(
    resolve(import.meta.dirname, 'mirrorMetalsPage.ts'),
    'mirrorMetals',
  ) as unknown as Promise<Readings>
  const got = (await readings)[name]
  console.log(name, JSON.stringify(got))
  assert.ok(!('error' in got), `${name}: ${'error' in got ? got.error : ''}`)
  assert.ok((got as Reading).holds, `${name}: the world holds`)
  return got as Reading
}

test('a polished metal in a mirror holds the light of the sky, as the traced reflection does', async () => {
  const mirror = await readingOf('mirror'),
    traced = await readingOf('traced')
  mirror.ball.forEach((level, c) => {
    assert.ok(level > APART, `channel ${c}: ${level}, black`)
    assert.ok(
      Math.abs(level - traced.ball[c]!) <= APART,
      `channel ${c}: ${level} in the mirror, ${traced.ball[c]} traced`,
    )
  })
})

test('it holds what a cube capture around it saw, over the sky', async () => {
  const captured = await readingOf('captured'),
    traced = await readingOf('tracedWall')
  assert.equal(captured.captures, 1, 'the capture made')
  for (const [name, { wall }] of Object.entries({ captured, traced }))
    assert.ok(wall[0]! - wall[2]! > REDDER, `${name}: the wall's red, ${wall}`)
})

test('in a closed room lit by a lamp under a daylight sky it never shows the sky', async () => {
  const room = await readingOf('room'),
    traced = await readingOf('tracedRoom')
  for (const [name, { ball }] of Object.entries({ room, traced }))
    assert.ok(
      ball.every((level) => level <= INDOORS),
      `${name}: ${ball}, the sky`,
    )
})
