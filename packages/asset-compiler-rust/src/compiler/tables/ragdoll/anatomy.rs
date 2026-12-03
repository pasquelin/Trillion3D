//! A human joint's range of motion, by role, about the body's own axes and from the joint's
//! anatomical neutral — standing straight, arms along the body —, never from the rest pose a model
//! is drawn in: a T-pose, an A-pose or a model drawn with its knees bent get the same limits
//! (`joints.rs` places them). In degrees, each bound a setting of the job (`<role>Limits`,
//! `neckShare`, `shoulderCone`, `RagdollLaws`) whose default is the clinical normal range: the
//! American Academy of Orthopaedic Surgeons' (AAOS, *Joint Motion: Method of Measuring and
//! Recording*, 1965; Greene and Heckman, *The Clinical Measurement of Joint Motion*, 1994) and
//! Kapandji's (*The Physiology of the Joints*, 6th ed.).
//!
//! | Role | Neutral | Bend toward | Bend (min, max) | Side (min, max) | Twist (min, max) |
//! | - | - | - | - | - | - |
//! | spine, chest | rest | front | extension 25, flexion 80 | 35 each way | 45 each way |
//! | neck, head | rest | front | extension 60, flexion 50 | 45 each way | 80 each way |
//! | upper arm | down | front | extension 50, flexion 180 | adduction 45, abduction 180 | external 90, internal 70 |
//! | lower arm | along | front | 3 past straight, flexion 145 | 5 each way | pronation, supination 80 |
//! | hand | along | palm | 75 each way | 25 each way | 5 each way |
//! | thigh | down | front | extension 30, flexion 120 | adduction 30, abduction 45 | 40 each way |
//! | calf | along | back | 3 past straight, flexion 140 | 5 each way | 10 each way |
//! | foot | carried | up | plantarflexion 50, dorsiflexion 20 | abduction 10, adduction 20 | eversion 15, inversion 35 |
//! | pelvis (not the root), other | rest | front | 30 each way | 30 each way | 15 each way |
//!
//! A creature's limbs (`Role::Tail`, `Wing`, `ForeLeg`, `HindLeg`), a wing's and a leg's by the
//! hinge each part's joint is along it, as its geometry tells (`hinges.rs`); any other part of
//! one — a scapula, a paw, a toe, a dewclaw — as an `other` part:
//!
//! | Role, hinge | Neutral | Bend toward | Bend (min, max) | Side (min, max) | Twist (min, max) |
//! | - | - | - | - | - | - |
//! | tail, each | rest | up | 30 each way | 30 each way | 10 each way |
//! | wing root (shoulder) | rest | up | down 60, up 80 | 45 each way | 40 each way |
//! | wing middle (elbow) | along | front | 1 past straight, 150 | 5 each way | 10 each way |
//! | wing lower (wrist) | along | back | 1 past straight, 150 | 5 each way | 5 each way |
//! | foreleg root (shoulder) | down | front | back 60, forward 50 | adduction 10, abduction 30 | 20 each way |
//! | foreleg middle (elbow) | along | front | 10 short of straight, 145 | 5 each way | 20 each way |
//! | foreleg lower (carpus) | along | back | extension 15, flexion 145 | 10 each way | 5 each way |
//! | hindleg root (hip) | down | front | back 50, forward 70 | adduction 15, abduction 40 | 20 each way |
//! | hindleg middle (stifle) | along | back | 10 short of straight, 140 | 5 each way | 10 each way |
//! | hindleg lower (hock) | along | front | 10 short of straight, 140 | 5 each way | 10 each way |
//!
//! - A quadruped's legs as a Labrador's move (Jaegger, Marcellin-Little and Levine, *Am. J. Vet.
//!   Res.* 63, 2002, the joint's inner angle at its least and its most): shoulder 57° to 165°,
//!   elbow 36° to 165°, carpus 32° to 196°, hip 50° to 162°, stifle 42° to 162°, tarsus 39° to
//!   164° — a stifle and a hock never straight, a carpus past it; the shoulder's and the hip's
//!   arcs shared about the leg hanging straight down, more forward at the hip. A bird's legs are
//!   hind legs: its hidden knee bends back, its ankle — the joint seen bending "backward" —
//!   forward.
//! - A wing folds flat at its elbow, its forearm forward along its arm, and at its wrist, its hand
//!   back along its forearm, hinges in the wing's plane; its shoulder flaps and sweeps. A tail
//!   bends some 30° at each joint it is given, any way: a chain of cones that hangs and whips.
//!
//! - Thoracolumbar spine (AAOS): flexion 80, extension 25 (20 to 30), lateral bending 35,
//!   rotation 45; shared by the body's spine and chest parts, each its share (`joints.rs`).
//! - Cervical spine (AAOS, Kapandji): flexion 50 (45 to 50), extension 60, lateral bending 45,
//!   rotation 80; shared by the neck and the head (`neckShare`: half the bend and the twist, 0.6
//!   of the side turn the neck's), the whole to whichever holds the other folded in.
//! - Shoulder, the clavicle folded into the chest so the girdle moves with it (AAOS): flexion 180,
//!   extension 50 (AAOS 60, 50 kept for an arm that also rolls the scapula), abduction 180,
//!   adduction across the body 45, horizontal abduction 45 and adduction 130, internal rotation
//!   70 and external 90 measured with the arm held out to its side. Its flexion and abduction
//!   each span more than a half turn: no cone about its box's middle holds them and leaves the
//!   arm swung straight back out, so its swing is a cone fixed in the trunk (`shoulderCone`), its
//!   twist counted from the arm held out to its side, however it rests (`joints.rs`).
//! - Elbow (AAOS 0 to 150, Kapandji 145): flexion 145; forearm pronation 80, supination 80 (AAOS),
//!   the elbow's twist. Wrist (AAOS): flexion 80 and extension 70, radial deviation 20 and ulnar
//!   30, kept as the even 75 and 25, the palm's side and the thumb's not told by the skin.
//! - Hip (AAOS): flexion 120, extension 30, abduction 45, adduction 30, rotation 45 internal and
//!   external, 40 kept (Kapandji: internal 30 to 40). Knee: flexion 140 (Kapandji; AAOS 135),
//!   its rotation 10, nil straight and 30 to 40 bent (Kapandji). Ankle (AAOS): dorsiflexion 20,
//!   plantarflexion 50; the subtalar joint's inversion 35 and eversion 15 its twist; the
//!   forefoot's adduction 20 and abduction 10 its side.
//! - An elbow's or a knee's 5° sideways is its varus-valgus play (Markolf et al. 1976 for the
//!   knee, Morrey and An 1983 for the elbow), about its own rest set (a carrying angle, a knee's
//!   valgus): a straight hinge 3° past straight at most, so a straight rest pose lies inside.
//!
//! Signs: a bend turns the part toward `toward` (flexion; a knee's flexion turns the shank back,
//! an ankle's dorsiflexion the toes up); a side turn moves it outward (abduction, on both sides);
//! a twist turns `inward`'s face — the front, a foot's sole — toward the body's middle (internal
//! rotation, inversion).
use super::names::Role;
use super::roles::UP;
use crate::compiler::args::RagdollLaws;

/// Where a joint's neutral stands, its parent part held at rest.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Neutral {
    /// As at rest: the trunk, the neck and the head stand upright at rest.
    Rest,
    /// Straight down: an arm hanging, a leg standing.
    Down,
    /// Along its parent part, unbent, its sideways set kept as at rest: a straight elbow, knee or
    /// wrist.
    Along,
    /// Its rest turned as its parent part is turned from straight down: a foot flat under its
    /// shank.
    Carried,
}

/// The direction a bend turns a part toward, in the body.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Toward {
    Front,
    Back,
    Up,
    /// The palm, as the hand's vertices give it (`joints.rs`).
    Palm,
}

/// Which of its limb's three hinges a creature's wing's or leg's part's joint is (`hinges.rs`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Hinge {
    /// A hip, a shoulder.
    Root,
    /// A stifle, an elbow.
    Middle,
    /// A hock, a carpus, a wrist.
    Lower,
}

/// The face a positive twist turns toward the body's middle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Inward {
    Front,
    Sole,
}

/// A joint's range of motion: its neutral, the bend toward `toward`, the side turn outward and the
/// twist of `inward`'s face toward the middle, each from its least (negative: extension,
/// adduction, external rotation) to its most, degrees.
#[derive(Clone, Copy, Debug)]
pub(super) struct Range {
    pub neutral: Neutral,
    pub toward: Toward,
    pub bend: [f64; 2],
    pub side: [f64; 2],
    pub twist: [f64; 2],
    pub inward: Inward,
}

/// A swing cone fixed in the trunk, degrees: its middle the part raised `raised` from hanging
/// straight down, in the plane turned `forward` from the body's side toward its front; an ellipse
/// of the half angle `up` toward overhead and toward hanging, `across` across the body and behind
/// it; where the contract's half turn leaves it no room whole, a circle of the half angle `round`.
#[derive(Clone, Copy, Debug)]
pub(super) struct Cone {
    pub raised: f64,
    pub forward: f64,
    pub up: f64,
    pub across: f64,
    pub round: f64,
}

/// The shoulder's swing cone fixed in the trunk, from `shoulderCone` (`raised`, `forward`, `up`,
/// `across`, `round`). Its default about the arm raised 70° in a plane 40° forward of the frontal
/// plane — the scapular plane (30 to 45° forward) and the glenohumeral joint's resting position (55
/// to 70° of abduction, Magee's *Orthopedic Physical Assessment*) —: 120° toward overhead (110°
/// from its middle) and toward hanging (70°), 95° across, so that at the shoulder's height the arm
/// swings back to 55° behind the frontal plane (AAOS horizontal abduction 45) and across the chest
/// to 45° past forward (AAOS horizontal adduction 130), and draws back to 54° (AAOS extension 50 to
/// 60); straight back, back and up, and straight across out of it. Nothing else stops an arm swung
/// past it: Jolt lets an upper arm through its chest, their contact left out. An arm resting
/// within some 13° of hanging lies along the ellipse's long axis, more than a half turn from its
/// far end: it gets the circle of 117° every way, which holds it overhead (110°), forward (53°),
/// out (44°) and drawn back 50° (104°), and leaves it 70° of extension, 79° of horizontal
/// abduction and 159° of horizontal adduction.
fn shoulder(laws: &RagdollLaws) -> Cone {
    let [raised, forward, up, across, round] = laws.shoulder_cone;
    Cone {
        raised,
        forward,
        up,
        across,
        round,
    }
}

/// The swing cone fixed in the trunk of a part of role `role`: the shoulder's; none for any other,
/// whose swing is its range's box, each of its spans under a half turn (`joints.rs`).
pub(super) fn trunk_cone(role: Role, laws: &RagdollLaws) -> Option<Cone> {
    (role == Role::UpperArm).then(|| shoulder(laws))
}

/// The range of a part of role `role` by the laws `laws`, `hinge` the hinge its joint is along a
/// creature's wing or leg (`hinges.rs`), none for any other part of one: its neutral, its bend's
/// way and its twist's face the role's, its bounds the role's `<role>Limits`.
pub(super) fn range(role: Role, hinge: Option<Hinge>, laws: &RagdollLaws) -> Range {
    use {Hinge::*, Neutral::*, Toward::*};
    let (front, sole) = (Inward::Front, Inward::Sole);
    let r = |neutral, toward, [b0, b1, s0, s1, t0, t1]: [f64; 6], inward| Range {
        neutral,
        toward,
        bend: [b0, b1],
        side: [s0, s1],
        twist: [t0, t1],
        inward,
    };
    let other = r(Rest, Front, laws.other_limits, front);
    match role {
        Role::Spine | Role::Chest => r(Rest, Front, laws.spine_limits, front),
        Role::Neck | Role::Head => r(Rest, Front, laws.neck_limits, front),
        Role::UpperArm => r(Down, Front, laws.upper_arm_limits, front),
        Role::LowerArm => r(Along, Front, laws.lower_arm_limits, front),
        Role::Hand => r(Along, Palm, laws.hand_limits, front),
        Role::Thigh => r(Down, Front, laws.thigh_limits, front),
        Role::Calf => r(Along, Back, laws.calf_limits, front),
        Role::Foot => r(Carried, Up, laws.foot_limits, sole),
        Role::Pelvis | Role::Other => other,
        // A creature's limbs: the tail's every part alike, a wing's and a leg's by its hinge, any
        // other part of one as an `other` part.
        Role::Tail => r(Rest, Up, laws.tail_limits, front),
        Role::Wing => match hinge {
            Some(Root) => r(Rest, Up, laws.wing_root_limits, front),
            Some(Middle) => r(Along, Front, laws.wing_middle_limits, front),
            Some(Lower) => r(Along, Back, laws.wing_lower_limits, front),
            None => other,
        },
        Role::ForeLeg => match hinge {
            Some(Root) => r(Down, Front, laws.fore_leg_root_limits, front),
            Some(Middle) => r(Along, Front, laws.fore_leg_middle_limits, front),
            Some(Lower) => r(Along, Back, laws.fore_leg_lower_limits, front),
            None => other,
        },
        Role::HindLeg => match hinge {
            Some(Root) => r(Down, Front, laws.hind_leg_root_limits, front),
            Some(Middle) => r(Along, Back, laws.hind_leg_middle_limits, front),
            Some(Lower) => r(Along, Front, laws.hind_leg_lower_limits, front),
            None => other,
        },
    }
}

impl Toward {
    /// The way a bend toward it turns a part, in the model: the body's `facing`, its back, the up,
    /// or the hand's `palm` (the facing where its vertices tell none).
    pub(super) fn way(self, facing: [f64; 3], palm: Option<[f64; 3]>) -> [f64; 3] {
        match self {
            Toward::Front => facing,
            Toward::Back => facing.map(|e| -e),
            Toward::Up => UP,
            Toward::Palm => palm.unwrap_or(facing),
        }
    }
}
