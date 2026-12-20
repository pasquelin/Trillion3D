// The world's character: one Jolt `CharacterVirtual`, an upright capsule whose feet are its
// position, moved each step by the velocity the worker's driver asks for
// (`packages/sdk-browser/src/physics/character/characterDriver.ts`). Jolt resolves the contacts: it slides
// along walls, climbs stairs, stands on slopes up to its angle, is carried by what it stands on
// and pushed by what moves into it, and pushes dynamic bodies with at most its strength. An inner
// kinematic capsule lets the bodies meet it in turn. It meets what its filter stops and passes
// through what it senses (`filters.h`), crouches to a shorter capsule where the room is. Word
// layouts: `layout.ts` (CHARACTER, CHARACTER_MOVE, CHARACTER_STATE_WORDS).
#include "binding.h"
#include "terrain.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Character/CharacterVirtual.h>
#include <Jolt/Physics/Collision/ObjectLayer.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>

using namespace JPH;

namespace trillion {

namespace {

Ref<CharacterVirtual> character;
float stepHeight = 0;
/** The two capsules (standing, crouched), their half heights, whether a crouch keeps the base in
 *  place (else the centre), the object layer of the body, whether a crouch is wished and held. */
RefConst<Shape> standing, crouching;
float standingHalf = 0, crouchedHalf = 0;
bool keepsBase = false, wishCrouch = false, crouched = false;
ObjectLayer layer = 0;
/** The velocity the last CHARACTER_MOVE asked for, and whether it is owed to this step. */
Vec3 wished = Vec3::sZero();
bool due = false, grounded = false;
/** Whether the last step moved the character on its feet (`followFloor`). */
bool moved = false;
/** How much farther than its floor stepped away the character on its feet looks for it, m. */
constexpr float FLOOR_REACH = 0.01f;
/** The floor's velocity the last step moved the character on its feet with, read before the
 *  bodies moved; zero when it was not moved on its feet. */
Vec3 carried = Vec3::sZero();
/** `present, feet x y z, ground state, ground velocity x y z, crouched, carrier, feet x y z on
 *  it, carried x y z` (layout.ts `CHARACTER_STATE_AT`). */
float state[CHARACTER_STATE_WORDS] = {};

/// The floor's velocity of the last step, as the state wrote it for the driver.
Vec3 groundOfState() {
  const float *v = state + CHARACTER_STATE_AT_GROUND_VELOCITY;
  return Vec3(v[0], v[1], v[2]);
}

/// What the character collides with: the bodies its filter stops. Bodies it senses pass through
/// it and are not met here.
class Stops final : public ObjectLayerFilter {
public:
  bool ShouldCollide(ObjectLayer other) const override {
    return taken(filterOf(layer), filterOf(other)) == Meeting::Stop;
  }
};

/// What the character meets of the bodies it stops: all but a terrain's holes (`terrain.h`).
class PastHoles final : public CharacterContactListener {
public:
  bool OnContactValidate(const CharacterVirtual *, const CharacterContact &contact) override {
    return !holeAt(contact.mBodyB, contact.mSubShapeIDB);
  }
} pastHoles;

/// Half the total `height` of a capsule of `radius`: never less than the radius.
float halfOf(float height, float radius) { return std::max(height * 0.5f, radius); }

/// An upright capsule of total `height` and `radius`, its base at the origin.
RefConst<Shape> capsuleOf(float height, float radius) {
  float half = halfOf(height, radius);
  return RotatedTranslatedShapeSettings(Vec3(0, half, 0), Quat::sIdentity(),
                                        new CapsuleShape(std::max(half - radius, 1e-3f), radius))
      .Create()
      .Get();
}

/// Stands up or crouches down where the room is: the capsule changes, at the base's place or at
/// the centre's (a crouch keeps the base or the centre, `CHARACTER`); a stand that finds no room
/// at the centre's place tries the base's. Returns whether the shape changed.
bool reshape(bool crouch) {
  World &world = trillion::world();
  const RVec3 feet = character->GetPosition();
  const float change = standingHalf - crouchedHalf;
  // Centre kept: a crouch lifts the base by `change`, a stand lowers it.
  const float shifts[2] = {keepsBase ? 0.0f : (crouch ? change : -change), 0.0f};
  const Shape *shape = crouch ? crouching.GetPtr() : standing.GetPtr();
  // Jolt takes the character's padding, the skin it keeps off the world, off each contact's
  // distance before comparing it with this depth: the padding added back, the swap is refused only
  // where the new shape itself would sink into what it meets deeper than one and a half slops — the
  // one slop bodies rest sunk into each other, and half a slop more of margin for the step the swap
  // is tried in.
  const float depth = character->GetCharacterPadding() + 1.5f * world.system->GetPhysicsSettings().mPenetrationSlop;
  for (int attempt = 0; attempt < (crouch || keepsBase ? 1 : 2); ++attempt) {
    character->SetPosition(feet + RVec3(0, shifts[attempt], 0));
    if (character->SetShape(shape, depth, world.system->GetDefaultBroadPhaseLayerFilter(layer), Stops(), {}, {},
                            *world.temp)) {
      character->SetInnerBodyShape(shape);
      return true;
    }
  }
  character->SetPosition(feet);
  return false;
}

void create(const uint32_t *w) {
  World &world = trillion::world();
  // The inner body's engine id names the slot past the page's: no command or pose reaches it, and
  // its contacts are reported under that id (the page names it by the character's camera).
  uint32_t engine = uint32_t(world.slots.size() - 1);
  Slot &slot = world.slots[engine];
  // The character replaced or removed ends every touch its inner capsule began.
  if (slot.used) leaveAll(engine);
  slot = Slot();
  character = nullptr;
  standing = crouching = nullptr;
  wishCrouch = crouched = false;
  float radius = f32(w + 1), height = f32(w + 2);
  if (radius <= 0) return;
  // The capsule stands on its feet: the shape rises by half the height from the position.
  layer = ObjectLayer(w[10]);
  standing = capsuleOf(height, radius);
  // A crouch is never taller than the body, nor lower than its radius is wide.
  const float crouchedHeight = std::clamp(f32(w + 11), 2 * radius, std::max(height, 2 * radius));
  crouching = capsuleOf(crouchedHeight, radius);
  standingHalf = halfOf(height, radius);
  crouchedHalf = halfOf(crouchedHeight, radius);
  keepsBase = w[12] != 0;
  Ref<CharacterVirtualSettings> settings = new CharacterVirtualSettings();
  settings->mShape = standing;
  settings->mInnerBodyShape = standing;
  settings->mInnerBodyLayer = layer;
  settings->mMaxSlopeAngle = f32(w + 3);
  // Only a touch on the lower sphere supports the body; its sides are walls.
  settings->mSupportingVolume = Plane(Vec3::sAxisY(), -radius);
  settings->mMass = f32(w + 5);
  settings->mMaxStrength = f32(w + 6);
  stepHeight = f32(w + 4);
  character = new CharacterVirtual(settings, RVec3(vec3(w + 7)), Quat::sIdentity(), engine, world.system);
  character->SetListener(&pastHoles);
  // A slot of its own: a contact's enter and leave both name the capsule, as any body's do.
  slot.id = character->GetInnerBodyID();
  slot.engine = engine;
  slot.used = true;
  world.engineOf[slot.id.GetIndex()] = engine;
  due = grounded = false;
  // The inner capsule is placed, never simulated: put to sleep once (Jolt adds it awake), it stays
  // asleep — Jolt places it without waking it and a contact wakes only dynamic bodies —, so it
  // never counts as a body awake and a world whose bodies all rest still stops stepping.
  world.system->GetBodyInterfaceNoLock().DeactivateBody(slot.id);
}

}  // namespace

uint32_t characterCommand(const uint32_t *w) {
  if (w[0] == CHARACTER) {
    create(w);
    return CHARACTER_WORDS;
  }
  wished = vec3(w + 1);
  grounded = w[4] != 0;
  wishCrouch = w[5] != 0;
  due = character != nullptr;
  return CHARACTER_MOVE_WORDS;
}

void moveCharacter(float dt) {
  carried = Vec3::sZero();
  if (!character || dt <= 0) return;
  // A body still on a still floor is sent no move (`characterDriver.ts`): the floor setting off
  // under it moves it all the same, at the floor's velocity alone (below), where it would else be
  // left behind by the floor's first step, or pushed up by it. On a floor still, it stays put.
  // Whether the floor's velocity of this step is read already: a reshape moves the capsule, so
  // after one it is read again.
  bool groundRead = false;
  if (!due) {
    if (!grounded) return;
    character->UpdateGroundVelocity();
    if (character->GetGroundVelocity().IsNearZero()) return;
    wished = groundOfState();
    groundRead = true;
  }
  due = false;
  World &world = trillion::world();
  if (wishCrouch != crouched && reshape(wishCrouch)) {
    crouched = wishCrouch;
    groundRead = false;
  }
  // On a walkable slope the horizontal move follows the floor: the vertical part that keeps its
  // horizontal speed is added, the floor's plane projected along the up axis.
  Vec3 velocity = wished;
  // A body on its feet is sent the floor's velocity of the last step (`state`, as its driver read
  // it): the floor's of this one replaces it, its kinematic moves just sent. Else a floor whose
  // pace changed between two frames leaves the body behind by that change over a step, at every
  // change: a body on a lift that slows its rise or quickens its fall floats over it.
  // The floor's velocity of this step is kept apart: the floor under the feet once the bodies
  // moved may be another, a carrier walked onto or off, and the driver takes from what the body
  // moved the one it moved with.
  if (grounded) {
    if (!groundRead) character->UpdateGroundVelocity();
    carried = character->GetGroundVelocity();
    velocity += carried - groundOfState();
  }
  if (grounded && character->GetGroundState() == CharacterBase::EGroundState::OnGround) {
    Vec3 n = character->GetGroundNormal();
    if (n.GetY() > 1e-5f && n.GetY() < 1.0f - 1e-5f)
      velocity.SetY(velocity.GetY() - (n.GetX() * velocity.GetX() + n.GetZ() * velocity.GetZ()) / n.GetY());
  }
  character->SetLinearVelocity(velocity);
  moved = grounded;
  CharacterVirtual::ExtendedUpdateSettings settings;
  // A body on its feet follows the floor down a step and climbs one up; a body in the air neither.
  settings.mStickToFloorStepDown = grounded ? Vec3(0, -stepHeight, 0) : Vec3::sZero();
  settings.mWalkStairsStepUp = grounded ? Vec3(0, stepHeight, 0) : Vec3::sZero();
  character->ExtendedUpdate(dt, world.system->GetGravity(), settings,
                            world.system->GetDefaultBroadPhaseLayerFilter(layer), Stops(), {}, {}, *world.temp);
}

/// The character moves before the bodies (`moveCharacter`): standing on a floor that steps away
/// from it — a lift going down —, it is stopped where the floor stood, and only then does the
/// floor move. Brought down along the floor's normal by what the floor stepped away, a little
/// more to meet it whatever the rounding, it stands on the floor where the floor now is, as it
/// stands on one that rises.
void followFloor(float dt) {
  if (!character || !moved || dt <= 0) return;
  moved = false;
  if (character->GetGroundState() != CharacterBase::EGroundState::OnGround) return;
  character->UpdateGroundVelocity();
  const Vec3 n = character->GetGroundNormal();
  const float away = -character->GetGroundVelocity().Dot(n) * dt;
  if (away <= 0) return;
  World &world = trillion::world();
  character->StickToFloor(-n * (away + FLOOR_REACH), world.system->GetDefaultBroadPhaseLayerFilter(layer),
                          Stops(), {}, {}, *world.temp);
}

bool isCharacterBody(const BodyID &id) { return character && character->GetInnerBodyID() == id; }

void liftCharacter(Vec3 by) {
  if (character) character->SetPosition(character->GetPosition() + RVec3(by));
}

/// The kinematic body the character stands on, its carrier — its slot, or -1 for none or a body
/// of another motion — and the feet in that body's frame: where the page draws them on the body
/// as it draws its node (`physicsCharacter.ts`).
static void writeCarrier(RVec3 feet) {
  float *carrier = state + CHARACTER_STATE_AT_CARRIER;
  float *on = state + CHARACTER_STATE_AT_ON_CARRIER;
  carrier[0] = -1.0f;
  on[0] = on[1] = on[2] = 0.0f;
  const BodyID id = character->GetGroundBodyID();
  if (character->GetGroundState() == CharacterBase::EGroundState::InAir || id.IsInvalid()) return;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded() || !lock.GetBody().IsKinematic()) return;
  const Body &body = lock.GetBody();
  const Vec3 local = body.GetRotation().Conjugated() * Vec3(feet - body.GetPosition());
  carrier[0] = float(slotIndexOf(id));
  on[0] = local.GetX();
  on[1] = local.GetY();
  on[2] = local.GetZ();
}

void writeCharacter() {
  state[CHARACTER_STATE_AT_PRESENT] = character ? 1.0f : 0.0f;
  if (!character) return;
  // What the body stands on moved during the step: its velocity is the next step's to follow.
  character->UpdateGroundVelocity();
  RVec3 feet = character->GetPosition();
  Vec3 ground = character->GetGroundVelocity();
  float *at = state + CHARACTER_STATE_AT_FEET;
  at[0] = float(feet.GetX());
  at[1] = float(feet.GetY());
  at[2] = float(feet.GetZ());
  state[CHARACTER_STATE_AT_GROUND] = float(int(character->GetGroundState()));
  at = state + CHARACTER_STATE_AT_GROUND_VELOCITY;
  at[0] = ground.GetX();
  at[1] = ground.GetY();
  at[2] = ground.GetZ();
  state[CHARACTER_STATE_AT_CROUCHED] = crouched ? 1.0f : 0.0f;
  at = state + CHARACTER_STATE_AT_CARRIED;
  at[0] = carried.GetX();
  at[1] = carried.GetY();
  at[2] = carried.GetZ();
  writeCarrier(feet);
}

}  // namespace trillion

extern "C" {

/// The character's state after the last step (layout.ts CHARACTER_STATE_WORDS).
float *jolt_character() { return trillion::state; }

}  // extern "C"
