// `world.awaitPages` while a clip plays: the moving caster stales its shadow pages on every image,
// so the maps never settle, and each flush of the wait drained shadows to its bound of images,
// three flushes a wait: the wait did not answer for seconds. A wait for pages drains until the
// maps arrive; a capture still drains until they settle, and a still scene still waits for its
// maps to be drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shadowsAwaited, type WebgpuLightState } from './lights.ts'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  stampPagedShadowStats,
} from './pagedShadowSettle.ts'
import { drainsAgain } from '../../../modules/virtualTextures/kit.fixture.ts'
import type { PagedShadowFramePlan } from '../../../modules/shadows/engine.ts'

/** The images a barrier drains at most (`SHADOW_DRAIN_LIMIT`). */
const BOUND = 64
/** Images a count of drawn pages takes to be read back. */
const LATE = 2
/** Pages the light's maps draw on the image they start uncached. */
const FIRST_PAGES = 12

/** One sun, shadowing, its maps counted on the GPU: the one view's settle, and the settles its
 *  counts land in. */
function sunLights() {
  const settles = createPagedShadowViewSettles(() => ''),
    settle = settles.current
  const lights = {
    store: { count: 1, unlit: false },
    lampsOn: true,
    pagedShadow: { settle, countersOn: true },
    finer: { owed: false },
  } as unknown as WebgpuLightState
  return { lights, settles, settle }
}

/** One image's plan: its light drawn uncached on the first. */
const imagePlan = (first: boolean) =>
  ({ uncachedDrawn: first, overflow: false, projectionCount: 1 }) as unknown as PagedShadowFramePlan

/**
 * A barrier's shadow drain (`drainShadows`) from a light that starts uncached: each image plans
 * the maps, `staled(image)` pages invalidated by casters that move, and its count lands `LATE`
 * images later. Returns the images drawn, and whether the maps had arrived when it stopped.
 */
function drain(pictured: boolean, staled: (image: number) => number) {
  const { lights, settles, settle } = sunLights()
  const counts: { copy: GPUBuffer; pages: number }[] = []
  let images = 0
  for (; images < BOUND && drainsAgain(0, 0, () => shadowsAwaited(lights, pictured)); images++) {
    const image = images + 1,
      pages = image === 1 ? FIRST_PAGES : staled(image)
    notePagedShadowFrame(settle, image, imagePlan(image === 1), staled(image), 0, true)
    const copy = {} as GPUBuffer
    stampPagedShadowStats(settle, copy, image)
    counts.push({ copy, pages })
    if (counts.length > LATE) {
      const landed = counts.shift()!
      settles.land(landed.copy, landed.pages)
    }
  }
  return { images, arrived: !shadowsAwaited(lights, false) }
}

/** A clip moving a caster: three pages staled on every image. */
const moving = () => 3
const still = () => 0

test('a page wait ends once the maps arrived, a clip moving a caster on every image', () => {
  const wait = drain(false, moving)
  assert.equal(wait.images, LATE + 1, 'the image whose count says the maps were drawn')
  assert.ok(wait.arrived)
  assert.equal(drain(true, moving).images, BOUND, "a capture's barrier still drains to its bound")
})

test('a still scene still waits for its maps to be drawn, a capture for them to settle', () => {
  const { lights, settle } = sunLights()
  notePagedShadowFrame(settle, 1, imagePlan(true), 0, 0, true)
  assert.equal(shadowsAwaited(lights, false), true, 'the light just drawn: its count not read yet')
  const wait = drain(false, still)
  assert.equal(wait.images, LATE + 1, 'the page wait draws until the first count lands')
  assert.ok(wait.arrived)
  assert.equal(drain(true, still).images, LATE + 2, 'the capture until a count says none drawn')
})

test('a capture waits for the pages of the see-through surfaces, the maps settled, and a page wait for none', () => {
  const { lights, settle } = sunLights()
  const awaited = (layersOwed: boolean) => {
    notePagedShadowFrame(settle, 1, { ...imagePlan(false), layersOwed }, 0, 0, true)
    // The count of that image read back: no page drawn, the maps settled.
    Object.assign(settle, { landedFrame: 1, landedRendered: 0 })
    return [shadowsAwaited(lights, true), shadowsAwaited(lights, false)]
  }
  assert.deepEqual(awaited(false), [false, false])
  assert.deepEqual(awaited(true), [true, false])
  assert.deepEqual(awaited(false), [false, false], 'asked')
})
