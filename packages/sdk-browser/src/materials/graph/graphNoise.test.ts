// The noise node of the material graph (`graphNodes.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph } from './compile.ts'
import { body, type Graph } from './graphBody.fixture.ts'

const compileFor = (g: Graph) =>
  compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })

test('a noise reads the world position repeated every 65536, calls its function by number with its properties as literals, and brings its block only where it is called', () => {
  const call = body((g) => g.noise())
  assert.match(call, /let v0:vec3f=\(65536\.0\*fract\(ctx\.world\/65536\.0\)\);/)
  assert.match(
    call,
    /mgNoise\(v0,1\.00000000,1i,0i,true,6i,-1\.00000000,1\.00000000,2\.00000000,0\.00000000,false,512\.000000\)/,
  )
  const wired = body((g) =>
    g.noise({
      position: g.appendVector(g.texCoord(0), g.constant(0)),
      noiseFunction: 'voronoi',
      quality: 4,
      levels: 99,
      turbulence: false,
      tiling: true,
      repeatSize: 8,
      filterWidth: 0.25,
    }),
  )
  assert.match(
    wired,
    /mgNoise\(v0,1\.00000000,4i,5i,false,10i,/,
    'five is voronoi, ten levels at most',
  )
  assert.match(wired, /0\.250000000,true,8\.00000000\)/)
  assert.match(
    body((g) => g.noise({ levels: 0 })),
    /,0i,true,1i,/,
    'one level at least',
  )
  const names = [
    'simplex',
    'gradient',
    'fastGradient',
    'gradientAlu',
    'valueAlu',
    'voronoi',
  ] as const
  names.forEach((noiseFunction, at) =>
    assert.match(
      body((g) => g.noise({ noiseFunction })),
      new RegExp(`1i,${at}i,true,6i`),
    ),
  )
  const sum = material.graph('surface')
  sum.output('emissive', sum.noise({ position: sum.constant(1, 2, 3) }))
  const plain = material.graph('surface')
  plain.output('emissive', plain.constant(1))
  const text = (g: Graph) =>
    wgslModule(compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' }).wgsl)
  assert.match(text(sum), /fn mgNoise\(position:vec3f/)
  assert.doesNotMatch(text(plain), /mgNoise/)
  assert.match(
    body((g) =>
      g.noise({ position: g.appendVector(g.texCoord(0), g.constant(0)), relativeToCamera: true }),
    ),
    /\(v0 \+ ctx\.eye\)/,
    'a camera-relative position is moved by the camera',
  )
  // A graph that names a function the node has not is refused.
  const bad = material.graph('surface')
  bad.output('emissive', bad.addNode('noise', { noiseFunction: 'perlin' }))
  assert.throws(() => compileFor(bad), /noise has no function 'perlin'/)
  const light = material.graph('lightFunction')
  light.output('emissive', light.noise())
  assert.throws(() => compileFor(light), /worldPosition has no value in the lightFunction domain/)
})

test('the noise’s lattice holds no table a thread fills: its draw steps the stream by literals that reach every texel’s value', () => {
  const sum = material.graph('surface')
  sum.output('emissive', sum.noise({ position: sum.constant(1, 2, 3) }))
  const text = wgslModule(compileFor(sum).wgsl)
  // A table of `var<private>` is filled by every thread, one indexed by a hash held in its memory.
  assert.doesNotMatch(text, /var<private> mgNoise/)
  // One multiply-add of literals a bit of the position, where it is set: the seed stepped so reaches
  // the n-th value of the stream for every texel of the map.
  const draws = [...text.matchAll(/s=select\(s,(\d+)u\*s\+(\d+)u,\(n&(\d+)u\)!=0u\);/g)].map((m) =>
    m.slice(1).map(Number),
  )
  assert.deepEqual(
    draws.map(([, , bit]) => bit),
    Array.from({ length: 15 }, (_, i) => 1 << i),
  )
  let stream = 12345
  for (let n = 1; n <= 128 * 128; n++) {
    stream = (Math.imul(stream, 196314165) + 907633515) >>> 0
    let s = 12345
    for (const [mul, add, bit] of draws) if (n & bit) s = (Math.imul(mul, s) + add) >>> 0
    assert.equal(s, stream, `value ${n} of the stream`)
  }
  // The map's directions take a byte of 136 for their 0; the volume's draw reads the low twelve bits
  // of its position, as its stream of 3375 values was read (`noise-lattice.gpu.ts` holds both bit for bit).
  assert.match(
    text,
    /mgNoiseEdge\(mgNoiseDraw\(u32\(\(t\.y<<7u\)\|t\.x\)\+1u,12345u\),0\.0666667223\)/,
  )
  assert.match(
    text,
    /mgNoiseEdge\(mgNoiseDraw\(\(u32\(s\.x\+s\.y\*15\+s\.z\*225\)\+1u\)&4095u,4660u\),0\.0\)/,
  )
})
