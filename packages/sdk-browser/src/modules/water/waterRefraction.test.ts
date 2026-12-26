// Where thin water shows what lies behind it: the shipped volume run over the uniforms the engine writes of a camera above a
// flat bed, whose depth the copy holds. The bed is read where the ray bent by the water meets it, worked out here from the
// angles alone (Snell's law), at every display size, render scale, downsample of the copy and projection.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { holds, seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'
import { WATER_REFLECTION_CODE } from './waterLayout.ts'

for (const flat of [false, true])
  test(`still water shows its bed where Snell's law bends it, ${flat ? 'orthographic' : 'perspective'}`, () => {
    for (const depth of [0.5, 2])
      for (const pitch of [35, 60])
        for (const at of [
          [0.5, 0.5],
          [0.7, 0.6],
        ]) {
          const [, down] = holds({ depth, pitch, flat, at })
          assert.ok(down! > 4, `the bed is raised toward the eye, read ${down} pixels lower`)
        }
  })

test('the bed is read at the same place of the image at both display sizes, both scales and both downsamples', () => {
  for (const at of [
    [0.5, 0.5],
    [0.6, 0.55],
  ])
    for (const display of [
      [640, 360],
      [1920, 1080],
    ] as const)
      for (const scale of [1, 0.5])
        for (const factor of [1, 2]) {
          const shot: Shot = { depth: 0.5, pitch: 45, at },
            whole = holds(shot),
            got = holds({ ...shot, display, scale, factor })
          got.forEach((c, i) =>
            assert.ok(Math.abs(c / display[i]! - whole[i]! / [640, 360][i]!) * display[i]! < 0.5),
          )
        }
})

test('a normal that leans as on a wave moves the bed by pixels, the other way', () => {
  for (const lean of [10, -10]) {
    const [across] = holds({ depth: 0.5, pitch: 90, lean, display: [1920, 1080] })
    assert.ok(Math.abs(across!) > 4, `${across} pixels`)
    assert.equal(Math.sign(across!), -Math.sign(lean))
  }
})

test('the bed moves as far as the water is deep, and not at all at the shore', () => {
  const down = [0.4, 0.2, 0.1, 0.05].map((depth) => holds({ depth, pitch: 45 })[1]!)
  for (let i = 1; i < down.length; i++) assert.ok(Math.abs(down[i - 1]! / down[i]! - 2) < 0.15)
  assert.ok(Math.abs(seen({ depth: 1e-3, pitch: 45 }).got[1]!) < 0.1)
  assert.ok(Math.abs(seen({ depth: 0, pitch: 45 }).got[1]!) < 1e-3)
})

test('an index of one reads the bed where it stands without the water', () => {
  for (const flat of [false, true])
    for (const lean of [0, 10])
      for (const at of [
        [0.5, 0.5],
        [0.8, 0.3],
      ])
        for (const c of seen({ depth: 2, pitch: 45, ior: 1, lean, at, flat }).got)
          assert.ok(Math.abs(c) < 1e-3, `${c} pixels`)
})

test('a ray that grazes the water stays bounded, and an object before the water leaves the read at the pixel', () => {
  for (const lean of [0, 60, -60, 85]) {
    const { got, path } = seen({ depth: 2, pitch: 12, lean, at: [0.5, 0.35] })
    for (const c of [...got, path]) assert.ok(Number.isFinite(c), `${c} for a lean of ${lean}`)
    assert.ok(path < 200 / 0.05, `${path} cm for a lean of ${lean}`)
  }
  // The moved read finds the object alone: the water's path is the pixel's own, along the eye's ray.
  const { path } = seen({ depth: 0.5, pitch: 45, hidden: true })
  assert.ok(Math.abs(path - 50 * Math.SQRT2) < 0.5, `${path} cm`)
})

test('beside an object before the water, the bed goes on up to it, and never shows the object', () => {
  const edge = 400,
    shot: Shot = { depth: 2, pitch: 90, flat: true, lean: 25, turn: 180, hiddenFrom: edge }
  let before: number | undefined,
    turned = 0
  for (let x = edge - 80; x < edge; x++) {
    const inside = seen({ ...shot, at: [(x + 0.5) / 640, 0.5] }).read[0]! * 640
    assert.ok(inside < edge + 1, `read at ${inside} from ${x}, on the object`)
    if (before !== undefined) {
      assert.ok(Math.abs(inside - before) < 2.5, `a jump from ${before} to ${inside} at ${x}`)
      if (inside < before - 0.2) turned++
    }
    before = inside
  }
  assert.ok(turned > 5, `the bent ray meets the object from ${turned} pixels`)
})

test('between two objects before the water, the bed is read between them', () => {
  const [from, to] = [394, 400],
    shot: Shot = { depth: 2, pitch: 90, flat: true, lean: 25, turn: 180 }
  let moved = 0
  for (let x = from + 1; x < to - 1; x++) {
    const { read } = seen({
      ...{ ...shot, hiddenBefore: from, hiddenFrom: to },
      at: [(x + 0.5) / 640, 0.5],
    })
    const at = read[0]! * 640
    assert.ok(at > from - 1 && at < to + 1, `read at ${at} from ${x}, on an object`)
    if (at > x + 1) moved++
  }
  assert.ok(moved > 1, `the bed is bent for ${moved} pixels`)
})

// Straight down in an orthographic view, a wave's normal alone takes the read to each side; still water takes it down a slanted one.
for (const [side, how] of [
  ['left', { pitch: 90, flat: true, lean: 25, turn: 0 }],
  ['right', { pitch: 90, flat: true, lean: 25, turn: 180 }],
  ['top', { pitch: 90, flat: true, lean: 25, turn: 90 }],
  ['bottom', { pitch: 90, flat: true, lean: 25, turn: 270 }],
  ['bottom', { pitch: 45 }],
] as const)
  test(`up to the ${side} edge of the image, seen from ${how.pitch}°, each pixel reads a place of its own, inside it`, () => {
    const axis = side === 'left' || side === 'right' ? 0 : 1,
      last = side === 'right' || side === 'bottom'
    let before: number | undefined
    for (let k = 60; k >= 0; k--) {
      const place = [320.5, 180.5]
      place[axis] = last ? [640, 360][axis]! - 0.5 - k : k + 0.5
      const at = [place[0]! / 640, place[1]! / 360],
        shot: Shot = { depth: 2, ...how, at },
        { read, path, way } = seen(shot)
      // How far inside the image the bed is read, in pixels: ever nearer the edge, by a share of a pixel at least.
      const inside = (last ? 1 - read[axis]! : read[axis]!) * [640, 360][axis]!
      assert.ok(inside >= 0.5, `${inside} pixels inside at ${k}`)
      if (k > 0 && before !== undefined) {
        const step = before - inside
        assert.ok(step > 0.15 && step < 1.2, `a step of ${step} pixels at ${k}`)
      }
      before = inside
      // The water's path is that of the light which was read.
      assert.ok(Math.abs(path / way - 1) < 0.01, `${path} cm, not ${way}`)
    }
  })

test('water with no bed behind the pixel shows the pixel itself, by one read, though a bed lies beside', () => {
  // The bed begins right of the pixel's column, then at the next texel, which weighs a hair in the pixel's own read.
  for (const bedFrom of [340, 321]) {
    const { got, reads } = seen({ depth: 0.5, pitch: 45, at: [320.5 / 640, 180.5 / 360], bedFrom })
    assert.equal(reads, 1)
    for (const c of got) assert.ok(Math.abs(c) < 1e-3, `${c} pixels`)
  }
})

test('clear water says how much of its colour is the sky: all of it with no bed, none over a bed nor in water that lets nothing through', () => {
  const bare = { depth: 0.5, pitch: 45, bedFrom: 1000 }
  const open = seen(bare)
  for (const share of open.skyShare) assert.ok(Math.abs(share - 1) < 1e-6, `a share of ${share}`)
  assert.deepEqual(seen({ ...bare, absorbs: 0.01 }).skyShare, [0, 0, 0])
  assert.deepEqual(seen({ depth: 0.5, pitch: 45 }).skyShare, [0, 0, 0], 'a bed: no fog of the sky')
})

test('a bed ever deeper is read ever nearer one place, with no jump', () => {
  let before: readonly number[] | undefined
  for (let depth = 100; depth < 1e7; depth *= 1.5) {
    const { got } = seen({ depth, pitch: 45, display: [1920, 1080] })
    if (before)
      assert.ok(Math.abs(got[1]! - before[1]!) < 8, `${got} after ${before} at ${depth} m`)
    before = got
  }
})

test('the bed moves without a jump as a wave turns its back to the eye', () => {
  let before: readonly number[] | undefined
  for (let lean = 6; lean < 20; lean += 0.05) {
    const { got } = seen({ depth: 0.5, pitch: 12, lean, turn: 270 })
    if (before) {
      const step = Math.hypot(got[0]! - before[0]!, got[1]! - before[1]!)
      assert.ok(step < 0.3, `${step} pixels at a lean of ${lean}`)
    }
    before = got
  }
})

// A pole planted in half a metre of still water, leaning to the right as it goes down, seen from 30° above.
const POLE = { x: 0.13, z: -6.5, lean: -0.27, half: 0.025, top: 1.2 }
const POLE_SHOT: Shot = { depth: 0.5, pitch: 30, display: [1920, 1080], pole: POLE }

for (const [how, wave] of [
  ['still water', {}],
  ['a wave that leans toward the eye', { lean: 8, turn: 90 }],
  ['a wave that leans aside', { lean: 8, turn: 200 }],
] as const)
  test(`an object planted in the water is shown once, where the law bends it, under ${how}`, () => {
    let under = 0
    for (let y = 470; y < 640; y += 8) {
      let off = 0
      for (let x = 900; x < 1010; x++) {
        const shot = { ...POLE_SHOT, ...wave, at: [(x + 0.5) / 1920, (y + 0.5) / 1080] },
          { pole, above, covered, meets } = seen(shot)
        if (covered) continue
        assert.ok(above < 1e-3, `(${x}, ${y}) shows ${above} of the pole above the water`)
        if (meets) under++
        if (pole > 0.5 !== meets) off++
      }
      // Seven pixels wide: its two edges may each round by a pixel, never a copy beside it.
      assert.ok(
        off <= 3,
        `row ${y}: ${off} pixels show the pole where it is not, or the bed where it is`,
      )
    }
    assert.ok(under > 20, `the pole is seen under the water by ${under} pixels`)
  })

// The pole of the proof on the card (`tests/gpu/water/water-pole.gpu.ts`), a box, seen from nearby in a small image: a pixel is two
// centimetres of the water, so the ray's places lie far apart beside the pole's width.
const NEAR_POLE: Shot = {
  ...{ depth: 0.5, eye: 2, pitch: Math.atan(2 / 3.4) / DEG2RAD, display: [480, 360] },
  pole: { x: 0.15, z: -3.4, lean: -0.309, half: 0.026, top: 0.955, deep: 0.025 },
}

for (const pyramid of [undefined, 'none'] as const)
  test(`a thick pole seen from nearby shows no copy of its part under the water beside it, ${pyramid ?? 'the'} pyramid`, () => {
    let [rows, reads, pixels] = [0, 0, 0]
    for (let y = 180; y < 206; y += pyramid ? 5 : 1) {
      let [stretches, off, was] = [0, 0, false]
      for (let x = 230; x < 262; x++) {
        const got = seen({ ...NEAR_POLE, pyramid, at: [(x + 0.5) / 480, (y + 0.5) / 360] }),
          green = !got.covered && got.pole > 0.5
        if (green && !was) stretches++
        if (!got.covered && green !== got.meets) off++
        was = green
        reads += got.reads
        pixels++
      }
      assert.ok(stretches < 2, `row ${y} shows the part under the water ${stretches} times`)
      assert.ok(off <= 2, `row ${y}: ${off} pixels off where the law bends the pole`)
      rows += stretches
    }
    assert.ok(rows > (pyramid ? 3 : 20), `the pole is seen under the water on ${rows} rows`)
    assert.ok(reads < (pyramid ? 12 : 9) * pixels, `${reads / pixels} reads a pixel`)
  })

/** Pixels spread over the lower part of a 1920 by 1080 image. */
const SPREAD = [310, 500, 690, 880].flatMap((y) =>
  [200, 700, 1300].map((x) => [(x + 0.5) / 1920, (y + 0.5) / 1080]),
)

test('over an open bed the depth pyramid spares the way: few reads however deep the water, the same bed shown', () => {
  for (const pitch of [30, 50])
    for (const depth of [0.5, 2]) {
      const shot = { depth, pitch, display: [1920, 1080] as const }
      let [spared, walked] = [0, 0]
      for (const at of SPREAD) {
        const helped = seen({ ...shot, at }),
          without = seen({ ...shot, at, pyramid: 'none' })
        assert.ok(helped.blocks <= 4, `${helped.blocks} cells of the pyramid`)
        assert.ok(helped.reads <= without.reads, `${helped.reads} reads, not ${without.reads}`)
        for (const i of [0, 1])
          assert.ok(Math.abs(helped.got[i]! - without.got[i]!) < 0.5, 'another place of the bed')
        spared += helped.reads + helped.blocks
        walked += without.reads
      }
      if (depth === 2)
        assert.ok(spared < 0.7 * walked, `${spared} reads with the pyramid, ${walked} without`)
    }
})

test('a pyramid that holds the water, or none, leaves the ray followed place after place', () => {
  const shot: Shot = { depth: 2, pitch: 30, display: [1920, 1080], at: [0.5, 0.5] },
    none = seen({ ...shot, pyramid: 'none' }),
    water = seen({ ...shot, pyramid: 'water' })
  assert.deepEqual([water.blocks, none.blocks], [0, 0])
  assert.deepEqual([water.reads, water.got], [none.reads, none.got])
})

test('the settings give how far apart the ray is looked for, and how many times at most', () => {
  const reads = (settings: Shot['settings']) =>
    seen({
      ...{ depth: 2, pitch: 30, display: [1920, 1080], at: [0.5, 0.5] },
      ...{ pyramid: 'none', settings },
    }).reads
  const usual = reads({})
  assert.equal(reads({ thinWaterRefractionReads: 12, thinWaterRefractionStride: 6 }), usual)
  assert.ok(
    reads({ thinWaterRefractionReads: 4 }) <= 6,
    'at most four places, the pixel and one more over a level bed',
  )
  assert.ok(reads({ thinWaterRefractionStride: 60 }) < usual)
  assert.ok(reads({ thinWaterRefractionReads: 24, thinWaterRefractionStride: 3 }) > usual)
})

test('the light the surface reflects is not let in: what lies behind loses it, by the share the composite adds', () => {
  const under = (shot: Partial<Shot>) => seen({ depth: 2, pitch: 45, fresnel: 0.6, ...shot }).light
  assert.ok(Math.abs(under({ fresnel: 0 }) - 1) < 1e-6, 'the bed is seen whole through clear water')
  assert.ok(Math.abs(under({}) - 0.4) < 1e-6, `${under({})} of the bed's light`)
  // The reflection fades in over the first fifty centimetres of water the pixel looks through.
  const shore = under({ depth: 0.25 * Math.SQRT1_2 })
  assert.ok(Math.abs(shore - 0.7) < 1e-3, `${shore} of the bed's light near the shore`)
  const off = under({ reflection: WATER_REFLECTION_CODE.disabled })
  assert.ok(Math.abs(off - 1) < 1e-6, 'with no reflection, nothing is taken')
})
