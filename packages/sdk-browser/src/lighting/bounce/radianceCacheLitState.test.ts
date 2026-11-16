// The radiance cache's hit lighting state: giving back, the plain trace, the marks and the undecided image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cacheLitRefusalWaits, cacheLitWordOf, cacheTraceSliceOf } from '../../modules/bounce/cache/cacheHitLit.ts'
import {
  cacheLitKernelsStep,
  followHitLit,
  cacheLitUndecided,
  litWordMoved,
  refuseHitLit,
  traceLitOrCards,
} from '../../modules/bounce/cache/cacheLitState.ts'
import { holder, kernelsAt, lists, settle } from './radianceCacheLit.fixture.ts'

test('the hit lighting is given back when the settings no longer light the hits, with or without an update queued', () => {
  const h = holder({ hitLit: lists() })
  const dropped = h.hitLit as unknown as { calls: string[] }
  assert.equal(followHitLit(h, null, true), true, 'tells the host to give back its marks')
  assert.deepEqual(dropped.calls, ['disposed'], 'no hit lighting this image')
  const kept = holder({ hitLit: lists() })
  followHitLit(kept, undefined, false)
  assert.equal(kept.hitLit, undefined, 'the cache no longer casts through the triangles')
})

test('an image with no information about the hit lighting keeps the state, and the backoff', () => {
  const h = holder({ hitLit: lists() })
  refuseHitLit(h, 8, 1000)
  const refusal = h.litRefusal
  h.hitLit = lists()
  assert.equal(followHitLit(h, undefined, true), false, 'nothing to give back')
  assert.ok(h.hitLit, 'the lists are kept')
  assert.equal(h.litRefusal, refusal, 'the backoff is kept')
  assert.equal(cacheLitRefusalWaits(h.litRefusal, 1000), true)
  assert.equal(followHitLit(h, null, true), true, 'the settings say it is not wanted')
  assert.equal(h.litRefusal, undefined)
})

test('the lists are given back before the plain trace, so that their budget cannot refuse the plain atlas', () => {
  const h = holder({ hitLit: lists() })
  let held: unknown = 'unset'
  traceLitOrCards(
    h,
    8,
    1000,
    () => undefined,
    () => {
      held = h.hitLit
      return { splat: {} }
    },
  )
  assert.equal(held, undefined, 'no list held while the plain atlas is asked')
})

test('plain kernels not ready are a refusal of the hit lighting with a backoff; a plain atlas refused with ready kernels is not', () => {
  const run = (plainReady: boolean) => {
    const h = holder({ hitLit: lists() })
    const out = traceLitOrCards(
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
  assert.equal(notReady.out.cards, true)
  assert.equal(cacheLitRefusalWaits(notReady.h.litRefusal, 1000), true, 'backed off')
  assert.equal(notReady.h.hitLit, undefined)
  const refusedAtlas = run(true)
  assert.equal(refusedAtlas.h.litRefusal, undefined, 'no backoff')
})

test('the maps are traced anew once per change of the word: compiling then landing is one remade, a refusal one backoff to the cards, and none while the word is unchanged', () => {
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
    'the cards word throughout',
  )
  assert.equal(run(['ready', 'ready']), 0, 'lit from the start: nothing to remake')
  assert.equal(run(['refused', 'compiling', 'ready']), 1, 'the landing after a refusal')
})

test('a marks texture refused records a refusal where the plain atlas fits; where it is refused too it is a budget refusal of the atlas, with no wait for the hit lighting', () => {
  const traces = (plainFits: boolean) => {
    const asked: string[] = []
    const h = holder({ hitLit: lists() })
    const out = traceLitOrCards(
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
  assert.equal(fits.out.cards, true)
  assert.equal(cacheLitRefusalWaits(fits.h.litRefusal, 1000), true, 'recorded')
  assert.equal(fits.h.hitLit, undefined, 'the lists were given back')
  const none = traces(false)
  assert.equal(none.out.cards, true)
  assert.equal(none.h.litRefusal, undefined, 'no backoff for the hit lighting')
  assert.equal(none.h.hitLit, undefined, 'the lists were given back')
  const admitted = holder()
  const ok = traceLitOrCards(
    admitted,
    8,
    1000,
    () => ({ lit: {} }),
    () => ({}),
  )
  assert.equal(ok.cards, false)
  assert.equal(admitted.litRefusal, undefined)
  const off = traceLitOrCards(admitted, 8, 1000, undefined, () => ({ splat: {} }))
  assert.deepEqual(off, { trace: { splat: {} }, cards: false })
})

test('a kernel refusal seen during another refusal’s wait is recorded once that wait ends', () => {
  const h = holder()
  const k = kernelsAt('refused')
  assert.equal(cacheLitKernelsStep(h, k, true), 'cards', 'seen while a wait runs')
  assert.equal(cacheLitKernelsStep(h, k, true), 'cards', 'still waiting')
  assert.equal(cacheLitKernelsStep(h, k, false), 'refused', 'the wait ended: recorded')
  assert.equal(cacheLitKernelsStep(h, k, false), 'cards', 'once')
})

test('the word follows what lit the probes: the hit lighting’s only where the lit path ran, the cards’ otherwise; a plain trace takes the lit slice while the mode is wanted', () => {
  const hit = {
    settings: { shadowMode: 1, direct: true, skylight: true, bounces: 1, refractions: 0 },
  } as never
  const word = cacheLitWordOf(hit, true)
  assert.equal(cacheLitWordOf(hit, false), 0, 'no scene trace, a disposed hold or the cards: 0')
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
    if (followHitLit(h, hit as never, true)) remades++
    if (litWordMoved(h, cacheLitWordOf(hit as never, true))) remades++
    return 'made'
  }
  assert.equal(image(lit), 'made')
  h.hitLit = lists()
  const lists0 = h.hitLit
  assert.equal(image(undefined), 'left', 'no information while the last decided wanted it')
  assert.equal(h.hitLit, lists0, 'the lists are kept')
  assert.equal(image(lit), 'made', 'the probes are traced on the next image')
  assert.equal(remades, 0, 'zero remade, the word never moved')
  assert.equal(image(null), 'made', 'the settings say no: decided, given back')
  assert.equal(h.hitLit, undefined)
  assert.equal(cacheLitUndecided(holder({ litWanted: true }), undefined, false), false)
  assert.equal(image(undefined), 'made', 'nothing was wanted: an undecided image is made as before')
})
