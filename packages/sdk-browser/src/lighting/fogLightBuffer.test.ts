// The light buffer's layout: the regions of the WGSL structure against the CPU's offsets and the air's programs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DIRECT_LIGHT_WGSL } from './direct/lightWgsl.ts'
import { AIR_BUFFER_STRUCT } from './atmosphere/layout.ts'
import { LIGHT_BUFFER_AT } from '../frame/backend/state/lightBufferLayout.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'

/** The byte offset of each member of the structure `name` in `text`: words and arrays of the three
 *  sizes the light buffer holds. */
function offsetsOf(text: string, name: string) {
  const body = new RegExp(`struct ${name}\\{([^}]*)\\}`).exec(text)![1]
  const size: Record<string, number> = { vec4f: 16, vec2u: 8, u32: 4, DirectLight: 80 }
  const at: Record<string, number> = {}
  let offset = 0
  for (const [, member, , type, count] of body.matchAll(/(\w+):(u32|array<(\w+),?(\d*)>)/g)) {
    at[member] = offset
    offset += type ? size[type] * Number(count || 1) : 4
  }
  return at
}

test('the light buffer’s regions sit where the lighting, the air’s programs and the CPU read them', () => {
  const lights = offsetsOf(wgslModule(DIRECT_LIGHT_WGSL), 'DirectLights')
  const air = offsetsOf(AIR_BUFFER_STRUCT, 'AirBuffer')
  assert.equal(lights.atmosphere, LIGHT_BUFFER_AT.atmosphere)
  assert.equal(lights.fogView, LIGHT_BUFFER_AT.fogView)
  assert.equal(lights.localFog, LIGHT_BUFFER_AT.localFog)
  assert.equal(lights.ltc, LIGHT_BUFFER_AT.ltc)
  assert.equal(lights.skin, LIGHT_BUFFER_AT.skin)
  assert.equal(lights.energy, LIGHT_BUFFER_AT.shadingEnergy)
  assert.equal(lights.sheen, LIGHT_BUFFER_AT.sheen)
  assert.equal(lights.items, LIGHT_BUFFER_AT.items)
  // The air's programs read the front of the same bytes, by the same names: the fog, the air's block
  // and view, the fog volume's, the haze volume, the published transmittance, the local fog volumes'.
  for (const member of Object.keys(air).filter((name) => name !== 'lead'))
    assert.equal(air[member], lights[member], member)
})
