// The dither of a row that arrives (`arrival.ts`, `loadingDither`): the stamp a root's record takes
// as its page lands after the first image, the share its dither shows, cleared once it ran; the
// decode that makes the row a cutout one, the camera's rasters that cut it, the other passes that
// keep it whole, and no work for an opaque row once nothing arrives (#1677).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ARRIVAL_HELD_SECONDS,
  ARRIVAL_MARK,
  ARRIVAL_OPAQUE,
  ARRIVAL_SECONDS,
  ARRIVAL_SHIFT,
  ARRIVAL_TICKS,
  ARRIVAL_WRAP,
  arrivalShare,
  arrivalWord,
} from './arrival.ts'
import { PLACEMENT_PAGE_MARKS } from '../geometry/dag/info/placementInfoLayout.ts'
import { CLUSTER_INFO, CLUSTER_INFO_WORDS } from '../geometry/dag/info/clusterInfoLayout.ts'
import { ENGINE_SHADERS } from '../gpu/core/engineShaders.fixture.ts'
import { decodeSource } from './decode/decodeWgsl.ts'
import { VIS_UNMASKED } from './shader/visWgsl.ts'
import { FLAG_MASK } from './types.ts'
import type { PageRec } from '../geometry/selection/types.ts'
import { createClusterState } from '../geometry/cluster/clusterState.ts'
import { residencyOf } from '../geometry/cluster/clusterResidency.fixture.ts'
import { stampsArrival } from '../frame/render/arrivalDither.ts'
import { handOver } from '../geometry/streaming/handOver.ts'
import type { WebgpuPagesCore } from '../frame/backend/runtime.ts'

test('a stamp is never zero, lies above the placement’s marks and says whether the row is opaque', () => {
  assert.ok(PLACEMENT_PAGE_MARKS < ARRIVAL_MARK, 'the marks a placement gives stay below the stamp')
  for (const seconds of [0, 1 / 128, 12.5, ARRIVAL_WRAP / ARRIVAL_TICKS + 3, 1e5]) {
    const opaque = arrivalWord(seconds, false),
      cutout = arrivalWord(seconds, true)
    assert.ok(opaque >= ARRIVAL_MARK && cutout >= ARRIVAL_MARK, `${seconds}`)
    assert.equal(opaque & PLACEMENT_PAGE_MARKS, 0)
    assert.equal(opaque & ARRIVAL_OPAQUE, ARRIVAL_OPAQUE)
    assert.equal(cutout & ARRIVAL_OPAQUE, 0)
    assert.equal(opaque >>> ARRIVAL_SHIFT, cutout >>> ARRIVAL_SHIFT)
  }
})

test('the share shown grows from none to whole over the dither’s time, through the wrap, none ahead of the clock', () => {
  for (const at of [3, ARRIVAL_WRAP / ARRIVAL_TICKS - 0.05]) {
    const word = arrivalWord(at, false)
    // The stamp is taken to a step of its clock: a step's share at most as it lands.
    assert.ok(arrivalShare(word, at) <= 1 / (ARRIVAL_SECONDS * ARRIVAL_TICKS), `${at}`)
    assert.ok(Math.abs(arrivalShare(word, at + ARRIVAL_SECONDS / 2) - 0.5) < 0.05, `${at}`)
    assert.equal(arrivalShare(word, at + ARRIVAL_SECONDS + 0.01), 1)
    // A stamp taken an image ahead of the clock the raster reads shows nothing yet.
    assert.equal(arrivalShare(word, at - 0.02), 0)
  }
})

/** The words a fake device's info buffer holds, as the sync writes them. */
function infoTarget(records: number) {
  const words = new Uint32Array(records * CLUSTER_INFO_WORDS)
  const device = {
    queue: {
      writeBuffer(_: GPUBuffer, offset: number, data: Uint32Array, from = 0, size?: number) {
        words.set(data.subarray(from, from + (size ?? data.length - from)), offset / 4)
      },
    },
  } as unknown as GPUDevice
  return { words, device }
}

const page = (url: string, more: Partial<PageRec>) =>
  ({ url, geometryPage: { url }, attributes: {}, material: {}, ...more }) as unknown as PageRec

test('a root entering residency is stamped where the session asks it, its stamp cleared once its dither ran', () => {
  const pages = [page('root', { parentError: null }), page('leaf', { parentError: 0.1 })]
  let slot = 0,
    clock = 10,
    armed = false
  const clusters = createClusterState(pages, undefined, () => slot)
  const { words, device } = infoTarget(pages.length)
  // One buffer for every sync: another is a cut made again, every record written anew unstamped.
  const buffer = { size: words.byteLength } as GPUBuffer
  // The leaf's surface is a cutout one.
  const write = (rec: PageRec) => {
    const out = new Uint32Array(CLUSTER_INFO_WORDS)
    out[CLUSTER_INFO.at.flags] = rec.url === 'root' ? 0 : FLAG_MASK
    return { words: out, classKey: 0, clocks: 0 }
  }
  const residency = residencyOf(pages, clusters, write, {
    target: () => ({
      device,
      buffer,
      infoShift: new Uint32Array(1),
      placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
      measure() {},
    }),
    arrives: (rec) => armed && rec.parentError === null,
    clock: () => clock,
  })
  const arrival = (n: number) => words[n * CLUSTER_INFO_WORDS + CLUSTER_INFO.at.arrival]
  const sync = () => {
    pages.forEach((_, i) => clusters.touchPage(i))
    residency.sync()
  }
  sync()
  assert.deepEqual([arrival(0), arrival(1), residency.arriving], [0, 0, false], 'before: none')
  slot = -1
  sync()
  armed = true
  slot = 0
  sync()
  assert.equal(arrival(0), arrivalWord(10, false), 'the root stamped, opaque')
  assert.equal(arrival(1), 0, 'a finer level is never stamped')
  assert.equal(residency.arriving, true)
  // Named again in its slot: not arriving, its stamp kept.
  sync()
  assert.equal(arrival(0), arrivalWord(10, false))
  clock = 10 + ARRIVAL_SECONDS
  residency.sync()
  assert.equal(arrival(0), arrivalWord(10, false), 'held a margin past the dither')
  clock = 10 + ARRIVAL_HELD_SECONDS
  residency.sync()
  assert.deepEqual([arrival(0), residency.arriving], [0, false], 'cleared: the row opaque again')
})

test('a root moved in its slot while its dither runs keeps its stamp, its time unchanged', () => {
  const pages = [page('root', { parentError: null })]
  let slot = -1,
    clock = 10
  const clusters = createClusterState(pages, undefined, () => slot)
  const { words, device } = infoTarget(pages.length)
  const buffer = { size: words.byteLength } as GPUBuffer
  const residency = residencyOf(
    pages,
    clusters,
    () => ({ words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 }),
    {
      target: () => ({
        device,
        buffer,
        infoShift: new Uint32Array(1),
        placement: { baseOfRoot: new Int32Array([0]), packedCount: pages.length },
        measure() {},
      }),
      arrives: () => true,
      clock: () => clock,
    },
  )
  const arrival = () => words[CLUSTER_INFO.at.arrival]
  const sync = () => {
    clusters.touchPage(0)
    residency.sync()
  }
  sync()
  slot = 0
  sync()
  assert.equal(arrival(), arrivalWord(10, false), 'stamped as it arrives')
  clock = 10.05
  slot = 1
  sync()
  assert.equal(arrival(), arrivalWord(10, false), 'moved: the stamp kept, at its first time')
  assert.equal(residency.arriving, true)
  clock = 10 + ARRIVAL_HELD_SECONDS
  residency.sync()
  assert.deepEqual([arrival(), residency.arriving], [0, false], 'cleared on its first time')
})

test('the session stamps a root after the first image alone, the switch on, never one that takes over', () => {
  // `imagesShown`: the images put on the canvas so far (`WebgpuRunState.imagesShown`).
  const rt = (imagesShown: number, loadingDither?: boolean, initialLoad = imagesShown === 0) =>
    ({
      run: { initialLoad, imageWithheld: initialLoad, imagesShown },
      context: { loadingDither },
    }) as unknown as WebgpuPagesCore
  const root = page('a-root', { parentError: null })
  assert.equal(stampsArrival(rt(1), root), true)
  assert.equal(stampsArrival(rt(0), root), false, 'the first image is drawn whole')
  // Unveiled (`loadingVeil` off), the first image's entry shows it (`imageWithheld` false): a row
  // that arrives during its work is no stamp, the first image drawn whole; once it is on screen,
  // a row that arrives during the load is dithered in, never popped.
  const unveiled = (imagesShown: number) => {
    const during = rt(imagesShown, undefined, true)
    during.run.imageWithheld = false
    return during
  }
  assert.equal(stampsArrival(unveiled(0), root), false, 'the first image, unveiled, drawn whole')
  assert.equal(stampsArrival(unveiled(1), root), true, 'an unveiled fill dithers')
  assert.equal(stampsArrival(rt(1, false), root), false, 'the switch off')
  assert.equal(stampsArrival(rt(1), page('a-leaf', { parentError: 0.5 })), false)
  assert.equal(
    stampsArrival(rt(1), page('no-dag', {})),
    true,
    'a page of a flat cut is its own root',
  )
  assert.equal(stampsArrival(rt(1), page('hlod', { parentError: null, hlodLayer: 1 })), false)
  assert.equal(stampsArrival(rt(1), page('glass', { parentError: null, transparent: true })), false)
  handOver(['a-root'], true)
  assert.equal(stampsArrival(rt(1), root), false, 'a cut that takes over from its stand-in')
  handOver(['a-root'], false)
  assert.equal(stampsArrival(rt(1), root), true)
})

test('the decode makes a stamped row a cutout one and carries its stamp, never for a placement a world’s switch draws; an unstamped row is as it was', () => {
  const text = decodeSource()
  assert.match(
    text,
    /let arrival=select\(c\.arrival,0u,\(p\.switches&PLACEMENT_WORLD_SWITCHED\)!=0u\);/,
  )
  assert.match(text, /\|select\(0u,FLAG_MASK,arrival!=0u\);/)
  assert.match(text, /page\.marks=\(p\.switches&PLACEMENT_PAGE_MARKS\)\|arrival;/)
})

test('the camera’s rasters cut a row that arrives in their cutout slots alone; the shadows keep it whole', () => {
  const cut = 'if(!arrivalKept(page.marks,pixel)){return false;}'
  const guard = `if((page.marks&${ARRIVAL_OPAQUE}u)!=0u){return true;}`
  for (const name of ['VIS_MASKED', 'VIS_MASKED_CLIP_PIXEL', 'RASTER_MASKED']) {
    const source = ENGINE_SHADERS[name]!
    assert.ok(source.includes(cut), name)
    assert.ok(source.includes(guard), name)
  }
  // The hardware raster calls the test under `MASKED` alone: the opaque slots' pipelines take it
  // out (`VIS_UNMASKED`), so an opaque row drawn there pays nothing for it.
  assert.deepEqual(VIS_UNMASKED, { MASKED: 0 })
  assert.match(ENGINE_SHADERS.VIS_MASKED!, /if\(MASKED&&!maskKeepAt\(/)
  // The software raster reads the test for a cutout row alone, the row's own flag.
  assert.match(ENGINE_SHADERS.RASTER_MASKED!, /if\(cutout\)\{/)
  for (const name of [
    'PAGED_SHADOW_RENDER_RASTER_MASKED',
    'PAGED_SHADOW_RENDER_SOFTWARE_MASKED',
    'TESSELLATION_DICE_MASKED',
  ]) {
    const source = ENGINE_SHADERS[name]!
    assert.ok(!source.includes('arrivalKept'), `${name} dithers no row`)
    assert.ok(source.includes(guard), `${name} keeps an opaque row whole`)
  }
})

/** Asserts each program is valid WGSL to naga; skipped where naga is not installed. */
function assertNagaValid(t: TestContext, programs: Record<string, string>) {
  if (spawnSync('naga', ['--version']).error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'arrival-naga-'))
  try {
    for (const [name, text] of Object.entries(programs)) {
      const file = join(dir, `${name}.wgsl`)
      writeFileSync(file, text)
      const run = spawnSync('naga', [file], { encoding: 'utf8' })
      assert.equal(run.status, 0, `${name}: ${run.stderr}`)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('the programs that read a stamp are valid WGSL', (t) => {
  assertNagaValid(t, {
    VIS_MASKED: ENGINE_SHADERS.VIS_MASKED!,
    VIS_MASKED_CLIP_PIXEL: ENGINE_SHADERS.VIS_MASKED_CLIP_PIXEL!,
    RASTER_MASKED: ENGINE_SHADERS.RASTER_MASKED!,
    PAGED_SHADOW_RENDER_RASTER_MASKED: ENGINE_SHADERS.PAGED_SHADOW_RENDER_RASTER_MASKED!,
    DECODE: decodeSource(),
    DECODE_COPIES: decodeSource(true),
  })
})
