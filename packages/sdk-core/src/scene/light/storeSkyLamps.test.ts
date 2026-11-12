// A lamp is nothing a capture of the sky reads (`skyInputsEpoch`): added, changed or removed under
// the air, with fog or without, the view is drawn and no capture asked — the last light taking the
// freed slot, the sun among them, holds the same numbers in another place. Nor is the image's
// finish: the exposure, the curve, the sharpening, the vignette, the irradiance of the surfaces. A
// sun removed asks one capture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ATMOSPHERE_SLOT } from '../core/atmospherePack.ts'
import type { SceneLight } from './contracts.ts'
import type { SceneLightStore } from './store.ts'
import { ASKED, DRAWN, SUN, airOf, lamp, moved, storeUnderAir } from './storeSky.fixture.ts'

/** The slot the atmosphere's block names for the air's first light: what the GPU reads it at. */
const sunSlotInBlock = (store: SceneLightStore) =>
  store.atmospherePacked[ATMOSPHERE_SLOT.lightSlots * 4]

/** The lamp removed and the lights before it, the sun last where its slot is the one taken. */
const REMOVALS: readonly { at: string; lights: readonly SceneLight[]; moves: boolean }[] = [
  { at: 'first', lights: [lamp('x'), lamp('a'), SUN], moves: true },
  { at: 'in the middle', lights: [lamp('a'), lamp('x'), SUN], moves: true },
  { at: 'last', lights: [SUN, lamp('a'), lamp('x')], moves: false },
]

for (const fogged of [false, true]) {
  const under = fogged ? 'under air and fog' : 'under air without fog'

  test(`${under}, a lamp added and changed asks no capture of the sky; the view is drawn`, () => {
    const store = storeUnderAir(fogged, [lamp('a'), SUN])
    assert.deepEqual(
      moved(store, () => store.add(lamp('b'))),
      DRAWN,
      'added',
    )
    assert.deepEqual(
      moved(store, () => store.set('a', { intensity: 7 })),
      DRAWN,
      'changed',
    )
    const away = { position: [4, 5, 6] as [number, number, number], range: 4 }
    assert.deepEqual(
      moved(store, () => store.set('b', away)),
      DRAWN,
      'moved',
    )
  })

  for (const { at, lights, moves } of REMOVALS)
    test(`${under}, a lamp removed ${at} asks no capture of the sky, the sun’s slot ${moves ? 'taken by the last light' : 'kept'}`, () => {
      const store = storeUnderAir(fogged, lights)
      const slot = store.slotOf('sun')
      assert.deepEqual(
        moved(store, () => store.remove('x')),
        DRAWN,
      )
      const now = store.slotOf('sun')
      assert.equal(now !== slot, moves, 'the premise: the sun moved into the freed slot or not')
      assert.equal(sunSlotInBlock(store), now, 'the block names the slot the sun holds now')
    })

  test(`${under}, a sun removed asks one capture`, () => {
    const store = storeUnderAir(fogged, [lamp('a'), SUN, lamp('b')])
    assert.deepEqual(
      moved(store, () => store.remove('sun')),
      ASKED,
    )
  })

  test(`${under}, the exposure, the curve, the sharpening, the vignette and the irradiance ask no capture of the sky; the view is drawn`, () => {
    const store = storeUnderAir(fogged, [SUN])
    const finish = [
      { exposure: 2 },
      { toneMapping: 'none' as const },
      { sharpness: 3 },
      { vignette: 0.9 },
      { irradiance: Array.from({ length: 27 }, (_, k) => k / 27) },
    ]
    for (const write of finish) {
      const environment = { ...airOf(fogged), ...write }
      const named = Object.keys(write)[0]
      assert.deepEqual(
        moved(store, () => store.setEnvironment(environment)),
        DRAWN,
        named,
      )
      store.setEnvironment(airOf(fogged))
    }
  })
}

test('the fog set, changed or taken away, and the air’s own numbers, each ask one capture', () => {
  const store = storeUnderAir(false, [SUN])
  assert.deepEqual(
    moved(store, () => store.setEnvironment(airOf(true))),
    ASKED,
    'the fog set',
  )
  const denser = { ...airOf(true), fog: { maxOpacity: 0.5 } }
  assert.deepEqual(
    moved(store, () => store.setEnvironment(denser)),
    ASKED,
    'the fog changed',
  )
  assert.deepEqual(
    moved(store, () => store.setEnvironment(airOf(false))),
    ASKED,
    'the fog gone',
  )
  const bare = { exposure: 1 }
  assert.deepEqual(
    moved(store, () => store.setEnvironment(bare)),
    ASKED,
    'the air gone',
  )
})
