// The closure blend operators and the add of slabs: weight, mix, layering and add in the program, and the add's inverse of albedo and F0.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../graph/surfaceProgram.ts'
import { shadeShader } from '../../visibility/shader/shadeWgsl.ts'
import { valid } from './surfaceClosures.fixture.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

test('every operator blends: the weight scales the coverage, the mix and the add share by coverage, the layering weighs top and base', () => {
  const g = material.graph('surface')
  const slab = (r: number) =>
    g.slab({ baseColor: g.constant(r, 0, 0), emissive: g.constant(0, r, 0) })
  const [a, b, c, d] = [1, 2, 3, 4].map(slab)
  const weighted = g.weightClosure(a, 0.25)
  const mixed = g.horizontalMix(weighted, b, 0.3)
  const layered = g.verticalLayer(mixed, c)
  g.closures(g.addClosures(layered, d))
  const program = programOf({ graph: g }, undefined, 1)
  assert.ok(isProgram(program))
  const text = program.compiled.wgsl.text
  assert.match(text, /\.cov=b\d+\.cov\*saturate\(0\.25/)
  assert.match(text, /let f\d+=saturate\(b\d+\.cov\)\*m\d+\/max\(1e-10,/)
  assert.match(text, /let tc\d+=saturate\(b\d+\.cov\);/)
  assert.match(text, /let cv\d+=tc\d+\+\(1\.0-tc\d+\)\*bc\d+;/)
  assert.match(text, /saturate\(b\d+\.cov\+b\d+\.cov\)/)
  // The add sums what adds light, as the reference's: the emission, and the diffuse albedo and the F0 held to one, given back as base colour, metalness and specular.
  const add = text.match(/let dd(\d+)=saturate\(b(\d+)\.base\*\(1\.0-b\d+\.metal\)\+/)
  assert.ok(add, 'the albedos are summed and saturated')
  assert.match(
    text,
    /let kk\d+=saturate\(mix\(vec3f\(0\.08\*b\d+\.spec\),b\d+\.base,b\d+\.metal\)\+mix\(/,
  )
  assert.match(text, /let b\d+=MgBlend\(ab\d+,am\d+,sp\d+,[^\n]*b\d+\.emissive\+b\d+\.emissive/)
  const shader = shadeShader({ graph: program.compiled })
  valid(shader)
  assert.equal(program.compiled.closures!.flat.closures.length, 1)
  assert.equal(program.compiled.closures!.blends.size, 1)
})

test('a closure past the first adds its emission to the pixel, weighed by its coverage', () => {
  const g = material.graph('surface')
  const lit = g.slab({ baseColor: g.constant(1, 0, 0), emissive: g.constant(0, 2, 0) })
  const dark = g.slab({ baseColor: g.constant(0, 1, 0), emissive: g.constant(0, 0, 3) })
  g.closures(g.horizontalMix(lit, dark, 0.25))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  const text = shadeShader({ graph: program.compiled })
  assert.match(text, /emissive\+=max\(mgEmissive\w*\(mgPixel,mgGiven\),vec3f\(0\.0\)\)\*saturate\(/)
  valid(text)
})

// The add's inverse of (albedo, F0) to (base, metalness, specular), written here as the blend's lines write it: exact where the sum can be written in the slab's three scalars.
type Slab = { base: number[]; metal: number; spec: number }
const lumaOf = (c: number[]) => 0.2126390059 * c[0]! + 0.7151686788 * c[1]! + 0.0721923154 * c[2]!
const albedoOf = (s: Slab) => s.base.map((x) => x * (1 - s.metal))
const f0Of = (s: Slab) => s.base.map((x) => 0.08 * s.spec * (1 - s.metal) + x * s.metal)
function addSlabs(a: Slab, b: Slab): Slab {
  const sat = (x: number) => Math.min(1, Math.max(0, x))
  const d = albedoOf(a).map((x, i) => sat(x + albedoOf(b)[i]!))
  const k = f0Of(a).map((x, i) => sat(x + f0Of(b)[i]!))
  const dd = d.reduce((s, x) => s + x * x, 0),
    du = d[0]! + d[1]! + d[2]!,
    dk = d.reduce((s, x, i) => s + x * k[i]!, 0),
    uk = k[0]! + k[1]! + k[2]!,
    det = 3 * dd - du * du
  const grey = Math.min(minOf(k), 0.08)
  const fitted = det > 1e-4 * dd
  const c = fitted
    ? Math.max(0, (3 * dk - du * uk) / det)
    : lumaOf(k.map((x) => x - grey)) / Math.max(1e-10, lumaOf(d))
  const g = fitted ? Math.max(0, (dd * uk - du * dk) / det) : grey / (1 + c)
  const base = d.map((x, i) => sat(x + k[i]! - g))
  return { base, metal: c / (1 + c), spec: sat((g * (1 + c)) / 0.08) }
}

test('the add of two slabs gives back the summed albedo and F0 where the three scalars can hold them', () => {
  const near = (got: number[], want: number[]) =>
    got.forEach((x, i) => assert.ok(Math.abs(x - want[i]!) < 1e-6, `${got} vs ${want}`))
  // Two dielectrics: the albedos add, the greys add (up to the specular's most).
  const dielectric = addSlabs(
    { base: [0.2, 0.1, 0.05], metal: 0, spec: 0.25 },
    { base: [0.1, 0.3, 0.2], metal: 0, spec: 0.25 },
  )
  assert.ok(dielectric.metal < 1e-9)
  near(dielectric.base, [0.3, 0.4, 0.25])
  assert.ok(Math.abs(dielectric.spec - 0.5) < 1e-6)
  // Two metals: no albedo, the F0s add, the base colour is their sum.
  const metals = addSlabs(
    { base: [0.5, 0.2, 0.1], metal: 1, spec: 0.5 },
    { base: [0.3, 0.3, 0.1], metal: 1, spec: 0.5 },
  )
  assert.ok(Math.abs(metals.metal - 1) < 1e-6)
  near(metals.base, [0.8, 0.5, 0.2])
  // A metal and a dielectric of the same hue: the albedo and the F0 both come back.
  const a: Slab = { base: [0.4, 0.2, 0.1], metal: 1, spec: 0.5 },
    b: Slab = { base: [0.2, 0.1, 0.05], metal: 0, spec: 0 }
  const mixed = addSlabs(a, b)
  near(
    albedoOf(mixed),
    albedoOf(b).map((x, i) => Math.min(1, x + albedoOf(a)[i]!)),
  )
  near(
    f0Of(mixed),
    f0Of(a).map((x, i) => Math.min(1, x + f0Of(b)[i]!)),
  )
})
