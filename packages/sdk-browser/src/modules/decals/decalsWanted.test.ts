// T4 for the decals: their row of the pass slots (`DECALS_SLOT.wanted`, `./wanted.ts`) wants every
// image their code would draw or write in. Over every combination of what decides it — the scene's
// decals (no store, an empty one, one decal that lays and emits), the view lit or painted by a
// diagnostic, the module's word (none, on, off), the surfaces' targets made or not —, wherever
// today's code asks a program (`askDecalPrograms`), lays a decal (`encodeDecals`) or adds its
// emission (`encodeDecalEmission`), the row wants the image: a session waits for the code wherever
// it would draw a decal. And it wants none where the module is off, the scene holds no decal or a
// diagnostic paints the view: a page without a decal drawn never fetches the code.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { askDecalPrograms, encodeDecalEmission, encodeDecals } from './decalFrame.ts'
import { DECALS_SLOT } from './engine.ts'
import { decalRuntime, landed, placed } from './decalRuntime.fixture.ts'

const DECALS = ['no store', 'empty', 'one'] as const
const WORDS = ['none', 'on', 'off'] as const

/** One combination of what decides the row. */
interface Combination {
  decals: (typeof DECALS)[number]
  lit: boolean
  word: (typeof WORDS)[number]
  targets: boolean
}

/** Every combination, each once. */
const COMBINATIONS: readonly Combination[] = DECALS.flatMap((decals) =>
  [true, false].flatMap((lit) =>
    WORDS.flatMap((word) => [true, false].map((targets) => ({ decals, lit, word, targets }))),
  ),
)

/** A combination as an assertion names it. */
const named = ({ decals, lit, word, targets }: Combination) =>
  `${decals}, ${lit ? 'lit' : 'painted'}, word ${word}, ${targets ? 'targets' : 'no targets'}`

/** A frame of `combination`, its one decal in view, laying and emitting. */
function frameOf({ decals, lit, word, targets }: Combination) {
  const store = decals === 'no store' ? undefined : createSceneDecalStore()
  if (decals === 'one') store!.add({ id: 'sign', matrix: placed(0), emissive: [1, 1, 1] })
  const gate = word === 'none' ? undefined : { drawn: word === 'on' }
  return decalRuntime(store, { diagnostic: lit ? 'beauty' : 'xray', targets, gate })
}

/** What today's code does in an image of a combination's frame (`frameOf`): the programs it asks,
 *  then, once they landed, the draws it encodes at both its points. */
async function workOf({ device, rt, cam }: ReturnType<typeof frameOf>) {
  const encode = () => {
    const encoder = device.createCommandEncoder()
    return encodeDecals(rt, device, encoder, cam) + encodeDecalEmission(rt, device, encoder)
  }
  askDecalPrograms(rt, device)
  const asked = heldCompiles(device).length
  encode()
  await landed()
  return { asked, drawn: encode() }
}

test("the decals' row wants every image their code asks a program, lays a decal or adds an emission in", async () => {
  const missed: string[] = []
  let working = 0
  for (const combination of COMBINATIONS) {
    // The row reads the context and the view alone, which the work leaves as they were.
    const frame = frameOf(combination)
    const { asked, drawn } = await workOf(frame)
    if (!asked && !drawn) continue
    working++
    if (!DECALS_SLOT.wanted(frame.rt)) missed.push(named(combination))
  }
  assert.equal(COMBINATIONS.length, 36)
  assert.ok(working > 0, 'the oracle sees the decals drawn')
  assert.deepEqual(missed, [])
})

test('the oracle sees both points: the decal faded and laid over the surfaces, its emission added', async () => {
  const lit = { decals: 'one', lit: true, word: 'none', targets: true } as const
  // Its programs: the fade, the lay and the emission; its draws: the fade, the lay, the emission.
  assert.deepEqual(await workOf(frameOf(lit)), { asked: 3, drawn: 3 })
})

test('the row wants no image of a world whose module is off, whose scene holds no decal, nor of a painted view', () => {
  for (const combination of COMBINATIONS) {
    const { decals, lit, word } = combination
    const draws = decals === 'one' && lit && word !== 'off'
    assert.equal(DECALS_SLOT.wanted(frameOf(combination).rt), draws, named(combination))
  }
})
