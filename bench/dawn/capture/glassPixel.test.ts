// A glass pixel's reflection history (#1598), its pure part: the instrument asked, the notes written
// into the accumulation's own text (`noteGates`) — each where its one line stands in `temporalPixel`,
// and in the engine's program as it is now —, the entry's words decoded (`glassOf`), the front
// surface's stillness as the view and the layers' motion tell it, and the lines.
// Mutants, each red here: a note put after its line where it goes before (the held one), or written
// outside `temporalPixel`; an anchor met twice not refused; a gate decoded from another bit; the
// replay compared with the last texel instead of the written one; the layers' motion's bound strict;
// a line whose anchor is missing said from its notes' zeros (`unread` returning null).
import test from 'node:test'
import assert from 'node:assert/strict'
import { reflectionTraceShader } from '../../../packages/sdk-browser/src/modules/reflections/kit.fixture.ts'
import { readInstrument } from './vanPoseReport.ts'
import { glassEntryWgsl } from './glassPixelGpu.ts'
import {
  AT,
  frontStill,
  GATES,
  glassOf,
  noteGates,
  SURFACE_WORDS,
  surfaceLines,
  type Gate,
} from './glassPixelReport.ts'

test('the glass pixel is asked by its display pixel, at the segments named', () => {
  assert.deepEqual(readInstrument('glass-pixel:1745,210', 'still 00, still 03'), {
    kind: 'glass-pixel',
    pixel: [1745, 210],
    at: ['still 00', 'still 03'],
  })
  for (const kind of ['glass-pixel', 'glass-pixel:1745', 'glass-pixel:1,2:3', 'glass-pixel:-1,2'])
    assert.throws(() => readInstrument(kind, 'a'), /BENCH_INSTRUMENT/, kind)
  assert.throws(() => readInstrument('glass-pixel:1,2'), /--instrument glass-pixel reads at/)
  assert.equal(readInstrument('van-pose', 'a')?.kind, 'van-pose')
})

/** A program shaped as the engine's: a function before `temporalPixel` holding a line one anchor begins, then the accumulation. */
const PROGRAM = `fn bilateral(){
 let settled=true;
}
fn temporalPixel(coord:vec2i,local:vec2u,layer:u32)->vec4u{
 let mine=temporalShare(vec2i(local));
 if(mine.w<0.5){return temporalHeld(coord,layer);}
 if(reflectionView.traced.x!=0u&&reflectionDone(REFLECTION_TEMPORAL)){
   let motion=temporalHitMotion(coord,P,V,top.xyz,hit);
   held=read.images;
  if(fromSurface.mover||fromHit.mover){fromSurface.valid=false;}
   let settled=atRest&&!moverHit&&all(clamped==history);
 }
}
@compute @workgroup_size(8,8)
fn temporalSurface(){}`

test('the notes go where the accumulation decides, each before or after its one line of temporalPixel, nowhere else', () => {
  const { code, missing } = noteGates(PROGRAM)
  assert.deepEqual(missing, [])
  const lines = code.split('\n')
  const at = (start: string) => lines.findIndex((l) => l.trimStart().startsWith(start))
  const held = at('glassNote(1u,mine.w<0.5);')
  assert.equal(held, at('if(mine.w<0.5)') - 1, 'the held note before its line')
  const motion =
    /^glassNote\(4u,true\);glassNote\(8u,motion\.known\);glassNote\(16u,motion\.moves\);/
  assert.match(lines[at('let motion=') + 1], motion)
  assert.match(
    lines[at('let settled=atRest') + 1],
    /glassNote\(65536u,settled\);.*glassImages\.w=held;$/,
  )
  const reads = /^glassNote\(128u,fromHit\.valid\);.*glassImages\.y=fromSurface\.count;$/
  assert.match(lines[at('if(fromSurface.mover||fromHit.mover)') - 1], reads)
  // The function before it keeps its text: no note outside the accumulation.
  assert.ok(code.startsWith('fn bilateral(){\n let settled=true;\n}\n'))
  assert.equal(code.match(/glassNote\(/g)?.length, 1 + 1 + 3 + 2 + 6 + 5)
  // An anchor met twice, or not at all, is named and its note left out.
  const twice = PROGRAM.replace(' held=read.images;', ' held=read.images;\n held=read.images;')
  assert.deepEqual(noteGates(twice).missing, ['held=read.images;'])
  assert.equal(noteGates('fn other(){}').missing.length, 6)
})

test('the engine’s accumulation holds every anchor once, and the entry reads the layers’ motion where the program declares it', () => {
  const { code, missing } = noteGates(reflectionTraceShader(false))
  assert.deepEqual(missing, [])
  assert.match(code, /var frontMotion\s*:/)
  assert.match(glassEntryWgsl(8, true), /textureLoad\(frontMotion,coord,0\)/)
  assert.doesNotMatch(glassEntryWgsl(8, false), /frontMotion/)
  assert.match(glassEntryWgsl(8, true), /@workgroup_size\(8,8\)/)
})

/** One surface's words at `base`: the gates `gates`, a near mirror at 0.02 reflecting 41 m on, under the view word 0b1010 and a layers'
 *  motion of a 128th; counts, shares and the three texels; the written one's raw words `raw`, the replay's [1, 2, 3, 4]. */
function wordsOf(gates: Gate[], { base = 0, raw = [1, 2, 3, 4], read = true } = {}) {
  const words = new Uint32Array(2 * SURFACE_WORDS)
  const f = new Float32Array(words.buffer)
  const put = (at: number, v: number) => (f[base + at] = v)
  words[base + AT.gates] = gates.reduce((sum, g) => sum | (1 << GATES.indexOf(g)), 0)
  words[base + AT.reflects] = 1
  put(AT.rough, 0.02)
  words[base + AT.word] = 0b1010
  words[base + AT.traced] = 1
  put(AT.setting, 12)
  put(AT.motion, 1 / 128)
  put(AT.motion + 1, 0)
  words[base + AT.motionRead] = 1
  ;[3, 2, 2, 1e30].forEach((v, k) => put(AT.images + k, v))
  ;[0, 0.61, 41, 0].forEach((v, k) => put(AT.shares + k, v))
  for (const [at, count] of [
    [AT.last, 3],
    [AT.replay, 2],
    [AT.written, 2],
  ] as const) {
    words[base + at] = 1
    ;[count, 9.5, 0.31].forEach((v, k) => put(at + 1 + k, v))
  }
  words.set([1, 2, 3, 4], base + AT.replayRaw)
  words.set(raw, base + AT.writtenRaw)
  words[base + AT.ran] = 1
  words[base + AT.read] = read ? 1 : 0
  return words
}

test('the entry’s words decode into the gates met, the counts, the shares and the three texels; a surface it ran no pixel of reads none', () => {
  const met: Gate[] = ['traced', 'lobeHit', 'hitValid', 'hitStill', 'atRest']
  const words = wordsOf(met, { base: SURFACE_WORDS })
  assert.equal(glassOf(words, 0), null, 'the opaque surface: no pixel ran')
  const read = glassOf(words, SURFACE_WORDS)!
  assert.deepEqual(
    GATES.filter((g) => read.gates[g]),
    met,
  )
  assert.deepEqual(read.counts, { hit: 3, surface: 2, most: 2, held: Math.fround(1e30) })
  assert.equal(read.hit, 41)
  assert.ok(Math.abs(read.trust - 0.61) < 1e-6)
  assert.deepEqual([read.last.count, read.replay.count, read.written?.count], [3, 2, 2])
  assert.equal(read.same, true, 'the replay is the written texel, bit for bit')
  assert.equal(glassOf(wordsOf([], { raw: [1, 2, 3, 5] }), 0)!.same, false)
  const unread = glassOf(wordsOf([], { read: false }), 0)!
  assert.deepEqual([unread.written, unread.same], [null, null])
})

test('the front surface stands for the image by its bits, else at the pixel where the layers’ own motion is told and within the bound', () => {
  assert.equal(frontStill(0b0100, null, 1 / 64), 'the image')
  assert.equal(frontStill(0b0010, [5, 5], 1 / 64), 'the image')
  assert.equal(frontStill(0b1000, [1 / 64, -1 / 64], 1 / 64), 'the pixel')
  assert.equal(frontStill(0b1000, [0.02, 0], 1 / 64), 'no')
  assert.equal(frontStill(0b0000, [0, 0], 1 / 64), 'no')
  assert.equal(frontStill(0b1000, null, 1 / 64), null)
})

test('the lines tell the gates that decided: an unknown hit clamped back to its law, a settled one, a held pixel', () => {
  const said = (name: string, gates: Gate[]) =>
    surfaceLines(name, glassOf(wordsOf(gates), 0), 1 / 64).join('\n')
  const text = said('opaque', ['traced', 'lobeHit', 'readValid', 'hitValid', 'hitStill', 'atRest'])
  assert.match(text, /reflects, roughness 0\.0200/)
  assert.match(text, /layers' own motion 1\)/)
  assert.match(text, /front still: the image/)
  assert.match(text, /hit 41\.00 m, motion UNKNOWN, neighbours not read, image before the last eye/)
  assert.match(
    text,
    /chose the hit's \(alpha 0\.00\), at rest, CLAMPED \(trust 0\.61\), not settled/,
  )
  assert.match(text, /not settled; images: most 2\.00, the hit's read holds unbound/)
  assert.match(
    text,
    /written: count 2\.00, depth 9\.50, luminance 0\.3100 \(the replay's, bit for bit\)/,
  )
  const settled = said('front', [
    'traced',
    'lobeHit',
    'known',
    'hitValid',
    'atRest',
    'unclamped',
    'settled',
  ])
  assert.match(settled, /motion known still/)
  assert.match(settled, /unclamped \(trust 0\.61\), SETTLED/)
  const held = said('opaque', ['held'])
  assert.match(held, /resolved nothing this image/)
  assert.doesNotMatch(held, /chose the/)
  assert.match(surfaceLines('front', null, 1 / 64)[0], /the entry ran no pixel/)
})

test('a line whose notes the engine found no line for says its gates unread, never their zeros: an engine with no settle (#1598)', () => {
  const read = glassOf(wordsOf(['traced', 'lobeHit', 'known', 'hitValid', 'hitStill']), 0)
  const text = surfaceLines('opaque', read, 1 / 64, ['let settled=']).join('\n')
  assert.match(
    text,
    /the history chosen, its clamp and its settle: unread \(no single line «let settled=»/,
  )
  assert.doesNotMatch(text, /CLAMPED|most 0\.00/)
  assert.match(text, /hit history: kept, at rest, count 3\.00/, 'the notes found are said')
  const blind = surfaceLines('opaque', read, 1 / 64, ['let motion=temporalHitMotion(']).join('\n')
  assert.match(blind, /the hit: unread/)
})
