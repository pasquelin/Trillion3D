// AN ANIMATED RAGDOLL SET ON ITS GROUND (RAGDOLL_DRIVE's `RAGDOLL_GROUNDED`), a get-up's
// (`packages/sdk-browser/src/physics/ragdoll/ragdollGetUp.ts`): its parts are kinematic on the pose
// the page sets — its blend from where the body lay into its clip, then the clip —, taken on from
// where its bodies stood as the grounding began (`takeFromBodies`, `ragdoll.cpp`; `ragdollDrive.cpp`),
// and raised as one by what the world's ground asks over its clip's own. A get-up clip is made on a
// floor of its own, the plane through its model's origin where its author stood it (RAGDOLL_POSE's
// `ground`, `Rig::plane`), and its model is set down on the ground its body lay on — its lowest
// point, sunk into what it lies on by up to the world's penetration slop (`DEFAULT_PENETRATION_SLOP`
// as made), as a body at rest is —; the world's ground is not that floor: a mat's raised top, a
// slope or a step lies under part of the body, and the model stands as deep under the ground as its
// body sank. A fitted
// ragdoll's capsules are fatter and longer than the body its clip's author saw: where the clip
// plants a hand, kneels or lies, a capsule reaches under its floor — a hand's 25 cm under its
// wrist —, where that author put it; a kinematic capsule in what stands still — static or
// kinematic ground — harms nothing. So each part is read on its clip's floor (`ownDepth`): its
// capsule raised by how deep the animation holds it under that floor — its lowest point on it —,
// none over it, where its body stood raised as much. Each step its targets move, its pose is
// raised as one by the most any part so read must rise to stand clear of its ground: a part held
// on or under that floor asks the height of the world's ground over it, whatever the depth of its
// capsule; a part over it, what lies under it. On flat ground with its model on it, by none — the
// clip plays where its author put it —; on a mat's raised top h over its model's floor, by h; a
// model set d under the ground, by d: the lift corrects the model's height. A moving body that
// does not give way (`FirmMoving`) — a car's bonnet, a heavy crate a body was felled on — is none
// of that: a kinematic capsule held inside it would push it out from an infinite mass — the car
// pressed on its springs, the crate shoved or trembling, kept awake, read again each step. Where
// one lies about the parts held under that floor — found once a step by the broad phase
// (`movingAbout`) —, each such part is read whole as well, where the animation holds it, against
// such bodies alone, and asks the more of its two readings: the pose is raised until its capsule
// stands clear of that body.
// Let down again, the ground asking less, as a body let go falls: from rest, and at rest again on
// what it comes down on. Below, where the animation holds a part, and where its body stood, are
// where they are read: on its clip's floor so raised, or whole. Read again from where the body
// stands, a ground that asks of the lift it stands at no more nor less than its sweep can tell
// (`untold`) is the ground it stands on: that lift is kept and no part moved — its targets still,
// the step after a rise or a landing is the last that reads —; a ground that creeps is followed
// once it has gone farther than that from the lift kept. Its targets still, raised or not, its
// ground is read again only once it may have changed (`groundHolds`): what bears it — the body
// under the part that asked the most — moved, woke or went, what stands still changed, or, of what
// its parts' sweeps read, a body was added within the box its bodies fill — each where it stands
// and where it is read, from `START_OVER` over them down to where the animation holds them —, or a
// kinematic body not its own — a platform, a lift, a door, another ragdoll's part its animation
// moves — moves there: taken from under it, it comes down onto what is left; come under it, it
// rises on it. Its sweeps' capsules start up to a part's height or two over that box; what comes
// into that band alone lies over every part where it stands, higher than any ground under it sets
// it: none of its ground (below). Any other body moving gives way to a kinematic part or is kept
// out of it by the solver; another ragdoll put there at once, or made there, standing still, it
// meets as its targets next move. A part's ground is the first surface
// its capsule meets swept down from just over where its body stood at the step before — clear of
// its ground: it stood over it —, or what that capsule starts in: one whose face looks more up
// than across — a block set under it — it rises out of; the side of one — a kerb's riser a hand is
// carried into from beside it —, it is set on the top of, met within its own height over where it
// was swept from — or on what lies on that top, a tread on the riser (no room, below) —: taller,
// it is a wall's, which rising does not take it out of. What lies over the part is none of its
// ground (`Rising`) — a table's underside, a bed's rail, a bench's slat, a shelf, a car's floor,
// which the sweep's start, raised over where the part stood, starts in or comes down on —: the
// part's capsule, rising from where its pose stands against that body alone, meets it from outside
// before it reaches where the sweep met it, or is pressed up into it from under it, each face or
// piece of that body judged alone — the leg of a table it leans on hides none of the top over
// it —; a body getting up under or against one stays under it — a hand carried into a wall under
// a shelf too —, set on its top only where it has no room under it. What the sweep comes down on
// no higher than the slop over where the part's body stood its lowest — and no higher than its top
// there — lay under it there: none of what lies over the part, however far its pose passed into it
// in a step — a thin mat a hand comes down through —, read for none. No room: set on ground it is
// carried onto — met higher than that —, a part would stand in a body that lies over it — the
// ground met under that body, yet higher than where the part, rising, meets it: a kerb's rounded
// edge under the edge of a mat laid on it, a riser's under its tread, a hand carried into the side
// under that edge —; that body leaves it no room under it and bears it, set on its top, and so on
// up (`FirstGround::settle`). Its ground is what does not give way (`standsFirm`): static,
// kinematic, or heavier than the body; a lighter body — a ball, a bottle, a small crate — its
// kinematic part pushes aside. One sweep of the scene a part a step — two for one carried into a
// side, as many again for one read whole as well —, for a part asked lower than the top of where
// it stood alone: one rising is clear, cast for none; each body a sweep meets higher than what bore
// the part and as high as where it is read from is read against that body alone, once — a height
// field never, whose faces all look up, which a part rising meets none of.
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseQuery.h>
#include <Jolt/Physics/Collision/ShapeCast.h>

#include <algorithm>
#include <limits>
#include <vector>

using namespace JPH;

namespace trillion {

namespace {

/// How far over the top of where a part's body stands its sweep starts, metres: a centimetre, clear
/// of the ground that body stood over.
constexpr float START_OVER = 0.01f;

/// The least a face looks up or down — the cosine of its tilt from level — not to be a side: √½,
/// 45°, as much up or down as across. Ground a part's sweep starts in whose face looks up as much,
/// it rises out of by its depth over that cosine, √2 times it at most; steeper or looking down, it
/// is a side's, which rising leaves no sooner than a push across would: it is set on its top. A
/// body a part's pose stands in it is in from beside it, carried into its side, or from over or
/// under it (`Rising`).
constexpr float LOOKS_UP = 0.70710678f;

/// How high over a part a body lies that lies over none of it (`Rising::over`): nowhere.
constexpr float NOWHERE = std::numeric_limits<float>::infinity();

/// What a part's sweep reads its ground with (`sunk`): its shape shrunk, its convex radius round it,
/// and what it starts in read at its deepest — the way out of it, and how far.
ShapeCastSettings groundCast() {
  ShapeCastSettings settings;
  settings.mUseShrunkenShapeAndConvexRadius = true;
  settings.mReturnDeepestPoint = true;
  return settings;
}

/// How far apart along up, metres, two readings of one ground may lie, made from two places a part
/// stood at (`groundPose`): what its sweep cannot tell. The library's cast reports a touch anywhere
/// within its collision tolerance short of it along the face it meets — its search stops once the
/// two shapes are that close (`ShapeCastSettings::mCollisionTolerance`, 0.1 mm as made) —: along
/// up, that over how much the face looks up, √2 times it on ground that looks up as much as across
/// (`LOOKS_UP`). The cast's, not the floats': a height is held in floats 8 µm apart at most within
/// 128 m of the world's origin, a rounding far finer.
float untold() { return groundCast().mCollisionTolerance / LOOKS_UP; }

/// What a part is set on (`sunk`): of what its parts collide with but the rig, what it holds and the
/// sensors (`NotTheRig`), what does not give way (`standsFirm`). A lighter one — a ball, a bottle, a
/// small crate — its kinematic part moves aside: set on it, the whole body would be raised onto what
/// it pushes away.
class FirmGround final : public BodyFilter {
public:
  explicit FirmGround(const Rig &rig) : rig(rig), others(rig) {}
  bool ShouldCollide(const BodyID &id) const override { return others.ShouldCollide(id); }
  bool ShouldCollideLocked(const Body &body) const override {
    return others.ShouldCollideLocked(body) && standsFirm(rig, body);
  }

private:
  const Rig &rig;
  NotTheRig others;
};

/// Of a part's ground (`FirmGround`), the moving bodies alone — a car, a heavy crate, heavier than
/// the body —: what a part stands on yet cannot push. A kinematic capsule held inside one would push
/// it out from an infinite mass — a car pressed on its springs, a crate shoved or trembling, kept
/// awake —: a part held under its clip's floor is read against them whole as well (`groundNeed`).
class FirmMoving final : public BodyFilter {
public:
  explicit FirmMoving(const Rig &rig) : firm(rig) {}
  bool ShouldCollide(const BodyID &id) const override { return firm.ShouldCollide(id); }
  bool ShouldCollideLocked(const Body &body) const override { return body.IsDynamic() && firm.ShouldCollideLocked(body); }

private:
  const FirmGround firm;
};

/// The cast of a part's capsule `shape`, turned by `turn`, from `start` along `way`.
RShapeCast castOf(const Shape *shape, Quat turn, RVec3 start, Vec3 way) {
  return RShapeCast::sFromWorldTransform(shape, Vec3::sOne(), RMat44::sRotationTranslation(turn, start), way);
}

/// How much the face `hit` met looks up toward the part along `up`: the way from the part into what
/// it met, the axis a cast gives moving what was met out.
float facingUp(const ShapeCastResult &hit, Vec3 up) { return -hit.mPenetrationAxis.NormalizedOr(Vec3::sZero()).Dot(up); }

/// The first face a part's capsule cast up meets (`Rising`), each triangle or piece of a shape judged
/// alone, but a side's: one it starts in whose way out looks across (`LOOKS_UP`) — a wall it leans
/// on, the leg of a table, a kerb's riser it was carried into —, which it leaves no sooner than a
/// push across would. A side hides none of what of its body lies over the part.
class Upward final : public CastShapeCollector {
public:
  explicit Upward(Vec3 up) : up(up) {}
  void AddHit(const ShapeCastResult &hit) override {
    const float early = hit.GetEarlyOutFraction();
    if (early >= GetEarlyOutFraction() || (hit.mFraction <= 0 && std::abs(facingUp(hit, up)) < LOOKS_UP)) return;
    UpdateEarlyOutFraction(early);
    first = hit;
    met = true;
  }
  ShapeCastResult first;
  bool met = false;

private:
  const Vec3 up;
};

/// A part rising against one body alone that its sweep down met (`FirstGround`), from where its pose
/// stands — where the animation holds it, raised as its whole pose is (`Rig::lift`) —: how high
/// that body lies over it. Its capsule is grown by the distance
/// within which that sweep reads a touch (`ShapeCastSettings::mCollisionTolerance`): what the sweep
/// met, the part rising meets no later — a touch on the very edge of a slat read by one is read by
/// the other —. Back faces are passed (`ShapeCastSettings` as made): rising, it meets no face that
/// looks up, the ground's own; a solid it is in from over it shows none. Each cast counted
/// (`sceneCasts`).
class Rising {
public:
  /// The part of `shape`, turned by `turn`, at `at` — `lift` along `up` over where the animation
  /// holds it —, `tall` along up there and read as the sweep down reads it (`down`), in a world
  /// whose penetration slop is `slop`.
  Rising(const Shape *shape, Vec3 at, Quat turn, Vec3 up, float lift, float tall, float slop, const ShapeCastSettings &down)
      : lift(lift), shape(shape), at(at), turn(turn), up(up), tall(tall), slop(slop), settings(down) {
    settings.mExtraConvexRadius = down.mCollisionTolerance;
  }

  /// How high over where the animation holds the part it stands, metres: the lowest a body lies
  /// over it (`over`).
  const float lift;

  /// How high over where the animation holds the part, metres, `body` lies over it: where, rising
  /// from where it stands up to `to` over there, it first meets that body from outside — its
  /// underside, or a face of it leaning over the part —, or where it stands, for one it is pressed up
  /// into from under it (`under`). `NOWHERE` for one it meets no face of — what lies under it: its
  /// ground, a mesh's ground or a height field crossed from below, a solid it is in from over it — or
  /// is in from beside it alone: a side, carried into it.
  float over(const TransformedShape &body, float to) const {
    if (to <= lift) return NOWHERE;
    const Upward rise = meets(body, 0, to - lift);
    if (!rise.met) return NOWHERE;
    if (rise.first.mFraction > 0) return lift + (to - lift) * rise.first.mFraction;
    // In it where it stands, its way out looking up or down (`Upward`): pressed up into it, or in it
    // from over it.
    return under(body) ? lift : NOWHERE;
  }

private:
  /// Whether the part, in `body` from over or under it where it stands, came into it from under it:
  /// its capsule, set its own height lower, swept up to where it stands, meets that body from
  /// outside more than the world's penetration slop on the way — its lowest point lies that far
  /// under it, under an underside the animation presses it up into, a table's, a car's floor. Met
  /// sooner or started in, that body reaches down to the part: a block set under it, as deep as what
  /// it lies on and sinks into by that slop, as a body at rest does.
  bool under(const TransformedShape &body) const {
    const Upward rise = meets(body, tall, tall);
    return rise.met && rise.first.mFraction * tall > slop;
  }

  /// The part's capsule, set `below` under where it stands and swept up by `by`, against `body`: the
  /// first it meets of it (`Upward`).
  Upward meets(const TransformedShape &body, float below, float by) const {
    ++sceneCasts;
    const RVec3 start(at - up * below);
    Upward rise(up);
    body.CastShape(castOf(shape, turn, start, up * by), settings, start, rise);
    return rise;
  }

  const Shape *shape;
  const Vec3 at;
  const Quat turn;
  const Vec3 up;
  const float tall, slop;
  ShapeCastSettings settings;
};

/// A body a part's sweep met that lies over the part (`FirstGround`), its roof there: along the
/// sweep, the part stands in it from `under` — where, rising, it meets it (`Rising::over`) — up to
/// `at`, where the sweep met it, both over where the animation holds the part. Set on it as on any
/// ground: `fraction`, `out` and `on` as `FirstGround` gives them — or `side`, started in from
/// beside it, a side's, whose top lies over where the sweep starts.
struct Roof {
  float under, at, fraction, out;
  BodyID on;
  bool side;
};

/// The first ground a part's sweep down `by` from `over` over where the animation holds it meets
/// (`FirmGround`, no hole of a height field), none of what lies over the part (`rising`) — met by
/// the part rising no higher than where the sweep met it — but what the sweep comes down on no higher
/// than `bore` over there, which lay under the part where its body stood, and what leaves it no room
/// under it (`settle`): the closest it comes down on, whatever way it faces — a downward sweep meets
/// what lies under it —, and before it, the deepest it starts in
/// (`ShapeCastSettings::mReturnDeepestPoint`) whose face looks up (`LOOKS_UP`), the way out of what
/// it is in its penetration's own. `fraction`: the share of the sweep it met that ground at, 1 for
/// none; `out`: how far, metres, along `up` the part rises out of one it starts in — its depth over
/// how much the face looks up —, 0 for one it comes down on; `on`: that ground's body; `side`:
/// whether it started in ground whose face looks across or down, a side's. Met none, the part
/// stands at `rest` over there — where the sweep ends, or, swept onto a side's top, where the
/// sweep before set it —, and what lies over it is judged from there (`settle`).
class FirstGround final : public CastShapeCollector {
public:
  FirstGround(const Rising &rising, Vec3 up, float over, float by, float bore, float rest)
      : rising(rising), up(up), over(over), by(by), bore(bore), rest(rest) {
    roofs.clear();
  }
  /// Each body the sweep meets, before its hits: how high it lies over the part is not read yet — a
  /// height field's never is, lying over no part (`Rising`).
  void OnBody(const Body &body) override {
    met = &body;
    read = body.GetShape()->GetSubType() == EShapeSubType::HeightField;
    lies = NOWHERE;
  }
  void AddHit(const ShapeCastResult &hit) override {
    const float early = hit.GetEarlyOutFraction();
    if (early >= GetEarlyOutFraction() || isHole(*met, hit.mSubShapeID2)) return;
    const bool in = hit.mFraction <= 0;
    // Started in a face that looks across or down, a side's; else how far the part rises out of
    // what it starts in, 0 for what it comes down on, whose face is not read.
    const float facing = in ? facingUp(hit, up) : 0.0f;
    const bool across = in && facing < LOOKS_UP;
    const float rises = in && !across ? std::max(hit.mPenetrationDepth, 0.0f) / facing : 0.0f;
    // Where the sweep met the body, over where the animation holds the part. Come down on no higher
    // than `bore`, it lay under the part where its body stood. Else, lying over the part no higher,
    // it is none of its ground: how high it lies is read once for the body, at its first hit as high
    // as where the part is read from: nothing lies over the part lower (`Rising::lift`).
    const float share = std::max(hit.mFraction, 0.0f), at = over - by * share;
    if (in || at > bore) {
      if (!read && at >= rising.lift) read = true, lies = rising.over(*GetContext(), over);
      if (lies <= at) {
        // Its roof there, of each body the highest hit — a body's hits come one after another —,
        // should what the part is set on leave it no room under it (`settle`).
        const Roof roof{lies, at, share, rises, hit.mBodyID2, across};
        if (roofs.empty() || roofs.back().on != roof.on) roofs.push_back(roof);
        else if (at > roofs.back().at) roofs.back() = roof;
        return;
      }
    }
    if (across) {
      side = true;
      return;
    }
    UpdateEarlyOutFraction(early);
    fraction = share;
    out = rises;
    on = hit.mBodyID2;
  }

  /// Once swept: set on ground it is carried onto — met higher than `bore` —, or, none met, at
  /// `rest`, the part stands in nothing that lies over it; on what lay under it where its body
  /// stood, it stands as it stood. Set where it would stand in what lies over it — higher than
  /// where, rising, it meets that body, lower than where the sweep met it: a kerb's rounded edge
  /// under the edge of a mat laid on it —, that body leaves it no room under it and bears it, set on
  /// its top as on any ground — a side's swept again onto it (`sunk`) —, and so on up, all of it
  /// standing on its `base`.
  void settle() {
    base = fraction;
    for (const Roof *roof = standsIn(); roof; roof = standsIn()) {
      if (roof->side) {
        side = true;
        return;
      }
      if (base == 1) base = roof->fraction;
      fraction = roof->fraction;
      out = roof->out;
      on = roof->on;
    }
  }

  /// How high over where the animation holds the part it is set, metres: on what bears it, or, with
  /// none, at `rest`.
  float height() const { return on.IsInvalid() ? rest : over - by * fraction + out; }

  float fraction = 1, out = 0;
  /// The share of the sweep at which it met what bears all it is set on (`settle`): the ground it
  /// came down on or started in, else the first roof it stands in at `rest` but a side's; 1 for
  /// none.
  float base = 1;
  BodyID on;
  bool side = false;

private:
  /// The roof the part stands in where it is now set (`settle`), on ground it is carried onto:
  /// nullptr for none.
  const Roof *standsIn() const {
    const float at = height();
    if (at <= bore) return nullptr;
    for (const Roof &roof : roofs)
      if (roof.under < at && at < roof.at) return &roof;
    return nullptr;
  }

  const Rising &rising;
  const Vec3 up;
  const float over, by, bore, rest;
  const Body *met = nullptr;
  bool read = false;
  float lies = NOWHERE;
  /// What lies over the part, one roof a body: one list for every sweep, emptied as each begins — it
  /// allocates only to hold more roofs than any sweep met before.
  inline static std::vector<Roof> roofs;
};

/// How far a part must rise to stand clear of its ground, metres, and that ground's body: none for
/// a part over it.
struct Bearing {
  float need = 0;
  BodyID on;
};

/// How deep, metres, the animation holds `part` of `rig` along `up` under the ground its clip was
/// made on (`Rig::plane`): its capsule's lowest point where the animation holds it, under that
/// ground; 0 over it, or with none.
float ownDepth(const Rig &rig, const RagdollPartState &part, Vec3 up) {
  return std::max(rig.plane - lowest(part, part.at, part.atTurn, up), 0.0f);
}

/// How far `rig`'s part `i`, where the animation holds it at this step (`at`, `atTurn`) read
/// `raise` over it along `up` — on its clip's floor, raised by how deep that holds it under it
/// (`ownDepth`), or whole, by none —, must rise along up to stand clear of its ground among
/// `bodies` (`FirstGround`), metres, and what bears it there: none over it, and for a part asked
/// no lower than the top of where it stands, cast for none. It stands where its body
/// stood at the step before, raised as much — or, `put` on its pose at once (`placeAll`), on its
/// target so raised. Its capsule is swept down from `START_OVER` over that top onto its ground;
/// started in it, it rises by all it searched and out of it; started in a side alone, it is swept
/// again from as high again as it is tall, onto that side's top and what lies on it — meeting none,
/// it stays where the first sweep set it, under what leaves it room there, set on what leaves it
/// none. What lies over it is read from where its pose stands now (`Rising`): read so raised,
/// raised as the whole body is (`Rig::lift`), or, put, there; what leaves it no room under it bears
/// it (`FirstGround::settle`). Counted (`sceneCasts`): its sweeps of the scene, and its readings of
/// one body they met (`Rising`).
Bearing sunk(const Rig &rig, size_t i, Vec3 up, bool put, float raise, const BodyFilter &bodies) {
  const RagdollPartState &part = rig.parts[i];
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), rig.ragdoll->GetBodyID(int(i)));
  if (!lock.Succeeded()) return {};
  const Body &body = lock.GetBody();
  // Where the animation holds it and where it stands, both read `raise` over them: its top and its
  // lowest point along up where it stands (`lowest`), and the lowest point of where the animation
  // holds it.
  const Vec3 raised = up * raise, at = part.at + raised;
  const Vec3 stands = put ? at : Vec3(body.GetPosition()) + raised;
  const Quat turned = put ? part.atTurn : body.GetRotation();
  const float top = -lowest(part, stands, turned, -up), bottom = lowest(part, stands, turned, up);
  const float low = lowest(part, at, part.atTurn, up);
  if (low >= top) return {};
  // Its own height along up where the animation holds it.
  const float tall = -lowest(part, at, part.atTurn, -up) - low;
  const ShapeCastSettings settings = groundCast();
  const MetByParts layers(rig.settings->mParts[i].mObjectLayer);
  const float lift = put ? 0.0f : rig.lift;
  const float slop = world().system->GetPhysicsSettings().mPenetrationSlop;
  const Rising posed(body.GetShape(), at + up * lift, part.atTurn, up, lift, tall, slop, settings);
  // What lay under it where it stood: what its capsule there sank into by no more than the world's
  // penetration slop, as a body at rest does, nor above its top.
  const float above = top - low + START_OVER, bore = bottom - low + std::min(slop, top - bottom);
  // Its capsule swept down `by` from `over` over where the animation holds it, standing at `rest`
  // there should it meet nothing: the ground it met, set on which it stands in nothing that lies
  // over it.
  auto sweep = [&](float over, float by, float rest) {
    ++sceneCasts;
    const RVec3 start(at + up * over);
    const RShapeCast cast = castOf(body.GetShape(), part.atTurn, start, up * -by);
    FirstGround ground(posed, up, over, by, bore, rest);
    world().system->GetNarrowPhaseQueryNoLock().CastShape(cast, settings, start, ground, {}, layers, bodies);
    ground.settle();
    return ground;
  };
  const FirstGround ground = sweep(above, above, 0);
  if (ground.side && ground.fraction > 0) {
    // What it is carried into the side of rises over where it was swept from no higher than its
    // own height — what bears all it is set on there (`FirstGround::base`) met within it —, or it
    // is a wall. What lies on that top, it stands on, however high (`settle`): a tread on a riser.
    // Met no top, it is judged where the first sweep set it, never where this sweep ends, a
    // centimetre over the top of where it stood: under what leaves it room there — a shelf over a
    // hand carried into a wall —, it stays; in what leaves it none — a mat on what it was set on,
    // entered from beside —, it is set on that mat's top, met within its own height.
    const FirstGround onto = sweep(above + tall, tall, ground.height());
    if (onto.base > 0 && onto.base < 1) return {onto.height(), onto.on};
  }
  return {ground.height(), ground.on};
}

/// The object layers a part of `rig` not torn off stops on (`MetByParts`): what the sweep of one of
/// them reads — its parts may each be on a layer of its own.
class MetByAnyPart final : public ObjectLayerFilter {
public:
  explicit MetByAnyPart(const Rig &rig) : rig(rig) {}
  bool ShouldCollide(ObjectLayer layer) const override {
    const RagdollSettings::PartVector &parts = rig.settings->mParts;
    for (size_t i = 0; i < parts.size(); ++i)
      if (!rig.parts[i].torn && MetByParts(parts[i].mObjectLayer).ShouldCollide(layer)) return true;
    return false;
  }

private:
  const Rig &rig;
};

/// Of what the sweep of a part of `rig` reads (`FirmGround`), a body that may have come since its
/// ground was last read or found to hold: one added since the ragdolls were last driven
/// (`Slot::added`), or a kinematic one not of `rig` that moves — a platform, a lift, a door,
/// another ragdoll's part its animation moves —, which a kinematic part meets none of. A dynamic
/// body, however heavy, comes into no kinematic part: the solver pushes it out of one, an infinite
/// mass to it — a lighter one aside, a heavier one as well, the very push a part held under its
/// clip's floor is read whole against such a body to spare it (`FirmMoving`).
class ComingIn final : public BodyFilter {
public:
  explicit ComingIn(const Rig &rig) : firm(rig) {}
  bool ShouldCollide(const BodyID &id) const override { return firm.ShouldCollide(id); }
  bool ShouldCollideLocked(const Body &body) const override {
    const bool added = world().slots[slotIndexOf(body.GetID())].added == world().drives;
    const bool moves = body.IsKinematic() && body.IsActive();
    return (added || moves) && firm.ShouldCollideLocked(body);
  }

private:
  const FirmGround firm;
};

/// Whether, among the bodies its broad phase finds of what a part's sweep reads (`MetByAnyPart`),
/// one is of `bodies` — one that came in (`ComingIn`), a moving body a part is read whole against
/// (`FirmMoving`) —: the first found ends the search.
class AnyOf final : public CollideShapeBodyCollector {
public:
  explicit AnyOf(const BodyFilter &bodies) : bodies(bodies) {}
  void AddHit(const BodyID &id) override {
    if (!bodies.ShouldCollide(id)) return;
    BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
    if (!lock.Succeeded() || !bodies.ShouldCollideLocked(lock.GetBody())) return;
    found = true;
    ForceEarlyOut();
  }
  bool found = false;

private:
  const BodyFilter &bodies;
};

/// Whether a moving body `rig`'s parts held under their clip's floor (`ownDepth`) are read whole
/// against (`FirmMoving`) lies about them: within the box they fill — each where its body stands,
/// or, `put` on its pose at once (`placeAll`), its target, and where the animation holds it —, from
/// `START_OVER` over them, as `groundHolds` reads it. Asked of the broad phase once a rig a step,
/// never a cast; with no part held so, never asked: on what stands still alone, no part is read
/// twice.
bool movingAbout(const Rig &rig, Vec3 up, bool put, const FirmMoving &moving) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  AABox reach;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.torn || ownDepth(rig, part, up) <= 0) continue;
    // Where the animation holds it: its capsule's ends, out by its radius.
    AABox held = AABox::sFromTwoPoints(clipAt(part, part.endA), clipAt(part, part.endB));
    held.ExpandBy(Vec3::sReplicate(part.radius));
    reach.Encapsulate(held);
    if (put) continue;
    BodyLockRead body(locks, rig.ragdoll->GetBodyID(int(i)));
    if (body.Succeeded()) reach.Encapsulate(body.GetBody().GetWorldSpaceBounds());
  }
  if (!reach.IsValid()) return false;
  AABox over = reach;
  over.Translate(up * START_OVER);
  reach.Encapsulate(over);
  AnyOf about(moving);
  world().system->GetBroadPhaseQuery().CollideAABox(reach, about, {}, MetByAnyPart(rig));
  return about.found;
}

}  // namespace

float groundNeed(Rig &rig, bool put) {
  const Vec3 up = upward();
  const FirmGround firm(rig);
  const FirmMoving moving(rig);
  const bool whole = movingAbout(rig, up, put, moving);
  Bearing most;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    // A part torn off is a free body (`ragdollTear.cpp`), the animation's no more: its ground is
    // its own contacts'.
    if (rig.parts[i].torn) continue;
    // Read on its clip's floor (`ownDepth`); held under it with a moving body about that does not
    // give way, read whole against such bodies as well — held in one by that depth, it would push
    // it —, the pose asked the more of the two.
    const float depth = ownDepth(rig, rig.parts[i], up);
    Bearing bearing = sunk(rig, i, up, put, depth, firm);
    if (depth > 0 && whole) {
      const Bearing held = sunk(rig, i, up, put, 0, moving);
      if (held.need > bearing.need) bearing = held;
    }
    if (bearing.need > most.need) most = bearing;
  }
  rig.bearer = most.on;
  rig.staticEpoch = world().staticEpoch;
  return most.need;
}

bool groundHolds(const Rig &rig) {
  if (!rig.grounded) return true;
  const World &w = world();
  // What stands still changed since (`World::staticEpoch`): what is under it may have too.
  if (rig.staticEpoch != w.staticEpoch) return false;
  const BodyLockInterfaceNoLock &locks = w.system->GetBodyLockInterfaceNoLock();
  // What bears it — none for a body its ground raises by none —: gone, its lock fails — an id names
  // another body only once its index has been given to 256 bodies since —; moving or woken, it is
  // active.
  if (!rig.bearer.IsInvalid()) {
    BodyLockRead lock(locks, rig.bearer);
    if (!lock.Succeeded() || lock.GetBody().IsActive()) return false;
  }
  // What comes into the box its bodies fill — each where it stands and where it is read, raised on
  // its clip's floor (`ownDepth`) —, from `START_OVER` over them down to where the animation holds
  // them, its lift under them. Its sweeps' capsules start up to a part's own height over that box,
  // twice for one carried into a side: what comes into that band alone lies over every part where
  // it stands, higher than any ground under it sets it — none of its ground (`Rising`).
  const Vec3 up = upward();
  AABox reach;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (rig.parts[i].torn) continue;
    BodyLockRead part(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!part.Succeeded()) continue;
    AABox bounds = part.GetBody().GetWorldSpaceBounds();
    reach.Encapsulate(bounds);
    bounds.Translate(up * ownDepth(rig, rig.parts[i], up));
    reach.Encapsulate(bounds);
  }
  AABox swept = reach;
  swept.Translate(up * START_OVER);
  reach.Encapsulate(swept);
  swept.Translate(up * -(START_OVER + rig.lift));
  reach.Encapsulate(swept);
  const ComingIn coming(rig);
  AnyOf came(coming);
  w.system->GetBroadPhaseQuery().CollideAABox(reach, came, {}, MetByAnyPart(rig));
  return !came.found;
}

void groundPose(Rig &rig, float dt) {
  const float need = groundNeed(rig, false), was = rig.lift;
  // Read from where it stands, the ground it stands on asks the lift it stands at, to what its sweep
  // cannot tell (`untold`): no change — that lift kept, no part moved, at rest there. Told from the
  // lift kept, never from the last reading, a ground that creeps is followed once it has gone
  // farther than that.
  if (std::abs(need - was) <= untold()) {
    rig.sinking = 0;
    return;
  }
  // Let down as a body let go falls — from rest, gravity's speed gathered —, never under what the
  // ground asks: raised at once onto it — no step shows a part, read on its clip's floor or whole
  // (`groundNeed`), under its ground by more than its sweep can tell —, or come down on it, it
  // rests there, no speed kept from a fall the ground stopped.
  const float speed = rig.sinking + world().system->GetGravity().Length() * dt;
  const float falls = was - speed * dt;
  rig.lift = std::max(falls, need);
  rig.sinking = falls > need ? speed : 0.0f;
  // Its kinematic parts follow it, then stop (`applyDrive`): put up by its rise, moved by its
  // fall — what bore it gone from under a part, it drops onto what is left; what came under one,
  // it rises on.
  if (rig.lift != was) rig.moving = std::max(rig.moving, 2u);
}

}  // namespace trillion
