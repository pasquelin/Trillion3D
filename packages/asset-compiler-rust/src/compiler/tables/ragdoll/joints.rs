//! The swing-twist joint holding a part to its parent part, in the part's bone frame at rest: at
//! the bone's origin; twisting along the bone — toward its child's joint; at a chain's end toward
//! its vertices' mean, the bone's direction as its skin gives it, Unreal twisting about the bone's
//! own axis (`SnapTransformsToDefault`), which a glTF bone's frame does not give; for a part
//! holding no vertex, along its capsule's axis —; its plane axis the axis it bends about,
//! `twist × facing` (a knee's and a hip's the body's left, an elbow's in a T-pose the up), the
//! body's left where the bone points along the facing (a foot). Its limits by role, in degrees
//! here, written in radians: twist within ±`twist`, the swing `plane` about the plane axis and
//! `normal` about the third.
//!
//! | Role | twist | plane | normal | From |
//! | - | - | - | - | - |
//! | spine, chest | 10 | 20 | 15 | Jolt's human ragdoll (5, 10, 10), widened to a spine's bend |
//! | neck | 30 | 30 | 30 | Unreal's mannequin's neck, about 30° |
//! | head | 30 | 30 | 20 | what is left of a neck's range (45° bend, 70° turn, 45° tilt) |
//! | upper arm | 45 | 80 | 80 | Unreal's default twist (45°), a shoulder's wide cone |
//! | lower arm | 5 | 70 | 0 | an elbow's hinge of 0 to 140°, its twist locked |
//! | hand | 10 | 40 | 25 | a wrist's 70° bend, 20 to 30° sideways |
//! | thigh | 20 | 60 | 40 | a hip's 120° flexion and 30° extension, 45° abduction |
//! | calf | 5 | 70 | 0 | a knee's hinge of 0 to 140°, its twist locked |
//! | foot | 10 | 35 | 20 | an ankle's 20° up and 50° down, 20° in and out |
//! | other | 15 | 30 | 30 | a moderate joint (a tail, a clavicle) |
//!
//! A cone is centred on the rest pose: the contract carries no offset of its centre, so a hinge of
//! 0 to 140° is a cone of ±70° about the straight limb until it does.
use super::names::Role;
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{dot, scale, sub};

/// Twist, plane and normal limits of each role, in degrees, in the order of `Role`.
const LIMITS: [[f64; 3]; 12] = [
    [0.0, 0.0, 0.0],
    [10.0, 20.0, 15.0],
    [10.0, 20.0, 15.0],
    [30.0, 30.0, 30.0],
    [30.0, 30.0, 20.0],
    [45.0, 80.0, 80.0],
    [5.0, 70.0, 0.0],
    [10.0, 40.0, 25.0],
    [20.0, 60.0, 40.0],
    [5.0, 70.0, 0.0],
    [10.0, 35.0, 20.0],
    [15.0, 30.0, 30.0],
];
/// How long, below which `twist × facing` is too short to name the axis a part bends about.
const ACROSS: f64 = 0.3;

/// A joint's frame and limits, in the part's bone frame, angles in radians.
pub(super) struct Joint {
    pub twist: [f64; 3],
    pub plane: [f64; 3],
    pub twist_limit: f64,
    pub plane_cone: f64,
    pub normal_cone: f64,
}

/// The joint of a part of role `role` whose bone points along `twist` (unit), the body facing
/// `facing` and its left `left`, both in the bone's frame. The root's limits are zero: no joint
/// holds it.
pub(super) fn joint(
    role: Role,
    root: bool,
    twist: [f64; 3],
    (facing, left): ([f64; 3], [f64; 3]),
) -> Joint {
    let bends = cross(twist, facing);
    let plane = match dot(bends, bends).sqrt() >= ACROSS {
        true => unit(bends),
        false => unit(sub(left, scale(twist, dot(left, twist)))),
    };
    let plane = plane.unwrap_or_else(|| trillion3d_math::vector::vec3::frame_across(twist));
    let [twist_limit, plane_cone, normal_cone] = match root {
        true => [0.0; 3],
        false => LIMITS[role as usize].map(f64::to_radians),
    };
    Joint {
        twist,
        plane,
        twist_limit,
        plane_cone,
        normal_cone,
    }
}
