/**
 * THE IMAGES BEFORE A CHANGE IS IN THE IMAGE ARE THOSE OF THE WORLD WITHOUT IT, TO THE BIT (#1592):
 * the same world played twice on the late device, once with the change. Frame by frame, what the
 * engine hands the GPU that can reach the image — passes, programs, resources bound, draws,
 * dispatches, copies and bytes written — is the same until the change's programs landed, and is not
 * after. The camera moves in both: a frame at rest draws nothing new, and a change that only woke the
 * world would be read as one that touched its image.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { add, opened, type Change, type Opened, type Seen } from './runtimeChange.fixture.ts'
import { ROWS } from './runtimeChangeRows.fixture.ts'
import { reachingImage, workOf, type Work } from './submitted.fixture.ts'

/** Work a play may hand beside the other's, and why it moves no image before the swap. */
const BESIDE = {
  /** The record of a surface nothing drawn wears yet, at `slot`, the first no surface of the world has. */
  record: (slot: number) => RegExp(`^write .*material records .*origin: \\[${slot},0,0\\]`),
  /** The tables such a record names. */
  toon: /^write undefined to (Trillion3D toon tables v1|pagedShadow\.projection\.view 49888)/,
  /** The count of the distance field's pages composited in the image, where it composites none. */
  field: /^clear .*world field control \{offset: 44,size: 4\}/,
  /** The image shown through a target of its own, 8 bits a channel as the canvas is, copied texel for texel. */
  apart:
    /^render Trillion3D (HDR composition|direct present)|^copy .*deferred view v1 to .*deferred view copy/,
  /** The exposure copied from the meter's buffer, or written by the CPU: one number, in the same word. */
  exposure: /^copy .*exposure meter v1 to .*deferred view v1/,
}

type Twin = {
  /** What the play without the change does in its place: a write that changes no value, or the part
   *  of the change that waits for no program. */
  plain?: Change
  beside?: readonly RegExp[]
  /** What the image it arrives in shows of it, each half with the other. */
  halves?: readonly RegExp[]
  /** The change comes by stages, each drawn as its programs land: compared until the first landed. The
   *  next asks its programs of the image the one before is in, which is another image then. */
  staged?: true
}
/** The record of the surface written, whichever slot the opening gave it. */
const RECORD = /^write .*material records /
const ambient: Change = (s) => add(s, light.ambient({ intensity: 0.1 }))
const joins = (slot = 22): Twin => ({
  beside: [BESIDE.record(slot), BESIDE.toon, BESIDE.field],
})
const staged: Twin = { ...joins(), staged: true }
const TWINS: Record<string, Twin> = {
  'an outline': { beside: [BESIDE.apart] },
  'a guide': { beside: [BESIDE.apart] },
  'the contact shadow length of the view set over a lit lamp': {
    plain: (s) => s.world.runtime.explorer!.setShadows('contactShadowOverrideLength', 1e-7),
  },
  'a coated object': joins(),
  'a toon object': joins(),
  'a toon object lit once by all lights': joins(),
  'a coated object beside a toon one lit once by all lights': joins(33),
  'a hair surface put on': staged,
  'a scattering surface put on': staged,
  'a surface of several closures': joins(),
  'a graph of several closures put on in place': joins(),
  'a coated object beside one of several closures': joins(44),
  'a glass object': staged,
  'an additive object': staged,
  'a multiplying object': staged,
  'an object whose translucent surfaces cast': staged,
  'a surface that comes to emit': { halves: [RECORD, /shade_cs/] },
  'an emission beside a displaced surface': { halves: [RECORD, /shade_cs/] },
  'a surface cut out in place': { halves: [RECORD, /shade_cs/] },
  'a coat written in place': { halves: [RECORD, /<(DIRECT|BOUNCE)_(?![^>]*LOBELESS)/] },
  'a motion blur': { halves: [/TAA/, /motion blur/] },
  'a pool of premultiplied particles': { halves: [/particle draw/, /translucency compose/] },
  'a particle pool': { halves: [/particle draw/, /translucency compose/] },
  'the fog': { plain: ambient },
  'the atmosphere': { plain: ambient, halves: [/^write .*direct lights v1/, /skyMain/] },
  'the automatic exposure': { plain: ambient, beside: [BESIDE.exposure] },
}

/** The rows with no such twin, and what their images before the swap are. */
const APART: Record<string, string> = {
  'a motion blur whose projection changes':
    'the projection changes at once, under the blur of the other',
  'a displaced surface': 'its picture fills the texture pool, bound then in place of its stand-in',
  'a resize': 'the change is in the first image',
  'a scale step': 'the change is in the first image',
}

const untouched: Change = () => {}
type Play = {
  /** The work handed before the change, counted: what two plays of one world must share. */
  start: string
  frames: Work[][]
  arrived: number
  lands: number[]
}
async function play(
  t: test.TestContext,
  { first, ...world }: Opened & { first?: Change },
  change: Change,
  shows?: (seen: Seen) => boolean,
): Promise<Play> {
  const s = await opened(t, { ...world, stepped: true })
  if (first) {
    await s.changed(first)
    // What its last landing asked lands too.
    await s.changed(untouched)
  }
  s.moving.step = () => void (s.camera.position.x += 0.02)
  const { passes, computePasses, writes } = s.world.gpu
  const start = [passes.length, computePasses.length, writes.length].join()
  const take = workOf(s.world.gpu, s.names)
  const frames: Work[][] = []
  const { arrived, lands } = await s.changed(change, shows, () => void frames.push(take()))
  return { start, frames, arrived, lands }
}

/** The plays without a change, one for all the rows that open the same world, but a world of paints
 *  of its own (`worn`), its row's alone. */
const plains = new Map<string, Promise<Play>>()
function plainOf(
  t: test.TestContext,
  name: string,
  world: Opened & { first?: Change },
  plain = untouched,
  anew = false,
) {
  const { worn, ...said } = world
  const key = [JSON.stringify(said), worn && name, world.first, plain].join()
  if (anew || !plains.has(key)) plains.set(key, play(t, world, plain))
  return plains.get(key)!
}

/** The play of a row and its twin's, opened on the same work: on a loaded machine an answer of the
 *  opening may land a frame later, and the two then start on other images. Both are played again. */
async function pairOf(t: test.TestContext, name: string) {
  const { change, shows, ahead: _, ...world } = ROWS[name]
  for (let tries = 0; ; tries++) {
    const without = await plainOf(t, name, world, TWINS[name]?.plain, tries > 0)
    const changed = await play(t, world, change, shows)
    if (without.start === changed.start) return { without, changed }
    assert.ok(tries < 4, `two openings differ: ${without.start} and ${changed.start}`)
  }
}

/** The table of a capture's views names each primitive by its rank in the cut, given in the order the
 *  meshes answered as the world opened: two plays of one world may number the same two either way. */
const RANKS = /^write undefined to Trillion3D imprint capture views /
const imageOf = (frames: Work[][], until: number) =>
  reachingImage(frames.slice(0, until)).map((said) => said.filter((words) => !RANKS.test(words)))

/** What `one` hands that `other` does not, as many times as it hands it more. */
function missing(one: readonly string[], other: readonly string[]) {
  const left = [...other]
  return one.filter((said) => {
    const at = left.indexOf(said)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}

for (const name of Object.keys(ROWS))
  if (!(name in APART))
    test(`${name}: the images before its programs landed are those of the world without it`, async (t) => {
      const { beside = [], halves = [], staged } = TWINS[name] ?? {}
      const { without, changed } = await pairOf(t, name)
      const { frames, arrived, lands } = changed
      const until = staged ? lands[0] : arrived
      assert.ok(until > 0, `images before the swap: ${until}`)
      const kept = (said: string[]) =>
        said.filter((one) => !beside.some((words) => words.test(one)))
      const upTo = (count: number) =>
        [without.frames, frames].map((all) => imageOf(all, count).map(kept))
      const [a, b] = upTo(until)
      for (let i = 0; i < until; i++) {
        assert.ok(b[i].length, `frame ${i} draws`)
        // Said first by what differs, then in the order it is handed.
        assert.deepEqual([missing(a[i], b[i]), missing(b[i], a[i])], [[], []], `frame ${i}`)
        assert.deepEqual(b[i], a[i], `frame ${i}, in order`)
      }
      const [c, d] = upTo(arrived + 1),
        come = missing(d[arrived], c[arrived])
      assert.ok(come.length, 'the change is then in the image')
      for (const half of halves)
        assert.ok(
          come.some((one) => half.test(one)),
          `with it: ${half}`,
        )
    })
