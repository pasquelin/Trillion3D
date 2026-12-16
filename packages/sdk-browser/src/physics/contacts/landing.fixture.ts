// The landing the contact tests drop a body in: nothing but the contact takes or gives its speed.
import type { BodyRecord } from '../../../../sdk-core/src/physics/bodyRecord.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { Module } from '../module.fixture.ts'
import { body, id } from '../records.fixture.ts'

/** `jolt` holding, without gravity, a static floor whose top is y = 0 and `falling` without
 *  friction or damping, both of restitution `restitution`, made by a step of no time: the writer
 *  of the steps after. */
export function losslessFloor(jolt: Module, restitution: number, falling: BodyRecord) {
  const writer = new CommandWriter()
  writer.gravity([0, 0, 0])
  writer.add({ ...body(id(0), 0, -0.5, 0.5), size: [20, 0.5, 20], restitution })
  writer.add({ ...falling, friction: 0, restitution, damping: [0, 0] })
  jolt.step(writer.take(), 0)
  return writer
}
