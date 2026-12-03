// The probe cache's hit shading state: giving back, the plain trace, the marks and the undecided image.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cacheLitKernelsStep,
  cacheLitRefusalWaits,
  cacheLitUndecided,
  cacheLitWordOf,
  cacheTraceSliceOf,
  followHitShaded,
  litWordMoved,
  refuseHitShaded,
  traceLitOrImprints,
} from '../../modules/bounce/kit.fixture.ts'
import { holder, kernelsAt, lists, settle } from './probeCacheLit.fixture.ts'

test('the hit shading is given back when the settings no longer light the hits, with or without an update queued', () => {
  const h = holder({ hitShaded: lists() })
  const dropped = h.hitShaded as unknown as { calls: string[] }
  assert.equal(followHitShaded(h, null, true), true, 'tells the host to give back its marks')
  assert.deepEqual(dropped.calls, ['disposed'], 'no hit shading this image')
  const kept = holder({ hitShaded: lists() })
  followHitShaded(kept, undefined, false)
  assert.equal(kept.hitShaded, undefined, 'the cache no longer casts through the triangles')
})

test('an image with no information about the hit shading keeps the state, and the backoff', () => {
  const h = holder({ hitShaded: lists() })
  refuseHitShaded(h, 8, 1000)
  const refusal = h.litRefusal
  h.hitShaded = lists()
  assert.equal(followHitShaded(h, undefined, true), false, 'nothing to give back')
  assert.ok(h.hitShaded, 'the lists are kept')
  assert.equal(h.litRefusal, refusal, 'the backoff is kept')
  assert.equal(cacheLitRefusalWaits(h.litRefusal, 1000), true)
  assert.equal(followHitShaded(h, null, true), true, 'the settings say it is not wanted')
  assert.equal(h.litRefusal, undefined)
})

test('the lists are given back before the plain trace, so that their budget cannot refuse the plain atlas', () => {
  const h = holder({ hitShaded: lists() })
  let held: unknown = 'unset'
  traceLitOrImprints(
    h,
    8,
    1000,
    () => undefined,
    () => {
      held = h.hitShaded
      return { splat: {} }
    },
  )
  assert.equal(held, undefined, 'no list held while the plain atlas is asked')
})

test('plain kernels not ready are a refusal of the hit shading with a backoff; a plain atlas refused with ready kernels is not', () => {
  const run = (plainReady: boolean) => {
    const h = holder({ hitShaded: lists() })
    const out = traceLitOrImprints(
      h,
      8,
      1000,
      () => undefined,
      () => ({}),
      plainReady,
    )
    return { h, out }
  }
  const notReady = run(false)
  assert.equal(notReady.out.imprints, true)
  assert.equal(cacheLitRefusalWaits(notReady.h.litRefusal, 1000), true, 'backed off')
  assert.equal(notReady.h.hitShaded, undefined)
  const refusedAtlas = run(true)
  assert.equal(refusedAtlas.h.litRefusal, undefined, 'no backoff')
})

test('the maps are traced anew once per change of the word: compiling then landing is one remade, a refusal one backoff to the imprints, and none while the word is unchanged', () => {
  const run = (states: readonly ('compiling' | 'refused' | 'ready')[]) => {
    const h = holder()
    const k = kernelsAt('compiling')
    let remades = 0
    for (const state of states) {
      settle(k, state)
      const step = cacheLitKernelsStep(h, k, false)
      if (litWordMoved(h, step === 'lit' ? 0x77 : 0)) remades++
    }
    return remades
  }
  assert.equal(run(['compiling', 'compiling', 'compiling', 'ready', 'ready', 'ready']), 1)
  assert.equal(
    run(['compiling', 'refused', 'refused', 'compiling']),
    0,
    'the imprints word throughout',
  )
  assert.equal(run(['ready', 'ready']), 0, 'lit from the start: nothing to remake')
  assert.equal(run(['refused', 'compiling', 'ready']), 1, 'the landing after a refusal')
})

test('a marks texture refused records a refusal where the plain atlas fits; where it is refused too it is a budget refusal of the atlas, with no wait for the hit shading', () => {
  const traces = (plainFits: boolean) => {
    const asked: string[] = []
    const h = holder({ hitShaded: lists() })
    const out = traceLitOrImprints(
      h,
      8,
      1000,
      () => {
        asked.push('lit')
        return undefined
      },
      () => {
        asked.push('plain')
        return { splat: plainFits ? {} : undefined }
      },
    )
    return { h, out, asked }
  }
  const fits = traces(true)
  assert.deepEqual(fits.asked, ['lit', 'plain'], 'lit tried, then plain')
  assert.equal(fits.out.imprints, true)
  assert.equal(cacheLitRefusalWaits(fits.h.litRefusal, 1000), true, 'recorded')
  assert.equal(fits.h.hitShaded, undefined, 'the lists were given back')
  const none = traces(false)
  assert.equal(none.out.imprints, true)
  assert.equal(none.h.litRefusal, undefined, 'no backoff for the hit shading')
  assert.equal(none.h.hitShaded, undefined, 'the lists were given back')
  const admitted = holder()
  const ok = traceLitOrImprints(
    admitted,
    8,
    1000,
    () => ({ lit: {} }),
    () => ({}),
  )
  assert.equal(ok.imprints, false)
  assert.equal(admitted.litRefusal, undefined)
  const off = traceLitOrImprints(admitted, 8, 1000, undefined, () => ({ splat: {} }))
  assert.deepEqual(off, { trace: { splat: {} }, imprints: false })
})

test('a kernel refusal seen during another refusal’s wait is recorded once that wait ends', () => {
  const h = holder()
  const k = kernelsAt('refused')
  assert.equal(cacheLitKernelsStep(h, k, true), 'imprints', 'seen while a wait runs')
  assert.equal(cacheLitKernelsStep(h, k, true), 'imprints', 'still waiting')
  assert.equal(cacheLitKernelsStep(h, k, false), 'refused', 'the wait ended: recorded')
  assert.equal(cacheLitKernelsStep(h, k, false), 'imprints', 'once')
})

test('the word follows what lit the probes: the hit shading’s only where the lit path ran, the imprints’ otherwise; a plain trace takes the lit slice while the mode is wanted', () => {
  const hit = {
    settings: { shadowMode: 1, direct: true, skylight: true, bounces: 1, refractions: 0 },
  } as never
  const word = cacheLitWordOf(hit, true)
  assert.equal(cacheLitWordOf(hit, false), 0, 'no scene trace, a disposed hold or the imprints: 0')
  assert.equal(cacheLitWordOf(undefined, true), 0)
  assert.equal(litWordMoved(holder({ litWord: word }), cacheLitWordOf(hit, false)), true)
  assert.equal(cacheTraceSliceOf(true, 8, 64), 8, 'wanted: the lit slice for either trace')
  assert.equal(cacheTraceSliceOf(false, 8, 64), 64)
})

test('an undecided image between two lit images changes nothing, follow included: no remade, the lists kept, its update left for the next image; with the cache no longer casting through the triangles it is decided', () => {
  const lit = {
    settings: {
      probes: true,
      direct: true,
      skylight: true,
      shadowMode: 1,
      bounces: 1,
      refractions: 0,
    },
  } as never
  const h = holder()
  let remades = 0
  const image = (hit: unknown) => {
    if (cacheLitUndecided(h, hit as never, true)) return 'left'
    if (followHitShaded(h, hit as never, true)) remades++
    if (litWordMoved(h, cacheLitWordOf(hit as never, true))) remades++
    return 'made'
  }
  assert.equal(image(lit), 'made')
  h.hitShaded = lists()
  const lists0 = h.hitShaded
  assert.equal(image(undefined), 'left', 'no information while the last decided wanted it')
  assert.equal(h.hitShaded, lists0, 'the lists are kept')
  assert.equal(image(lit), 'made', 'the probes are traced on the next image')
  assert.equal(remades, 0, 'zero remade, the word never moved')
  assert.equal(image(null), 'made', 'the settings say no: decided, given back')
  assert.equal(h.hitShaded, undefined)
  assert.equal(cacheLitUndecided(holder({ litWanted: true }), undefined, false), false)
  assert.equal(image(undefined), 'made', 'nothing was wanted: an undecided image is made as before')
})
