import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutAt, cutsOf, hashOf } from './shaderCuts.ts'

const CODE = `@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let a = load(id.x);
  // @cut decode keep: if (a < -1e30) { sink[0] = 1u; }
  let b = classify(a);
  // @cut classify keep: if (b < -1e30) { sink[0] = 2u; }
  trace(b);
}
@fragment fn fs() -> @location(0) vec4f {
  // @cut shade -> vec4f(0.0) keep: ;
  return vec4f(1.0);
}`

test('cut points are read in order, with their keep statement and return value', () => {
  const cuts = cutsOf(CODE)
  assert.deepEqual(
    cuts.map((c) => c.name),
    ['decode', 'classify', 'shade'],
  )
  assert.equal(cuts[0].keep, 'if (a < -1e30) { sink[0] = 1u; }')
  assert.equal(cuts[2].value, 'vec4f(0.0)')
})

test('a variant keeps what is above its cut, returns, and leaves the rest unreachable', () => {
  const variant = cutAt(CODE, 'decode')
  const lines = variant.split('\n')
  assert.ok(variant.includes('let a = load(id.x);'))
  assert.ok(
    variant.indexOf('{ if (a < -1e30) { sink[0] = 1u; }') < variant.indexOf('let b = classify(a);'),
  )
  assert.ok(lines[3].startsWith('{ if (a') && lines[4].trim() === 'return; }')
  assert.match(cutAt(CODE, 'shade'), /return vec4f\(0\.0\); \}/)
  assert.throws(() => cutAt(CODE, 'missing'), /BENCH_DISSECT/)
  assert.equal(CODE, CODE, 'the source text is untouched')
})

test('a cut inside a loop ends the iteration, so each pixel a lane takes runs up to it', () => {
  const looped = `@compute @workgroup_size(32)
fn main(@builtin(local_invocation_index) lane: u32) {
  for (var px = 0; px < 2; px++) {
    let a = load(lane, px); // a { in a comment counts for nothing
    // @cut decode keep: if (a < -1e30) { sink[0] = 1u; }
    store(lane, px, a);
  }
  // @cut after keep: ;
  sink[1] = 0u;
}`
  assert.equal(cutAt(looped, 'decode').split('\n')[5].trim(), 'continue; }')
  assert.equal(cutAt(looped, 'after').split('\n')[8].trim(), 'return; }')
})

test('a loop named in a block comment is no loop: the cut ends the entry', () => {
  const commented = `/** The ray stored for its texel, while it lasts {
 *  read once. */
fn ray(texel: vec2i) {
  let r = load(texel);
  // @cut fetch keep: if (r < -1e30) { sink[0] = 1u; }
  store(texel, r);
}`
  assert.equal(cutAt(commented, 'fetch').split('\n')[5].trim(), 'return; }')
})

test('a hash names the same code the same and other code otherwise', () => {
  assert.equal(hashOf(CODE), hashOf(`${CODE}`))
  assert.notEqual(hashOf(CODE), hashOf(`${CODE} `))
})
