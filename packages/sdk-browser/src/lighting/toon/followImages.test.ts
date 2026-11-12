// The toon profiles whose image is absent, loading, decoded or failed, as the follow reads them.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TOON_PARAM,
  TOON_PROFILE_RESOLUTION,
  toonLayout,
} from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import { followToonProfiles } from './follow.ts'
import { imageState } from './bake.ts'
import { holdToonProfile } from './registry.ts'
import { recorder, run } from './follow.fixture.ts'

test('a profile whose image failed to load is lit plainly and reported once, with no work after it', () => {
  const failed = {
    isTexture: true,
    id: 'broken',
    version: 0,
    image: { complete: true, naturalWidth: 0, src: 'broken.png' },
  }
  const owner = { released: new Set<() => void>() }
  const row = holdToonProfile(owner, { shadowHatchingPatternTexture: failed as never }, true)
  const warnings: unknown[] = []
  const warn = console.warn
  console.warn = (...args: unknown[]) => warnings.push(args)
  try {
    const { device, rows, made } = recorder()
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    assert.equal(rows().length, 1, 'rows written once, and not rebuilt each frame')
    assert.equal(made.length, 1)
    assert.equal(warnings.length, 1, 'reported once')
    const slot = new Uint32Array(rows()[0].words.buffer)[
      row * toonLayout(TOON_PROFILE_RESOLUTION).rowWords +
        toonLayout(TOON_PROFILE_RESOLUTION).row.params +
        TOON_PARAM.patternSlot
    ]
    assert.equal(slot, 0, 'no pattern slot: plain')
    // A picture set on the failed image later is seen: the profile is looked at again, its image baked.
    failed.image = { complete: true, naturalWidth: 8, src: 'fixed.png' }
    failed.version++
    // The next frame sees the new picture. The recorder has no encoder: the bake being reached is the throw.
    run.frame++
    assert.throws(
      () => followToonProfiles(device, TOON_PROFILE_RESOLUTION, run),
      /createCommandEncoder/,
      'the bake is tried at the new picture',
    )
  } finally {
    console.warn = warn
    holdToonProfile(owner, null, false)
  }
})

test('a profile whose image is absent is lit plainly with no per-frame work', () => {
  const absent = { isTexture: true, id: 'absent', version: 0, image: null }
  const owner = { released: new Set<() => void>() }
  holdToonProfile(owner, { shadowHatchingPatternTexture: absent as never }, true)
  try {
    const { device, rows } = recorder()
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    assert.equal(rows().length, 1, 'rows written once')
  } finally {
    holdToonProfile(owner, null, false)
  }
})

test('a picture element given its source later is seen without a new version of its texture', () => {
  const element = { complete: true, naturalWidth: 0, src: '' }
  const waiting = { isTexture: true, id: 'later', version: 0, image: element }
  const owner = { released: new Set<() => void>() }
  holdToonProfile(owner, { shadowHatchingPatternTexture: waiting as never }, true)
  try {
    const { device, rows } = recorder()
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    assert.equal(rows().length, 1, 'no source yet: nothing to wait for, no per-frame work')
    Object.assign(element, { src: 'later.png', naturalWidth: 8 })
    // The next frame sees the new source. The recorder has no encoder: the bake being reached is the throw.
    run.frame++
    assert.throws(
      () => followToonProfiles(device, TOON_PROFILE_RESOLUTION, run),
      /createCommandEncoder/,
    )
  } finally {
    holdToonProfile(owner, null, false)
  }
})

test('an image is classified by what its source is: absent, loading, decoded or failed', () => {
  const of = (picture: unknown) => imageState({ isTexture: true, id: 'x', image: picture } as never)
  assert.equal(of(null), 'absent')
  assert.equal(of({ complete: false, naturalWidth: 0 }), 'loading')
  assert.equal(of({ complete: true, naturalWidth: 4 }), 'decoded')
  assert.equal(of({ complete: true, naturalWidth: 0, src: 'a.png' }), 'failed')
  assert.equal(
    of({ complete: true, naturalWidth: 0, src: '', currentSrc: '' }),
    'absent',
    'no source yet',
  )
  assert.equal(of({ readyState: 1, videoWidth: 0 }), 'loading')
  assert.equal(of({ readyState: 4, videoWidth: 16 }), 'decoded')
  assert.equal(of({ width: 32, height: 32 }), 'decoded')
  assert.equal(of({ width: 0, height: 0 }), 'failed')
})

test('raw texels of half floats or floats bake no pattern: failed, where bytes in memory are decoded', () => {
  const of = (format: string, data: ArrayBufferView) =>
    imageState({
      isTexture: true,
      id: 'x',
      version: 0,
      layout: 'data',
      format,
      image: { data, width: 1, height: 1 },
    } as never)
  assert.equal(of('rgba', new Uint8Array(4)), 'decoded', 'bytes: a pattern bakes from them')
  assert.equal(of('rgba16f', new Uint16Array(4)), 'failed', 'half floats')
  assert.equal(of('rgb32f', new Float32Array(3)), 'failed', 'floats')
})

test('a profile whose image loads hears it once: its landing writes it, with no per-frame work meanwhile', () => {
  const heard: string[] = []
  const element = {
    complete: false,
    naturalWidth: 0,
    src: 'ramp.png',
    addEventListener: (type: string) => void heard.push(type),
  }
  const loading = { isTexture: true, id: 'ramp', version: 0, image: element }
  const owner = { released: new Set<() => void>() }
  holdToonProfile(owner, { shadowHatchingPatternTexture: loading as never }, true)
  try {
    const { device, rows } = recorder()
    for (let frame = 0; frame < 3; frame++) {
      run.frame++
      followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    }
    assert.deepEqual(heard, ['load', 'loadeddata', 'error'], 'heard once, however often it is seen')
    assert.equal(rows().length, 1, 'rows written once while it loads')
  } finally {
    holdToonProfile(owner, null, false)
  }
})
