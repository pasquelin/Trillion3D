// The probe cache's hit shading state: the kernels' compile, refusals and the word they flip.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  admitHitShaded,
  cacheLitKernelsStep,
  cacheLitRefusalWaits,
  litWordMoved,
  refuseHitShaded,
} from '../../modules/bounce/kit.fixture.ts'
import { holder, kernelsAt, lists, settle } from './probeCacheLit.fixture.ts'

test('the probes are always updated: compiling kernels leave the imprints word, never a held update, and a landing lights', () => {
  const h = holder()
  const k = kernelsAt('compiling')
  assert.equal(cacheLitKernelsStep(h, undefined, false), 'none', 'not asked')
  assert.equal(cacheLitKernelsStep(h, k, false), 'imprints', 'the first compile does not hold')
  settle(k, 'refused')
  assert.equal(cacheLitKernelsStep(h, k, false), 'refused', 'the device refused them')
  settle(k, 'compiling')
  assert.equal(
    cacheLitKernelsStep(h, k, false),
    'imprints',
    'the retry does not freeze the updates',
  )
  settle(k, 'ready')
  assert.equal(cacheLitKernelsStep(h, k, false), 'lit', 'the retry landed')
  settle(k, 'compiling')
  assert.equal(cacheLitKernelsStep(h, k, false), 'imprints', 'a later compile does not hold either')
  assert.equal(
    cacheLitKernelsStep(holder(), kernelsAt('ready'), true),
    'imprints',
    'a refusal that waits keeps the imprints',
  )
})

test('a set of kernels made anew answers on its own, whatever the sets before it did', () => {
  const h = holder()
  const first = kernelsAt('ready')
  assert.equal(cacheLitKernelsStep(h, first, false), 'lit')
  const second = kernelsAt('compiling')
  assert.equal(cacheLitKernelsStep(h, second, false), 'imprints', 'compiling: the imprints word')
  settle(second, 'ready')
  assert.equal(cacheLitKernelsStep(h, second, false), 'lit')
})

test('a refusal is recorded per set of kernels: another set refused is a refusal of its own', () => {
  const h = holder()
  const a = kernelsAt('refused')
  const b = kernelsAt('refused')
  assert.equal(cacheLitKernelsStep(h, a, false), 'refused')
  assert.equal(cacheLitKernelsStep(h, a, false), 'imprints', 'recorded already')
  assert.equal(cacheLitKernelsStep(h, b, false), 'refused', 'the other set is not the first’s')
  assert.equal(cacheLitKernelsStep(h, a, false), 'imprints', 'and the first stays recorded')
  settle(b, 'compiling')
  assert.equal(cacheLitKernelsStep(h, b, false), 'imprints')
  settle(b, 'refused')
  assert.equal(cacheLitKernelsStep(h, b, false), 'refused', 'a new refusal of b after its retry')
  assert.equal(cacheLitKernelsStep(h, a, false), 'imprints', 'a is untouched by b’s retry')
})

test('a refusal of the kernels is reported once per refusal, not each image they stay refused, wait or no wait', () => {
  const h = holder()
  const k = kernelsAt('refused')
  const steps = [false, false, false].map((waiting) => cacheLitKernelsStep(h, k, waiting))
  assert.deepEqual(steps, ['refused', 'imprints', 'imprints'], 'recorded once')
  settle(k, 'compiling')
  assert.equal(cacheLitKernelsStep(h, k, false), 'imprints')
  settle(k, 'refused')
  assert.equal(cacheLitKernelsStep(h, k, false), 'refused', 'a new refusal after a retry')
  const waits = holder()
  assert.equal(
    cacheLitKernelsStep(waits, kernelsAt('refused'), true),
    'imprints',
    'seen while a wait runs',
  )
})

test('the word flips once when the kernels land after a refusal, and not while the imprints light the rays', () => {
  const h = holder()
  const k = kernelsAt('refused')
  const word = (step: string) => (step === 'lit' ? 0x77 : 0)
  const moves: boolean[] = []
  for (const state of ['refused', 'compiling', 'compiling', 'ready', 'ready'] as const) {
    settle(k, state)
    moves.push(litWordMoved(h, word(cacheLitKernelsStep(h, k, false))))
  }
  assert.deepEqual(moves, [false, false, false, true, false], 'one remade, when the retry lands')
})

test('a refusal (lists, marks, kernels) gives the lists back and keeps the wait of the refusals in a row; the kernels’ refusal goes through the same path', () => {
  const h = holder({ hitShaded: lists() })
  const dropped = h.hitShaded as unknown as { calls: string[] }
  refuseHitShaded(h, 8, 1000)
  assert.deepEqual(dropped.calls, ['disposed'])
  assert.equal(h.hitShaded, undefined)
  assert.equal(cacheLitRefusalWaits(h.litRefusal, 1000), true)
  const first = h.litRefusal!.refusal.refusals
  refuseHitShaded(h, 8, 1000)
  assert.equal(h.litRefusal!.refusal.refusals, first + 1, 'the count carries to the next refusal')
  admitHitShaded(h, 4)
  assert.ok(h.litRefusal, 'a smaller slice admitted keeps the count')
  admitHitShaded(h, 8)
  assert.equal(h.litRefusal, undefined, 'the slice refused, admitted, clears it')
})
