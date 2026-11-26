// What the balance stands on and how it steps (`ragdollStep.cpp`, `ragdollReflexes.h` control law
// 1): the convex polygon of the planted feet, a leg's step out to the capture point when it
// leaves them (`ragdollBalance.cpp`), and the step that closes the stance once they caught it.
#pragma once

#include "ragdollShared.h"

#include <limits>

namespace trillion {

/// A convex polygon across up: its corners, flat, counter-clockwise about up — as many as two soles'
/// rims give at most (`rimFootprint`) —; its rounding.
struct Polygon {
  static constexpr int MOST = 16;
  JPH::Vec3 at[MOST];
  int n = 0;
  float pad = 0;
};

/// `poly`'s corners reduced to their convex hull, counter-clockwise about `up` (gift wrapping:
/// a few points).
void hullOf(Polygon &poly, JPH::Vec3 up);
/// How far the flat point `p` lies outside `poly` (0 inside), and its nearest point of it.
float outside(const Polygon &poly, JPH::Vec3 p, JPH::Vec3 up, JPH::Vec3 &nearest);

/// What a step reads: the centre of mass and the animation's, across up; the pendulum's rate, and
/// the pull of gravity on the body, m/s² — the share its acts leave it (`Acts::weigh`); what pushes
/// it steadily, carrying its capture point on as a centre that much further along (`balance`: an
/// act's push, a floor's acceleration felt), metres; and whether that point is read along the way
/// an act throws it, past the ends of the soles it was thrown off, carried no farther than that
/// throw alone carries it from where it stood, read from their planted ankles (`ragdollBalance.cpp`
/// thrownRuns): the catch that throw asks, its reaction run since its ask (`Acts::thrownFor`).
struct Pendulum {
  JPH::Vec3 up, centre, clipCentre;
  float omega, pull;
  JPH::Vec3 pushed = JPH::Vec3::sZero();
  bool thrown = false;
};

/// A step of a leg to catch the capture point as it would leave now (`startStep`, `planStep`):
/// where that point runs from once the leg leaves (`runs`), where its ankle leaves from (`from`),
/// how long its swing takes before a pace, and that pace — how many times as long an act, a foot
/// caught and its footing make it —, the share of its time its foot is carried over
/// (`carriedShare`), where it would set its ankle (`target`), and the push its leg's muscles give
/// its foot at most (`swingPush`), m/s².
struct Planned {
  JPH::Vec3 runs, from, target;
  float span, pace, carried, push;
};

/// The steps of the balance's step planned for its capture point `xi`, running from `runs` while
/// both soles stand (`planStep`): a step of each leg, made once and read again at that step —
/// whether it is one in place (`toAnswer`, `kneesHold`), whether its stumble goes on with it
/// (`canStep`), the step taken (`startStep`) —, and the leg that steps for that point (`stepLeg`,
/// `picked`), chosen once. Asked for another point, or once a trip ends between two reads
/// (`Reflexes::tripped`: what it asks of a step's pace, `steadied`), they are made anew. Kept on
/// the stack of the step that reads them (`balance`), its pendulum the same all through it.
struct StepPlans {
  JPH::Vec3 xi = JPH::Vec3::sZero(), runs = JPH::Vec3::sZero();
  bool tripped = false, picked = false, made[2] = {false, false};
  int chosen = -1;
  Planned plan[2];
};

/// Whether an act on `r`'s feet walks it (`FeetAsk::upright`): its steps no catch, its legs in turn,
/// each landing behind where its capture point comes to by what keeps the walk at its pace
/// (`walkBehind`, `ragdollStep.cpp`).
inline bool walking(const Reflexes &r) { return r.acts.live.any() && r.acts.feet.asked && r.acts.feet.upright; }
/// How far ahead of its centre of mass a walk may lead `rig`'s capture point across `up`, metres:
/// as far as its legs carry their feet through its stride (`ragdollStep.cpp`); none bounds it where
/// no leg's hip muscle moves its foot.
float walkCarried(const Rig &rig, JPH::Vec3 up);

/// The ankle of `leg`: its calf's far end, now and where the animation holds it.
inline JPH::Vec3 ankleNow(const Rig &rig, const Leg &leg) { return nowAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }
inline JPH::Vec3 ankleClip(const Rig &rig, const Leg &leg) { return clipAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }

/// The part a leg stands on: its foot, else its calf.
inline int soleOf(const Leg &leg) { return leg.foot >= 0 ? leg.foot : leg.calf; }

/// Whether part `i` of `rig` stays where its leg stands: the sole of a planted leg.
inline bool fixedPart(const Rig &rig, int i) {
  int s = rig.parts[size_t(i)].leg;
  return s >= 0 && rig.reflexes.legs[s].planted && i == soleOf(rig.reflexes.legs[s]);
}

/// Whether `rig` has two legs, each down to its shin — a thigh and a calf a side, found at the make
/// (`ragdollReflexes.h` law 13) —: what its balance and the acts on its feet stand on, and what a
/// mantle and a ladder climb with; with none, it is passive (`Rig::passive`, read once).
inline bool twoLegs(const Rig &rig) { return rig.passive == 0; }
/// Whether `rig` has two arms, each down to its forearm, found at the make: what the acts by both
/// hands and on the ground (a rise, a crawl, a carry) work with.
inline bool twoArms(const Rig &rig) { return rig.reflexes.arms[0].lower >= 0 && rig.reflexes.arms[1].lower >= 0; }

/// `leg`'s side in `r` (0 the left, 1 the right): the other is `r.legs[1 - legSide(r, leg)]`.
inline int legSide(const Reflexes &r, const Leg &leg) { return &leg == &r.legs[0] ? 0 : 1; }
/// `leg`'s length from its hip to its ankle, metres.
inline float legOf(const Leg &leg) { return leg.upper + leg.lower; }
/// What `leg` of `rig` turns about its hip as it stands at rest, kg·m²: each of its parts' mass at
/// its centre's distance from that hip, and its own turning (`RagdollPartState::turning`), a part
/// torn off none — what its hip's muscles swing (`ragdollStep.cpp` swingPush). Its parts stand at
/// rest as made, and a leg that loses one is lost whole (`loseLimbs`): read with the body's other
/// moments (`mapMoments`, `Reflexes::legsInertia`).
float legInertia(const Rig &rig, const Leg &leg);
/// The legs' mean length, from hip to ankle.
inline float legLength(const Reflexes &r) { return 0.5f * (r.legs[0].upper + r.legs[0].lower + r.legs[1].upper + r.legs[1].lower); }

/// The rate its pendulum falls at, 1/s (law 1), its centre of mass `height` over its soles under a
/// pull of `pull`: ω = √(pull / h), h no less than a quarter of its legs.
inline float omegaOf(const Reflexes &r, float height, float pull) { return std::sqrt(pull / std::max(height, 0.25f * legLength(r))); }

/// The lowest point along `up` of `part` placed at `position`, `turn`: its capsule's lower end
/// less its radius.
inline float lowest(const RagdollPartState &part, JPH::Vec3 position, JPH::Quat turn, JPH::Vec3 up) {
  return std::min((position + turn * part.endA).Dot(up), (position + turn * part.endB).Dot(up)) - part.radius;
}
/// The lowest point along `up` of `part` where it stands now (`lowest`).
inline float lowestNow(const RagdollPartState &part, JPH::Vec3 up) { return lowest(part, part.now, part.nowTurn, up); }

/// The lowest sole of `rig` along `up`, where it stands now or (`clip`) where the animation holds
/// it — its pelvis's height there with no leg found.
inline float solesLowest(const Rig &rig, JPH::Vec3 up, bool clip) {
  float low = 1e9f;
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0) continue;
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    low = std::min(low, clip ? lowest(sole, sole.at, sole.atTurn, up) : lowestNow(sole, up));
  }
  const RagdollPartState &pelvis = rig.parts[rig.reflexes.pelvis];
  return low < 1e8f ? low : (clip ? pelvis.at : pelvis.now).Dot(up);
}
/// The lowest sole of `rig` along `up` where it stands now (`solesLowest`).
inline float feetHeight(const Rig &rig, JPH::Vec3 up) { return solesLowest(rig, up, false); }
/// The rate `rig`'s pendulum falls at as it stands now (`omegaOf`): its centre of mass over its
/// lowest sole along `up`, under its pull — what leads a walk (`leadFor`, `walkCarried`).
inline float omegaNow(const Rig &rig, JPH::Vec3 up) {
  const Reflexes &r = rig.reflexes;
  return omegaOf(r, r.centre.Dot(up) - feetHeight(rig, up), std::max(pullOn(rig), 1e-3f));
}
/// The lowest sole of `rig` along `up` where the animation holds it (`solesLowest`): what its
/// stance's level is counted from (`Reflexes::level`).
inline float clipFeetHeight(const Rig &rig, JPH::Vec3 up) { return solesLowest(rig, up, true); }

/// How high the animation holds `leg`'s ankle over its sole's lowest point, along `up`: where its
/// ground is looked for from.
inline float ankleOver(const Rig &rig, const Leg &leg, JPH::Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return ankleClip(rig, leg).Dot(up) - lowest(sole, sole.at, sole.atTurn, up);
}

/// Plants `leg`, its ankle at `ankle`: its sole's lowest point where the animation holds it under
/// that ankle (`Leg::plantLow`), its aims anchored there at this step (`Leg::anchored`), still on
/// what it stands on (`Leg::slide`).
inline void plant(const Rig &rig, Leg &leg, JPH::Vec3 ankle, JPH::Vec3 up) {
  leg.planted = leg.anchored = true;
  leg.ankle = ankle;
  leg.plantLow = ankle.Dot(up) - ankleOver(rig, leg, up);
  leg.slide = JPH::Vec3::sZero();
}

/// What planted `leg`'s ground asks of `rig`'s step (`Reflexes::afoot`): it moves, or its foot lies
/// on a slope — as far as a foot is laid on one (`slip.slope`; none as made).
inline uint8_t afootOf(const Rig &rig, const Leg &leg) {
  bool laid = !leg.ground.level && leg.foot >= 0 && rig.tuned[TUNE_SLIP_SLOPE] > 0;
  return uint8_t((leg.ground.moves ? AFOOT_RIDES : 0) | (laid ? AFOOT_SLOPE : 0));
}

/// Lets go of `leg`, its ankle at `from`, the body's own centre at `own`: it leaves there from
/// rest, carried with the body — a thrown body's legs are neither held back nor whipped after
/// it —, its aims anchored there at this step (`Leg::anchored`), and comes to hang under it
/// (`Leg::loose`, `Leg::hang`).
inline void letGo(Leg &leg, JPH::Vec3 from, JPH::Vec3 own) {
  leg.planted = false;
  leg.anchored = true;
  leg.loose = from - own;
  leg.hang = 0;
}

/// The ends of `leg`'s sole that stand on the ground, as bits (1 `endA`, 2 `endB`; 0: it does not
/// touch): the sole within `body.touchGap` of the height it was planted at — the animation's, for a
/// leg not planted yet —, and each of its capsule's ends within its radius of the lower one that
/// has ground under it nearer than the sole is thick. A foot swung out over a drop stands on
/// nothing, nor does one the animation holds up; one it holds a little over the ground — a calf
/// that ends at its ankle — stands as it is held, `gap`, where asked, taking how far over it,
/// when less than it held. With no `gap` asked, a planted sole's end on ground proved under it
/// (`Leg::proved`) stands there with no cast; on a floor that moves (`Met::moves`), one still where
/// it was cast for in that floor's own frame stands as it was found, however the floor goes, and
/// one moved on it is cast for. What its ends met anew — proved, or cast for with `gap` asked or
/// as a planted sole's end was looked for anew: moved on, or what stands still changed — is what
/// the sole stands on, each under its own end, one piece under both met once: of that and what it
/// stood on, under its ends not met anew, what holds it best, whatever the order (`meetGround`).
uint32_t standsOn(const Rig &rig, const Leg &leg, JPH::Vec3 up, float *gap = nullptr);
/// Whether ground stands under `leg`'s sole (its shin found): the lower end of its foot, else of its
/// shin, its lowest point under `under` along `up` (none: wherever it is), and what the ragdoll
/// collides with within `body.touchGap` under that point (`castScene`) — cast for only when that low;
/// `ground`, where asked, what it met (`Met`): a bed that gives under a bounce (`ragdollActs.h` law 16).
bool groundUnder(const Rig &rig, const Leg &leg, JPH::Vec3 up, float under = std::numeric_limits<float>::infinity(),
                 Met *ground = nullptr);
/// Whether a sole of `rig` (its shin found) has ground under it (`groundUnder`), its lowest point
/// under `under` along `up`; `gives` asks for ground that gives under it (`Met::gives`): a bed it
/// lands on.
bool soleOnGround(const Rig &rig, JPH::Vec3 up, float under = std::numeric_limits<float>::infinity(), bool gives = false);
/// Adds to `poly` what stands under the rims of `leg`'s sole at the ends `on` (`standsOn`'s bits),
/// no rounding: on narrow ground, a beam (`FeetAsk::narrow`) — its casts made for a body asked to
/// balance on a beam alone, as an end comes to stand somewhere new or what stands still changes
/// (on a floor that moves, at each step it is awake): one standing still casts none.
void rimFootprint(Rig &rig, const Leg &leg, uint32_t on, JPH::Vec3 up, Polygon &poly);
/// Adds to `poly` what of `leg`'s sole stands on the ground at the ends `on` (`standsOn`'s bits):
/// the ends, its rounding no less than the sole's radius; with an act on its feet asked (`feet`)
/// on narrow ground, what stands under their rims instead (`rimFootprint`). No more corners than
/// `poly` holds (`Polygon::MOST`).
inline void footprint(Rig &rig, const Leg &leg, uint32_t on, JPH::Vec3 up, Polygon &poly, bool feet) {
  if (feet && rig.reflexes.acts.feet.narrow) return rimFootprint(rig, leg, on, up, poly);
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  for (int e = 0; e < 2; ++e)
    if ((on & (1u << e)) && poly.n < Polygon::MOST) poly.at[poly.n++] = flat(nowAt(sole, e ? sole.endB : sole.endA), up);
  poly.pad = std::max(poly.pad, sole.radius);
}
/// Whether `rig`'s hands bear on the wall its push by them met (`act('wallPush')`, `Faced::bearing`):
/// a hand or a forearm touching it (`ragdollActsWall.cpp`).
bool handsOnWall(const Rig &rig);
/// Adds to `support` where `rig`'s hands bear on a wall (`handsOnWall`), across `up`: where its
/// hands and forearms touch its face — what holds it there is its arms, as its soles hold it on the
/// ground. Its capture point between its soles and its hands is no catch; the ground's force passes
/// within its soles alone (`pushStance`).
void wallSupport(const Rig &rig, JPH::Vec3 up, Polygon &support);

/// Where the capture point `xi` runs from as `support` stands (`landsAt`), and in `out` how far
/// past its soles' rounding it stands: within them, from itself — they hold it, and it stays —;
/// past them, from their nearest edge — the nearest the ground's force can pass —; no sole down
/// (`touching`), from the centre (`at`); what pushes it steadily (`Pendulum::pushed`) carrying either
/// on. A walk's too: its steps are aimed behind where that point comes to, not where it stands as a
/// foot leaves (`walkBehind`).
JPH::Vec3 runsFrom(const Polygon &support, JPH::Vec3 xi, const Pendulum &at, bool touching, float &out);
/// Whether steps could catch `xi`, `out` past its soles, running from `runs`, before its first is
/// taken: a leg free to step (`stepLeg`), `step.most` not 0, and that point within what the steps
/// its legs take in turn from its first could catch — each leg doing what it can in that step's
/// time (T), the time the leg it leaves the body on bears it (`startStep`): it runs from the soles
/// as e^(ω·t) through what is left of the reaction and through each step, and a step sets its foot
/// past the one it leaves as far as its leg carries it from where it leaves in that time (L), no
/// farther than that other leg stands from its hip, the swing over before the centre takes that hip
/// past it (`bears`), and as far again as the stepping leg reaches from its own (`stepReach`) —,
/// the next leaving from as far behind as this one set its foot past it: caught where its first
/// three steps catch it, or where its second and third gain on it, as every pair after them then
/// does — read from its stumble's second step on: its first is always tried, a person shoved steps
/// whatever comes of it. Its stride read as a step's own reach from its hip alone, a 1.8 m body
/// shoved back at 1.8 m/s gave up with no step tried, where at 1.6 m/s three steps caught it; read
/// before its first step, a test body shoved back at 2 legs a second lost its balance in the frame
/// of the shove, no foot lifted. Past it no stepping answers, and it tries no more; under it, it
/// steps — and may still fall: each step asks it again, and whether the steps before it gained
/// (`startStep`). Drawn along (`Acts::drawn`), it follows. What it stands on is left aside, no cast
/// made. Its leg and its step read from `plans`, made there at this step once.
bool canStep(Rig &rig, JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, float out, StepPlans &plans);
/// Where the capture point, at `xi` now, stands `left` seconds on, as a step in the air comes
/// down: it runs from the point `runs` as e^(ω·t) — a pendulum's law, ξ' = ω·(ξ − p), p the point
/// the ground's force passes through, held at its soles' edge while the step is in the air; no sole
/// down, its centre, which goes on as it goes; `xi` itself where its soles hold it, and it stays.
/// A foot aimed at where that point stands as it leaves comes down short of it — by e^(−ω·T), 0.4
/// of the way for an adult's 0.3 s step — and the step after it too: four steps where a person
/// takes one.
JPH::Vec3 landsAt(JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, float left);
/// Starts a step to catch `xi` where it lands (`landsAt`), as far as the leg reaches, its swing
/// over before the centre takes the other planted leg's hip past where that leg stands on its ankle
/// (`balance.dropLost`) — never quicker than `step.shortest` for it: a person shoved harder steps
/// quicker —, the capture point `out` past its soles, running from `runs` while they both stand;
/// once the leg leaves, the ground's force passes through the sole it leaves the body on alone, and
/// both read that point running from there. Its time and its target go together, as far as its
/// leg's muscles carry its foot from rest, their push all its way (`swingFar`) — the torque its
/// hip gives at most over what the leg turns about it, `muscle.loads`·g·1.5 for an even leg —: a
/// target farther than that takes a longer step, that point forecast for it, as long as the other
/// leg bears it; past that, it lands as far as its leg carries it then, where it is aimed. False
/// when none can: no leg free, no ground before an edge, or its stumble given up — `step.most` steps
/// in a row that did not gain on that point, each read as the next is taken (`Reflexes::lead`), or,
/// from its stumble's second step on, that point past what the steps its legs take in turn from this
/// one could catch, as `canStep` reads it with its foot down that step's time from now —; and when
/// none is taken:
/// one in place (`stepsInPlace`), which holds that point where it stands. `with`, the leg that steps
/// (-1: the one `stepLeg` chooses), its step read from `plans`. Taken, it opens its stance to a
/// closing step anew (`closeStance`), and stands no more on the feet an act threw it off
/// (`Acts::stepped`).
bool startStep(Rig &rig, JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, float out, StepPlans &plans, int with = -1);
/// Whether the step `startStep` would take to catch `xi`, running from `runs` while both soles
/// stand, is one in place: its leg planted, no act asking its own steps of its feet (`FeetAsk`), and
/// its sole covering where it would set its ankle already — within what it stands on from its ankle
/// toward there (`soleReach`). Such a step moves its foot no farther than its sole reaches and gains
/// nothing: none is taken (`startStep` false), and the body holds that point where it stands — no
/// lost balance. Taken, steps of 0 to 2 cm went on for 4 s, its capture point within its feet.
/// `with`, the leg asked (-1: the one `stepLeg` chooses), its step read from `plans`.
bool stepsInPlace(Rig &rig, JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, StepPlans &plans, int with);
/// Moves the step on by `dt`, its target following the capture point `xi` early on, where it lands
/// (`landsAt`, from `runs`) — a closing step's, its place beside the other (`closeStance`) —, no
/// farther than its leg carries its foot in its time: the swinging ankle
/// aimed on its way (`Leg::ankle`), the way its leg's push carries it across up (`swingDone`),
/// lifted from rest by its time and set down by its way — from above, as it comes over where it
/// lands, as fast along up as its way still goes across (`liftAt`); stopped by what stands in its
/// way, by its time too —, a closing step's way over once its ankle comes over where it lands,
/// its aim standing there from then (`wayEnds`); beside the other planted leg, carried round it,
/// out to its own side as far as the legs stand apart there (`roundOther`); landed — its time over
/// and its sole touching where it stands once down, or still in the air as long after as its leg
/// takes to bring its foot where it lands —, the leg planted
/// where its foot came down on the ground — come down on none, let go of (`letGo`), the body on its
/// other foot. The capture point is the body's own as it stands, its swinging leg in it: what moves that
/// leg are its muscles, which move the body's centre none (`applyDrive`).
void swingStep(Rig &rig, JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, float dt);
/// The share of its way across up the swinging ankle of `rig`'s step on its way is asked to have
/// gone (`swingStep`), from 0 as its foot leaves to 1 as its time is over: its leg's push all its
/// way from rest, the square of the share of the time its foot has been carried — the step that
/// answers a catch carries it from half its `step.climb` on (`Swing::Recovery`) —, its foot coming
/// down at that way's peak speed; the step that closes its stance from rest to rest, set down at
/// rest beside the other (`closingWay`). What its leg asks of its pelvis as it goes reads it too
/// (`legDrop`).
float swingDone(const Rig &rig);
/// What of planted `leg`'s sole stands on the ground (`footprint`), into `sole`, its hull — its
/// ankle where none of it reads down at this step.
void soleFootprint(Rig &rig, const Leg &leg, JPH::Vec3 up, Polygon &sole);
/// The middle of what of planted `leg`'s sole stands on the ground (`soleFootprint`, into `sole`):
/// where a weight over that sole alone stands.
JPH::Vec3 soleMiddle(Rig &rig, const Leg &leg, JPH::Vec3 up, Polygon &sole);
/// THE FOOT LEFT BEHIND (law 1): its stumble on — both soles planted, no step on its way, at no
/// edge (`Reflexes::edged`) —, at once, the body still moving onto the foot that caught it, the
/// other — the one that did not take the stumble's last step — is named (`Reflexes::closing`): its
/// capture point is brought onto the middle of the sole that stays (`soleMiddle`) within a world's
/// step, its pressure on the line from that middle through it as far as its soles press it, and
/// held there (`closingOver`, `ragdollBalance.cpp`); what of it its feet cannot press, its trunk
/// takes as in a catch; a catch while it is named is that foot's where it reaches past that point
/// (`chooseLeg`, `closingTakes`), the first of a row anew (`ungainedWith`) — its steps had caught
/// it. Its sole over its place beside the other already, as the pose holds the two
/// apart (turned with the stance, `turn`) — that place within what the sole covers from its ankle
/// toward it (`soleReach`) —, its stance stands as it is. Else it leaves as soon as the sole that
/// stays bears the body alone through its swing — the stance it closes, its foot set at its place
/// beside the other, holding the capture point `xi` as its foot comes down, in a step's time
/// (`step.time`) and no less than its leg's muscles take to carry its foot there from rest to rest
/// (`closingSpan`), at rest as it comes down —, its way leaving from where its ankle stands, no
/// lower than its plant: a foot left on its toes leaves from its ankle up —; till then it
/// stays down — a foot rolled on its toes as its leg lifts its heel, its ankle aimed on over them
/// (`aimOnToes`, `ragdollBalance.cpp`) —, its weight brought over the other: through the swing that
/// point runs from where the
/// sole that stays touches the ground,
/// its ends flat — a capsule touches it under its axis alone, and its rounding bears nothing
/// (`landsAt`) —, and then stands within the rounding of that sole and its own set at its place:
/// no foot lifted while the body tips onto it further than that; nor while that point, as it moves
/// now — read from one step to the next, the ground's force passing where it passes now, ξ − ξ'/ω:
/// what the leg that caught it still does to the body —, would stand past that stance: none read
/// at the step before, it waits a step. The body comes to rest on the sole that stays first, then
/// the other foot comes. What its trunk brings back is no
/// part of that: where that point
/// runs from the sole that stays, the pressure it asks stands past that sole farther still, and its
/// trunk spends its momentum there through the swing (`spend`), the way that point runs — counted
/// again for the stance it closes, it would be counted twice —; where that point stays, it needs
/// none. It goes there, set on the ground (`Swing::Closing`) — before a drop's edge, nowhere —, its
/// target following its place over its first `step.retarget` as the stance turns, never carried
/// toward where that point lands, within its reach and what its leg swings its foot in its time:
/// carried there, a foot left behind came down 4 cm before the one that had caught the body, or
/// 6 cm wide of its place, that point running on past it, and a step went back 0.35 to 0.38 m.
/// That stance is judged again on what is left of its swing: one its
/// foot would come down to with that point past it by more than its trunk then brings back
/// (`held`) and `step.slack` — a catch as its foot came down — makes the step that catch, taken
/// anew from where its foot is aimed (`startStep`), rather than set down beside the other to step
/// out again; refused, it goes on.
/// Closed once its stance stands as the pose holds it (`Reflexes::closed`): one a closing step left
/// wider — its foot short of its place, past its reach — the other foot closes in turn, foot after
/// foot. A sole off the ground names none, and a catch it takes opens the stance anew
/// (`startStep`). A person shoved into a step brings the foot it left behind
/// up beside the other as the foot that caught it takes its weight, and stands straight. Left in
/// its lunge, a 1.8 m body stood for good 0.4 m astride, its pelvis 5 cm low, its trunk bowed
/// 0.24 rad; kept down till its weight stood within half a sole's rounding of the other's, the foot
/// it left behind held its pelvis down as its centre went on over the foot that caught it — shoved
/// toward its front at 1.6 legs a second, a 1.8 m body on feet sank to little more than half its
/// height, that foot 0.6 m back —; brought to its place from within its own sole's length of it, a
/// foot was lifted and set down where it stood. Set down beside the other with its capture point
/// 0.1 m behind both, a body on calves' ends shoved toward its front at a leg a second stepped back
/// and closed again: eight steps, catch and close by turns.
void closeStance(Rig &rig, JPH::Vec3 xi, float held, const Pendulum &at, JPH::Quat turn);
/// The planted foot the body has left behind, both down and none in the air: the one farther back
/// along the way its centre goes across up (`moving`), behind that centre; -1 with none.
int leftBehind(const Rig &rig, const Pendulum &at, JPH::Vec3 moving);
/// THE FOOT ITS KNEES CANNOT KEEP DOWN (law 1): the foot the body has left behind, its centre going
/// `moving` (`leftBehind`), its leg asking the pelvis lower than the knees hold. A leg is no longer
/// than it is: it leaves at once, and leaves as the foot its stumble left behind does
/// (`closeStance`) — named to close the stance, its closing step aimed where that stance, the sole
/// that stays and its own, holds the capture point `xi` as its foot comes down, turned with the
/// stance (`turn`): never a catch from the ground, which a capture point within its soles does not
/// ask; that stance judged again on what is left of its swing, it becomes the catch only where the
/// point would come down past it. An act on its feet asks its own steps (`FeetAsk`): it takes its
/// walk's next (`startStep`, to catch `xi` from `runs`, `out` past its soles, read from `plans`).
/// Whether a step left — none with no foot left behind, none before a drop's edge. Kept down, the
/// pelvis sank for it until its balance was lost by that drop, its trunk upright: shoved back at
/// 1.8 m/s, a 1.8 m body took one 0.8 m step and sat down in the frame its foot landed. Taken as a
/// catch aimed past that point, a body on calves' ends shoved toward its front at a leg a second
/// strode that foot 0.79 m, 0.2 m past its centre, tipped back and fell; on a cooked body shoved
/// aside at 1.6 legs a second, two such catches made five steps over 2.6 s.
bool closeBehind(Rig &rig, JPH::Vec3 xi, JPH::Vec3 runs, const Pendulum &at, float out, JPH::Vec3 moving, JPH::Quat turn,
                 StepPlans &plans);
/// `ankle`, where a step would put `leg`'s, set on the ground under it: as high over what stands
/// within a drop (`teeter.drop`) of it as the animation holds the ankle over its sole, and its
/// sole over the ground it stands on — a step down a kerb lands on the road, one up it on the
/// kerb —; left where it is over none (`found` false). Where a body fills the place a step up
/// would be looked for from — a wall, a table's top —, the ground is looked for from the ankle's
/// own height, and with a body there too the step goes level, to be stopped by it. `ground`, where
/// asked, what it found there (`Met`): what a foot come down there stands on.
JPH::Vec3 onGround(const Rig &rig, const Leg &leg, JPH::Vec3 ankle, JPH::Vec3 up, bool &found, Met *ground = nullptr);

// What stands under its feet (`ragdollGround.cpp`, `ragdollReflexes.h` law 14).
/// What `leg`'s sole stands on from now: `ground` (`Leg::ground`), met under the ends of it
/// `Met::ends` names — on a face not level across `up`, its normal the way out of that body where
/// the sole's whole shape coming down first meets it, the
/// slope the sole rests on: a sweep more —, its grip on it (`Leg::grip`) — its sole's friction as
/// its body has it and the ground's, met as the world meets two bodies; read anew for a piece other
/// than the one it stood on — and the lean it holds there across `up` (`Reflexes::soleHolds`); but
/// where what it stood on, under another of its ends still — those its caller did not read anew
/// (`standsOn`) —, holds it better (`holdsBetter`), that, under those ends alone: a sole set on two
/// faces holds by the better.
void meetGround(const Rig &rig, const Leg &leg, const Met &ground, JPH::Vec3 up);
/// Reads anew what `rig`'s planted soles grip by (`Leg::grip`): a friction changed — the page's on
/// the bodies `changed` (`World::frictionChanged`: a sole on one of them, or a sole one of them),
/// or, with none given, its acts' on its parts (`act('friction')`): every sole.
void regrip(Rig &rig, const std::vector<JPH::BodyID> *changed = nullptr);
/// Forgets what stood under its feet: no catch to answer, no floor ridden, no sole sliding, no
/// footing minded, no landing rising (`Reflexes::afoot` none) — off its feet, or its balance let go
/// of.
void forgetGround(Reflexes &r);
/// Carries each planted sole of `rig` over a step of `dt` with what moves it — its own slide over
/// the ground (`Leg::slide`), a floor that moves under it — and the step on its way with the floor;
/// reads the floor's velocity, each sole's counted by what it bears, and what the body feels of its
/// acceleration (`Reflexes::floorVelocity`, `floorFelt`), and whether each floor under a sole was
/// at rest (`Leg::floorStill`). Asked only of a body that rides, slides or stands on a floor that
/// moves: on still ground that holds its soles, nothing.
void rideGround(Rig &rig, JPH::Vec3 up, float dt);
/// The ground's push `accel` (m/s², across up) on `rig`'s centre, its pressure at `pressure`, as
/// what its planted soles stand on gives it: itself while the ground's force on the body — its
/// weight held up and that push — leans off each gripping sole's ground's normal no further than
/// its grip holds (`Leg::grip`), whole or as it is felt — its weight whole, `slip.felt` of the
/// push (none as made) —, whatever share of it the sole bears, that share leaning as the whole;
/// past it both ways, or sliding still, that sole slides, its share of the whole force by where
/// the pressure stands between two planted ankles — the ground giving the body that friction
/// alone: setting off, less than that force asks along the ground, the leg's push past it
/// throwing the foot the way it pushes; sliding, against its slide until it stops it
/// (`Leg::slide`) — and the body grows wary of its footing (`Reflexes::wary`), calm again over
/// `slip.calm` once none does.
JPH::Vec3 gripGround(Rig &rig, JPH::Vec3 accel, JPH::Vec3 pressure, const Pendulum &at, float dt);
/// A push `rig` gives itself off what it bears on (law 14), over one step: each part it moves given
/// an acceleration of its centre and of its turn as the force and the torque the world integrates
/// over the step — its mass, its turning inertia in the world, times them: no velocity is written
/// (`give`) —, and the opposite of what it gave them in all to the body it pushed against, where it
/// bore on it (`back`): a force through a contact, no couple of its own; only into a body that
/// gives (`Met::gives`, dynamic) — still ground takes it, and nothing is read. One is made for one
/// push: it keeps the world's body interface and step.
class PushOff {
 public:
  explicit PushOff(const Rig &rig);
  /// Gives part `i` its centre's acceleration `accel`, m/s², and its turn's `spin`, rad/s², counted
  /// in `force`: none to a part torn off or moved kinematic. A part asleep wakes as a speed written
  /// would wake it: for a push that moves it over the world's step; awake, it sleeps as Jolt sleeps
  /// it, by how far it moved over its sleep time — the push keeps no part from sleep.
  void give(int i, JPH::Vec3 accel, JPH::Vec3 spin = JPH::Vec3::sZero());
  /// Gives `against`, the body pushed against, `share` of the opposite of `force` at `at`, where it
  /// bore on it, when it gives (`Met::gives`): one asleep bears it still — it wakes as what stands on
  /// it moves.
  void back(const Met &against, JPH::Vec3 at, float share = 1) const;
  /// What it gave its parts in all, N.
  JPH::Vec3 force = JPH::Vec3::sZero();

 private:
  const Rig &rig;
  JPH::BodyInterface &bodies;
  float step;
};
/// Who pushes off the ground (`pushOffGround`): an act on its feet, or its balance's stance.
enum class Pusher : uint8_t { Act, Stance };
/// THE ONE PUSH A BODY GIVES ITSELF OFF THE GROUND (law 14): what `rig`'s legs push against it to
/// move its loaded centre (`Reflexes::loaded`) by `accel`, m/s² — its balance's centre of pressure
/// (`Pusher::Stance`), an act's dodge or run on its feet —, the ground's answer through its planted
/// soles alone: none planted, nothing. One budget a step (`Reflexes::pushed`), the stance's first:
/// with what its legs pushed already at this step, no harder than they push together (`legsMost`:
/// `roll.brake` times its weight under standard gravity as its strength and its weaker planted leg
/// leave it, shared with what it carries — what holds its weight, `pull` m/s², of that same push);
/// an act's across the ground no further than its soles' grip holds it, whatever it feels of it
/// (the lean every gripping sole holds, `Reflexes::holds`, of its weight and what the push lifts —
/// the stance's met by its soles already, `gripGround`), up off the ground its legs' alone.
/// Given to every simulated part but the planted soles and those torn off as a force by its mass
/// (`PushOff`), the acceleration they all get counted in `Reflexes::pushed` for their holds; its
/// opposite — the stance's with the weight its holds carry — pressed into each planted sole's
/// ground that gives (`Met::gives`), by the share that sole bears as `pressure` stands between them
/// (the centre of mass for an act's push), where the sole stands on it: still ground or none that
/// gives, nothing is read.
void pushOffGround(Rig &rig, JPH::Vec3 accel, JPH::Vec3 pressure, JPH::Vec3 up, float pull, Pusher by = Pusher::Act);
/// A blow of `impulse` (N·s, world) on part `struck` of a standing `rig`: low on a planted leg —
/// its shin or its foot —, `slip.sweep` of it (none as made: its leg takes it, its sole stays) is
/// what the ground must hold the sole against over the step it lands in, beside its share of the
/// body's weight — the ground's own friction cone and slide (`gripGround`): past what its grip
/// holds, the sole is thrown off its plant along its ground, its leg's mass moved, and slides on,
/// its friction against it. A sole that bears nothing is its leg's, and stays.
void sweepSole(Rig &rig, int struck, JPH::Vec3 impulse);
/// `to`, where a step of a body wary of its footing (`Reflexes::wary`) would put an ankle, brought
/// within what the grip of the soles it stands on lets a leg lean from the centre of mass — μ·h
/// across, h that centre's height, g/ω² — as far as it is wary.
JPH::Vec3 waryLanding(const Rig &rig, JPH::Vec3 to, const Pendulum &at);
/// `leg`'s planted foot's turn laid on the slope under it, across `up`: its own up as the animation
/// holds the foot turned onto the ground's normal, held within its ankle's own limits on its calf as
/// the stance last aimed it (`withinLimits`).
JPH::Quat fitFoot(const Rig &rig, const Leg &leg, JPH::Vec3 up);
/// Catches the swinging foot of `leg` at this step if what stands in its way holds it back, as far
/// as it is felt (law 14, `trip.felt`; none as made): its step lowered where it was stopped
/// (`Swing::Lowered`), the next answering it. Asked once a swing at most, of a step not yet felt.
void catchSwing(Rig &rig, Leg &leg, const Pendulum &at);
/// Spreads the free arms of a body wary of its footing (`Reflexes::wary`) out from its sides
/// (`slip.arms`) as far as it is wary.
void poseWary(Rig &rig);

}  // namespace trillion
