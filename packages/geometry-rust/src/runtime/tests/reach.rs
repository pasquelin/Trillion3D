//! A run-time cut of a skin says how far its deformation moves it as the compiler says it of a
//! compiled primitive (`Reach`): every vertex its pages decode lies in the ball of each joint that
//! moves it, where the balls of its rest positions miss some, or in the box of those no joint
//! moves; each target's radius is its largest displacement.
use super::*;
use crate::testing::outside_balls;
use trillion3d_page_codec::cut::reach::{joint_balls, Balls};
use trillion3d_page_codec::encode::deformation::MorphTarget;

/// A displaced grid of `n × n` quads, each vertex moved by a joint of its own at full weight — a
/// joint's rest ball is its vertex alone, so any vertex drawn off it shows — and lifted along z by
/// one morph target, a thousandth of a metre a rank.
fn skinned(n: usize) -> (Vec<f32>, Vec<u32>, Deformation) {
    let (positions, indices) = grid(n);
    let vertices = positions.len() / 3;
    let joints = (0..vertices as u32).flat_map(|v| [v, 0, 0, 0]);
    let weights = (0..vertices).flat_map(|_| [1.0, 0.0, 0.0, 0.0]);
    let lift = (0..vertices).flat_map(|v| [0.0, 0.0, v as f32 * 0.001]);
    let deformation = Deformation {
        skin: Some((joints.collect(), weights.collect())),
        influences: 4,
        targets: vec![MorphTarget {
            position: lift.collect(),
            normal: None,
        }],
        soft_source: None,
    };
    (positions, indices, deformation)
}

/// The cut of a skinned surface, its levels asked for, in the order of its own.
fn skinned_cut(positions: &[f32], indices: &[u32], deformation: &Deformation) -> Cut {
    let drawn = Drawn {
        indices,
        positions,
        attributes: &[],
        deformation,
        ordered: false,
        levels: true,
    };
    cut(&drawn).expect("cut")
}

// Behaviour: a skinned surface's cut keeps one level, its pages on the grid its clusters call for:
// a vertex decodes off its rest position, out of the ball its rest positions give its joint, and in
// the ball the cut measures; its target's radius is the largest lift. A static surface's cut has no
// reach.
#[test]
fn a_skinned_cut_bounds_every_decoded_vertex_by_the_balls_of_its_joints() {
    let (positions, indices, deformation) = skinned(12);
    let cut = skinned_cut(&positions, &indices, &deformation);
    let pages = || cut.pages.iter().map(|page| &page.page.bytes[..]);
    let (joints, weights) = deformation.skin.as_ref().expect("a skin");
    let vertices = 0..(positions.len() / 3) as u32;
    let rows = (&joints[..], &weights[..], deformation.influences);
    let rest = joint_balls(&positions, vertices, |v| v as usize, rows);
    assert!(
        outside_balls(pages(), &rest) > 0,
        "a vertex the grid moved off its ball"
    );
    assert_eq!(outside_balls(pages(), &cut.reach.balls), 0);
    assert_eq!(cut.reach.balls.still, None, "every vertex weighs a joint");
    let most = (positions.len() / 3 - 1) as f32 * 0.001;
    assert_eq!(cut.reach.targets, [f64::from(most)]);
    let fixed = grid_cut(12, true, false).reach;
    assert!(fixed.balls == Balls::default() && fixed.targets.is_empty());
}

// Behaviour: the blend leaves a vertex whose weights total zero where it lies, in no joint's ball:
// the cut's box of such vertices holds each where its page decodes it.
#[test]
fn a_skinned_cut_bounds_every_vertex_no_weight_moves_by_its_still_box() {
    let (positions, indices, mut deformation) = skinned(12);
    let (_, weights) = deformation.skin.as_mut().expect("a skin");
    for row in weights.chunks_mut(4).step_by(5) {
        row[0] = 0.0;
    }
    let cut = skinned_cut(&positions, &indices, &deformation);
    let pages = || cut.pages.iter().map(|page| &page.page.bytes[..]);
    let joints = Balls {
        joints: cut.reach.balls.joints.clone(),
        still: None,
    };
    assert!(outside_balls(pages(), &joints) > 0, "a vertex in no ball");
    assert_eq!(outside_balls(pages(), &cut.reach.balls), 0);
}
