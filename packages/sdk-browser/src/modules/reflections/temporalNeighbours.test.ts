// The neighbours a reflection's history reads (`temporalImages.test.ts` holds the images it counts): a still image reads none of them,
// a grazing or curved mirror reads them as its hit's read can hold, its texels are held to the mirror's plane and its history within
// the box of the 3 × 3 round it, and a mirror that moved by itself in depth holds its hit's texels to its plane where the last image
// held it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { counted, stored } from './temporalImages.fixture.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'

test('a still image reads no neighbour of a mirror: its curvature and its plane are read in motion alone, the four neighbours once each', () => {
  for (const still of [true, false]) {
    const reads: number[][] = []
    counted(0.02, 0.5, 0.9, { still, reads })
    // In motion, each neighbour's point and lobe: (19, 10), (21, 10), (20, 9) and (20, 11), twice.
    assert.equal(reads.length, still ? 0 : 8, `${still}: ${reads}`)
  }
  // A lobe past a mirror's roughness reads none, still or not.
  const reads: number[][] = []
  counted(0.2, 0.5, 0.9, { reads })
  assert.equal(reads.length, 0)
})

test('a grazing mirror whose point and image the last eye saw along one line — a still eye, cars driving elsewhere — reads no neighbour and keeps its law, where its neighbours’ normals turning by a tenth of a degree held it to one image', () => {
  // The lobe at a cosine of 0.1 with the eye, its neighbours' turning a tenth of a degree a pixel, concave: a power of −0.7 along y,
  // −7 at its tangential end, past −1, where the image's w turns — its place anywhere had the eye moved.
  const grazing = { facing: 0.1, turn: -0.1 }
  for (const still of [false, true]) {
    // The last view looked along −z as this one: the mirror's point and its image at one place, texel (20, 10), whatever the power.
    const reads: number[][] = []
    assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, straight: true, still, reads }), 12)
    assert.equal(reads.length, 0, `${still}: ${reads}`)
  }
  // The camera turned since the last image, the image four pixels off its mirror's point: the power measured, its place anywhere, one
  // image, at rest as in motion, as before.
  const reads: number[][] = []
  assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, reads }), 1)
  assert.equal(reads.length, 8)
  assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, moved: true }), 1)
})

test('a curved mirror seen aslant holds, whichever history it carries, no more images than its hit’s read can hold; seen square on, the short law', () => {
  // Its lobe 60° off the eye, its neighbours' turning 2° a pixel; the image moved four pixels against it (the camera turned).
  const aslant = { moved: true, facing: 0.5, turn: 2 }
  const hitChosen = counted(0.02, 0.5, 0.5, aslant)
  assert.ok(hitChosen > 1 && hitChosen < 5, `${hitChosen}`)
  // The hit's texels hold none, the surface's history alone is carried: the same bound.
  near(
    counted(0.02, 0.5, 0.5, { ...aslant, missing: (x) => x <= 20 }),
    hitChosen,
    'the surface’s',
    1e-5,
  )
  // Square on, the incidence leaves the curved image's place known: the short law, six.
  near(counted(0.02, 0.5, 0.5, { moved: true, turn: 2 }), 6, 'square on', 1e-5)
})

test('a mirror’s hit’s texels are held to its plane within the threshold itself: an occluder a fifth nearer is refused, though the lobe lies at a grazing angle; a rough lobe’s, widened, keeps it', () => {
  // The hit's texels an occluder's at 0.8 of the mirror's depth, the lobe's normal at a cosine of 0.1 with the eye: refused, the
  // surface's history alone, 0.9 held to 0.6 and trusted at a quarter: 0.6 + (0.5 − 0.6) / 3.75.
  const sill = { facing: 0.1, nearer: 0.8, occluded: (x: number) => x <= 18 }
  near(stored(0.02, 0.5, 0.9, sill).light[0]!, 0.6 - 0.1 / 3.75, 'the mirror refuses it', 1e-5)
  // A lobe of 0.2 widens the threshold by one over the cosine, 30 %: the occluder's texel kept, at the centre, 0.5.
  near(stored(0.2, 0.5, 0.9, sill).light[0]!, 0.5, 'a rough lobe keeps it', 1e-5)
})

test('a mirror’s history is held within the least and the most of the 3 × 3 round it: a still highlight keeps its light, never past the brightest ray; a rough lobe’s within the mean ± the extent, as before', () => {
  // A true mirror, its hit's history 1.5 (the surface's farther, 2.5) where a ray of the 3 × 3 brings 2: kept whole, two images in
  // motion — the mean of 1.5 and 0.5 —, its eleven and this one at rest, settled.
  near(stored(0, 1.5, 2.5, { high: 2, moved: true }).light[0]!, 1, 'a highlight kept', 1e-5)
  near(stored(0, 1.5, 2.5, { high: 2 }).light[0]!, 1.5 - 1 / 12, 'a highlight kept, settled', 1e-5)
  // A history of 2.5 held to the 3 × 3's most, 2, trusted at a quarter: never past the brightest ray.
  assert.ok(stored(0, 2.5, 3, { high: 2 }).light[0]! <= 2)
  // A lobe of 0.05: the mean ± the extent, 0.6, as before: 0.6 + (0.5 − 0.6) / 3.75.
  near(stored(0.05, 1.5, 2.5, { high: 2 }).light[0]!, 0.6 - 0.1 / 3.75, 'a rough lobe', 1e-5)
})

test('a mirror that moved by itself in depth holds its hit’s texels to its plane where the last image held it: its own step moves what is expected', () => {
  // The mirror a unit of depth nearer since the last image, every texel holding it at 9: the hit's kept, at the centre, 0.5.
  near(
    stored(0.02, 0.5, 0.9, { ownDepth: 1, nearer: 0.9, occluded: () => true }).light[0]!,
    0.5,
    'its step',
    1e-5,
  )
})
