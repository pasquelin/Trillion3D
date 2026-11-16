// The filters a sound runs through never ring: the early reflections' network, simulated sample by
// sample with the Web Audio biquad as a browser computes it, dies away in every room, and no
// low-pass lifts the frequencies at its cutoff.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { SoundReverb } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { audioWorld } from './audioWorld.fixture.ts'
import { FakeContext, asContext, seconds } from './fakeAudio.fixture.ts'
import { ReverbUnit } from './reverb.ts'
import { tailOf as drawnTail } from './reverbTail.ts'

const RATE = 48000

type Param = { value: number }
type Filter = { frequency: Param; Q: Param }
type Line = { delay: { delayTime: Param }; absorb: Filter; back: { gain: Param } }
type Network = { lines: Line[]; mix: { gain: Param }; scale: { gain: Param } }

/** A low-pass's coefficients, `[b0, b1, b2, a1, a2]` over `a0`, by the Web Audio specification
 *  (`BiquadFilterNode`, its `Q` in decibels). */
function lowpass({ frequency, Q }: Filter) {
  const w0 = (2 * Math.PI * frequency.value) / RATE,
    cosine = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * 10 ** (Q.value / 20)),
    a0 = 1 + alpha
  const b = (1 - cosine) / 2 / a0
  return [b, 2 * b, b, (-2 * cosine) / a0, (1 - alpha) / a0]
}

/** The largest gain of `filter` over every frequency up to Nyquist. */
function peakGain(filter: Filter) {
  const [b0, b1, b2, a1, a2] = lowpass(filter)
  let peak = 0
  for (let f = 1; f < RATE / 2; f *= 1.001) {
    const w = (2 * Math.PI * f) / RATE
    const re = (c0: number, c1: number, c2: number) => c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w)
    const im = (c1: number, c2: number) => c1 * Math.sin(w) + c2 * Math.sin(2 * w)
    const gain = Math.hypot(re(b0, b1, b2), im(b1, b2)) / Math.hypot(re(1, a1, a2), im(a1, a2))
    peak = Math.max(peak, gain)
  }
  return peak
}

/** The early network `unit` built, fed one impulse: the loudest sample of its output over each of
 *  `count` seconds. Each line delays, then low-passes and feeds back, into itself and the mix. */
function impulse(unit: Network, count: number) {
  const lines = unit.lines.map((line) => {
    const length = Math.round(line.delay.delayTime.value * RATE)
    return {
      ring: new Float64Array(length),
      at: 0,
      coefficients: lowpass(line.absorb),
      state: [0, 0, 0, 0],
      gain: line.back.gain.value,
      back: 0,
    }
  })
  const loudest = new Float64Array(count)
  for (let t = 0; t < count * RATE; t++) {
    const input = (t === 0 ? 1 : 0) * unit.scale.gain.value
    const mixed = unit.mix.gain.value * lines.reduce((sum, line) => sum + line.back, 0)
    let out = 0
    for (const line of lines) {
      const read = line.ring[line.at]
      out += read
      line.ring[line.at] = input + mixed + line.back
      line.at = (line.at + 1) % line.ring.length
      const [b0, b1, b2, a1, a2] = line.coefficients,
        s = line.state
      const y = b0 * read + b1 * s[0] + b2 * s[1] - a1 * s[2] - a2 * s[3]
      ;[s[1], s[0], s[3], s[2]] = [s[0], read, s[2], y]
      line.back = line.gain * y
    }
    const second = Math.floor(t / RATE)
    loudest[second] = Math.max(loudest[second], Math.abs(out))
  }
  return loudest
}

/** A reverb unit configured with `reverb` for a box of `sizes` metres. */
function network(reverb: SoundReverb, sizes: number[]) {
  const context = new FakeContext()
  const unit = new ReverbUnit(asContext(context), context.destination as unknown as AudioNode)
  unit.configure(reverb, sizes)
  return unit as unknown as Network
}

test('the early reflections die away in every room, however small and however long their decay', () => {
  const rooms: [number[], SoundReverb][] = [
    [[1, 1, 1], {}],
    [[3, 2.5, 3], {}],
    [[4, 4, 4], {}],
    [[2, 3, 20], {}],
    [[10, 4, 10], {}],
    [[10, 4, 10], { decayTime: 5 }],
    [[30, 12, 30], { decayTime: 3 }],
    [[0.1, 0.1, 0.1], { decayTime: 20, gainHF: 1 }],
  ]
  for (const [sizes, reverb] of rooms) {
    const unit = network(reverb, sizes)
    const loudest = impulse(unit, 6)
    const what = `${sizes.join('×')} m, ${JSON.stringify(reverb)}`
    assert.ok(loudest.every(Number.isFinite), `${what}: finite`)
    assert.ok(loudest[5] <= 0.1 * loudest[0], `${what}: its sixth second ${loudest[5]}`)
    for (const line of unit.lines)
      assert.ok(line.back.gain.value * peakGain(line.absorb) < 1, `${what}: each loop under 1`)
  }
})

test("a sound's low-pass lifts no frequency at its cutoff", async () => {
  const world = audioWorld()
  const room = object.audioVolume(null, { exteriorLPF: 800 })
  room.scale.set(10, 10, 10)
  const outside = object.sound(seconds(4), { loop: true, attenuation: { attenuate: false } })
  outside.position.set(0, 0, -50)
  world.add(room, outside)
  await world.settled()
  world.frame()
  const filter = (outside._voice as unknown as { filter: Filter }).filter
  assert.equal(filter.frequency.value, 800)
  assert.ok(peakGain(filter) <= 1 + 1e-9, `its peak ${peakGain(filter)}`)
})

type Tail = { getChannelData(channel: number): Float32Array; length: number }
type Drawn = { convolver: { buffer: Tail | null } }
/** `unit`'s tail once drawn, the tasks it is drawn across let run. */
async function tailOf(unit: Network) {
  const { convolver } = unit as unknown as Drawn
  for (let turn = 0; turn < 10000 && !convolver.buffer; turn++)
    await new Promise((settle) => setTimeout(settle, 0))
  return convolver.buffer!
}

test('the tail falls by its decay, its trebles faster under a low ratio, at unit energy', async () => {
  const energy = (data: Float32Array, from: number, to: number) =>
    data.subarray(from, to).reduce((sum, value) => sum + value * value, 0)
  const tail = await tailOf(network({ decayTime: 1 }, [10, 10, 10]))
  const data = tail.getChannelData(0)
  const unit = energy(data, 0, data.length)
  assert.ok(Math.abs(unit - 1) < 1e-6, `unit energy, to the samples’ float precision: ${unit}`)
  const tenth = Math.floor(data.length / 10)
  assert.ok(
    energy(data, 0, tenth) > 100 * energy(data, data.length - tenth, data.length),
    'it decays',
  )
  assert.equal(tail.length, 48000, 'one second at 48 kHz')
  const roughness = async (ratio: number) => {
    const drawn = await tailOf(network({ decayTime: 2, decayHFRatio: ratio }, [10, 10, 10]))
    const samples = drawn.getChannelData(0)
    let steps = 0
    for (let k = 24000; k < 48000; k++) steps += (samples[k] - samples[k - 1]) ** 2
    return steps / energy(samples, 24000, 48000)
  }
  assert.ok((await roughness(0.2)) < (await roughness(1.5)), 'a low ratio, a darker tail')
  const lines = network({}, [0.1, 0.1, 0.1]).lines.map((line) => line.delay.delayTime.value)
  assert.deepEqual(lines, Array(4).fill(128 / 48000 + 1e-4), 'never under a quantum')
})

test('a tail is drawn off the frame, once for equal settings, again for settings edited in place', async () => {
  const settings: SoundReverb = { decayTime: 2.5 }
  const [first, second] = [network(settings, [10, 10, 10]), network({ decayTime: 2.5 }, [5, 5, 5])]
  // Identities compared, never the buffers: a failed equality would diff their samples whole.
  const drawnAt = (first as unknown as Drawn).convolver.buffer
  assert.ok(drawnAt === null, 'none drawn in the asking frame')
  const tail = await tailOf(first)
  assert.ok((await tailOf(second)) === tail, 'one tail for the two')
  settings.decayTime = 3.5
  ;(first as unknown as ReverbUnit).configure(settings, [10, 10, 10])
  for (let turn = 0; turn < 10000 && (first as unknown as Drawn).convolver.buffer === tail; turn++)
    await new Promise((settle) => setTimeout(settle, 0))
  assert.equal((await tailOf(first)).length, 3.5 * 48000, 'drawn again for its edited decay')
})

test('settings changed again before their tail was drawn: the last asked plays', async () => {
  const unit = network({ decayTime: 6.5 }, [10, 10, 10]) as unknown as ReverbUnit
  unit.configure({ decayTime: 0.15 }, [10, 10, 10])
  await drawnTail(asContext(new FakeContext()), { decayTime: 6.5 }).ready
  assert.equal((unit as unknown as Drawn).convolver.buffer?.length, 0.15 * 48000)
})
