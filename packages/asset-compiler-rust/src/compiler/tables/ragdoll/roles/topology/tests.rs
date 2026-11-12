use super::*;

/// The bones and the parts of a body, each part on a bone of its own of the same rank: a
/// person's here, a creature's in `animal/tests.rs`.
#[derive(Default)]
pub(super) struct Skeleton {
    pub(super) bones: Vec<Bone>,
    pub(super) parts: Vec<Part>,
}

impl Skeleton {
    /// A part at `origin` under part `parent`, its vertices' mean at its origin: its rank.
    pub(super) fn part(&mut self, origin: [f64; 3], parent: Option<usize>) -> usize {
        use super::super::super::tests::{bone, part};
        let at = self.parts.len();
        self.bones
            .push(bone((at, ""), (parent, origin), Vec::new()));
        self.parts.push(part((at, parent), (Vec::new(), origin)));
        at
    }
}

/// The height of the shoulders.
const SHOULDERS: f64 = 1.45;
/// The parts a standing body makes fourth and fifth: its neck and its head.
const NECK_AND_HEAD: (usize, usize) = (3, 4);

/// A leg standing straight: the joints of its thigh, its calf and its foot.
const LEG: [[f64; 3]; 3] = [[0.1, 0.95, 0.0], [0.1, 0.5, 0.0], [0.1, 0.08, 0.0]];

/// A body standing on its legs through the joints `leg` lists, its arms through those `arm` lists,
/// each part under the one before — the left's, the right mirrored —, the last arm part a hand
/// whose fingertips lie 19 cm on along its forearm, the last leg part a foot whose vertices lie
/// 8 cm forward of its joint, 4 cm over the ground: the body, its left arm's and leg's parts.
fn standing_on(arm: &[[f64; 3]], leg: &[[f64; 3]]) -> (Skeleton, [Vec<usize>; 2]) {
    let mut body = Skeleton::default();
    let pelvis = body.part([0.0, 1.0, 0.0], None);
    let spine = body.part([0.0, 1.2, 0.0], Some(pelvis));
    let chest = body.part([0.0, 1.4, 0.0], Some(spine));
    let neck = body.part([0.0, 1.5, 0.0], Some(chest));
    body.part([0.0, 1.6, 0.0], Some(neck));
    let mut left = [Vec::new(), Vec::new()];
    for side in [1.0, -1.0] {
        let mirrored = |[x, y, z]: [f64; 3]| [side * x, y, z];
        for (limb, (joints, from)) in [(arm, chest), (leg, pelvis)].into_iter().enumerate() {
            let mut above = from;
            for &joint in joints {
                above = body.part(mirrored(joint), Some(above));
                if side > 0.0 {
                    left[limb].push(above);
                }
            }
            let [a, b] = [joints[joints.len() - 2], joints[joints.len() - 1]];
            if limb == 0 {
                let on = 0.19 / length(sub(b, a));
                let tips = std::array::from_fn(|e| b[e] + on * (b[e] - a[e]));
                body.parts[above].points = vec![mirrored(tips)];
            } else {
                body.parts[above].mean = mirrored([b[0], 0.04, b[2] + 0.08]);
            }
        }
    }
    (body, left)
}

/// A body standing as `standing_on` on straight legs, its arms through the joints `arm` lists:
/// the body and its left arm's parts.
fn standing_along(arm: &[[f64; 3]]) -> (Skeleton, Vec<usize>) {
    let (body, [left, _]) = standing_on(arm, &LEG);
    (body, left)
}

/// A body standing as `standing_along`, its arms at the shoulders' height through the joints
/// whose `x` `arm` lists.
fn standing_with(arm: &[f64]) -> (Skeleton, Vec<usize>) {
    let joints: Vec<[f64; 3]> = arm.iter().map(|&x| [x, SHOULDERS, 0.0]).collect();
    standing_along(&joints)
}

/// The roles the tree of `body` gives the parts `at`.
fn roles_of(body: &Skeleton, at: &[usize]) -> Vec<Role> {
    let roles = roles(&body.bones, &body.parts, &RagdollLaws::default());
    at.iter().map(|&k| roles[k]).collect()
}

/// Asserts an arm `arm` of three parts, a run of fingers ending at `tip` and a `thumb` on its
/// last, read as an upper arm, a forearm and three hands.
fn assert_hand_of_fingers(body: &Skeleton, arm: &[usize], tip: usize, thumb: usize) {
    let want = [
        Role::UpperArm,
        Role::LowerArm,
        Role::Hand,
        Role::Hand,
        Role::Hand,
    ];
    assert_eq!(roles_of(body, &[arm[0], arm[1], arm[2], tip, thumb]), want);
}

/// The roles of a neck, a head and a jaw kept under it, holding `counts` vertices each.
fn neck_head_jaw_roles(counts: [usize; 3]) -> Vec<Role> {
    let (mut body, _) = standing_with(&[0.2, 0.48, 0.73]);
    let (neck, head) = NECK_AND_HEAD;
    let jaw = body.part([0.0, 1.62, 0.06], Some(head));
    for (at, count) in [neck, head, jaw].into_iter().zip(counts) {
        body.parts[at].points = vec![body.parts[at].mean; count];
    }
    roles_of(&body, &[neck, head, jaw])
}

#[test]
fn an_arm_is_cut_by_its_segments_lengths_after_its_clavicle() {
    // A clavicle of 15 cm, an upper arm of 28, a forearm of 20 and its twist part of 5 to the
    // wrist: the elbow at the forearm's joint, never on its twist part.
    let (body, arm) = standing_with(&[0.05, 0.2, 0.48, 0.68, 0.73]);
    let want = [
        Role::Other,
        Role::UpperArm,
        Role::LowerArm,
        Role::LowerArm,
        Role::Hand,
    ];
    assert_eq!(roles_of(&body, &arm), want);
}

#[test]
fn a_segment_of_two_parts_counts_once_in_a_standing_body() {
    // A twist part in each upper arm's chain: two upper arms of two parts each, a human body.
    let (body, arm) = standing_with(&[0.05, 0.2, 0.34, 0.48, 0.73]);
    let want = [
        Role::Other,
        Role::UpperArm,
        Role::UpperArm,
        Role::LowerArm,
        Role::Hand,
    ];
    assert_eq!(roles_of(&body, &arm), want);
}

#[test]
fn a_hand_is_where_the_arm_splits_into_fingers_or_turns_to_what_it_holds() {
    // Fingers that outlived the merge, a run of three and a thumb: the hand where they split,
    // every one of them its own, the forearm whole.
    let (mut body, arm) = standing_with(&[0.2, 0.48, 0.73]);
    let finger = body.part([0.8, 1.45, 0.02], Some(arm[2]));
    let finger = body.part([0.84, 1.45, 0.02], Some(finger));
    let tip = body.part([0.87, 1.45, 0.02], Some(finger));
    let thumb = body.part([0.76, 1.45, 0.05], Some(arm[2]));
    assert_hand_of_fingers(&body, &arm, tip, thumb);
    // A sword held across the forearm: the hand where the arm turns, the sword the hand's.
    let (mut body, arm) = standing_with(&[0.2, 0.48, 0.73]);
    let sword = body.part([0.74, 1.45, 0.06], Some(arm[2]));
    let want = [Role::UpperArm, Role::LowerArm, Role::Hand, Role::Hand];
    assert_eq!(roles_of(&body, &[arm[0], arm[1], arm[2], sword]), want);
}

#[test]
fn a_finger_in_line_with_its_hand_is_the_hands() {
    // A mitten's one finger part kept, 9 cm on in line with the hand, its tip 8 cm further: the
    // hand the first part 0.7 of the way to the fingertips, the finger the hand's.
    let (mut body, arm) = standing_with(&[0.2, 0.48, 0.73]);
    let finger = body.part([0.82, SHOULDERS, 0.0], Some(arm[2]));
    body.parts[finger].points = vec![[0.9, SHOULDERS, 0.0]];
    let want = [Role::UpperArm, Role::LowerArm, Role::Hand, Role::Hand];
    assert_eq!(roles_of(&body, &[arm[0], arm[1], arm[2], finger]), want);
}

#[test]
fn an_arm_with_no_clavicle_begins_at_its_shoulder_before_its_twist_part() {
    // An arm whose collar (`lCollar`) is merged into the chest: the shoulder 20 cm off the chest's
    // axis, its twist part 34 — no clavicle, whose joint lies near the axis, however short beside
    // the rest.
    let (body, arm) = standing_with(&[0.2, 0.34, 0.48, 0.73]);
    let want = [Role::UpperArm, Role::UpperArm, Role::LowerArm, Role::Hand];
    assert_eq!(roles_of(&body, &arm), want);
}

#[test]
fn an_elbow_bent_at_rest_is_no_wrist() {
    // The same arm, its forearm bent 60° forward at rest: the turn at the elbow lies short of 0.7
    // of the way along the arm, where a wrist lies.
    let (c, s) = (60f64.to_radians().cos(), 60f64.to_radians().sin());
    let at = |x: f64| [x, SHOULDERS, 0.0];
    let hand = [0.48 + 0.25 * c, SHOULDERS, 0.25 * s];
    let (body, arm) = standing_along(&[at(0.2), at(0.34), at(0.48), hand]);
    let want = [Role::UpperArm, Role::UpperArm, Role::LowerArm, Role::Hand];
    assert_eq!(roles_of(&body, &arm), want);
}

#[test]
fn a_head_is_the_part_over_the_neck_holding_most_of_the_skin_whatever_hangs_under_it() {
    // A neck of 30 vertices, a head of 200 and a jaw of 40 kept under it, the jaw ending the
    // chain of highest parts: the neck, the head, and the jaw the head's.
    let want = [Role::Neck, Role::Head, Role::Head];
    assert_eq!(neck_head_jaw_roles([30, 200, 40]), want);
}

#[test]
fn of_parts_over_the_neck_holding_as_many_vertices_the_nearer_the_chest_is_the_head() {
    // A head of 100 vertices and a jaw kept under it of as many: the head the nearer the neck,
    // the jaw the head's.
    let want = [Role::Neck, Role::Head, Role::Head];
    assert_eq!(neck_head_jaw_roles([30, 100, 100]), want);
}

#[test]
fn a_clavicle_drawn_from_the_sternum_is_a_clavicle_however_far_in_front_it_lies() {
    // A clavicle drawn from the sternum (`DEF-shoulder.L`): 2 cm across the chest's axis and 9 cm
    // in front of it, the shoulder 17 cm across. Across, its joint lies under half as far as the
    // shoulder's: a clavicle, the shoulder's joint the upper arm's.
    let arm = [
        [0.02, 1.47, 0.09],
        [0.17, SHOULDERS, 0.0],
        [0.45, SHOULDERS, 0.0],
        [0.7, SHOULDERS, 0.0],
    ];
    let (body, arm) = standing_along(&arm);
    let want = [Role::Other, Role::UpperArm, Role::LowerArm, Role::Hand];
    assert_eq!(roles_of(&body, &arm), want);
}

#[test]
fn a_hand_is_where_the_arm_splits_into_fingers_however_long_they_are() {
    // A cartoon's arm of 45 cm and a hand of 23 with its fingers kept, a run of three and a thumb:
    // the hand where they split, 0.66 of the way to the last finger's joint — short of 0.7, where
    // a turn at a bent elbow is no wrist, past half the way, where an elbow lies.
    let (mut body, arm) = standing_with(&[0.18, 0.43, 0.63]);
    let finger = body.part([0.75, SHOULDERS, 0.0], Some(arm[2]));
    let finger = body.part([0.81, SHOULDERS, 0.0], Some(finger));
    let tip = body.part([0.86, SHOULDERS, 0.0], Some(finger));
    let thumb = body.part([0.69, SHOULDERS, 0.05], Some(arm[2]));
    assert_hand_of_fingers(&body, &arm, tip, thumb);
}

#[test]
fn a_knee_bent_at_rest_is_no_ankle() {
    // A thigh of 45 cm, its twist part halfway, and a shank of 42 bent 30° back at rest: the
    // turn at the knee lies short of 0.7 of the way along the leg, where an ankle lies; the foot
    // the part past it turned off the vertical.
    let (c, s) = (30f64.to_radians().cos(), 30f64.to_radians().sin());
    let ankle = [0.1, 0.5 - 0.42 * c, -0.42 * s];
    let leg = [[0.1, 0.95, 0.0], [0.1, 0.725, 0.0], [0.1, 0.5, 0.0], ankle];
    let arm = [0.2, 0.48, 0.73].map(|x| [x, SHOULDERS, 0.0]);
    let (body, [_, leg]) = standing_on(&arm, &leg);
    let want = [Role::Thigh, Role::Thigh, Role::Calf, Role::Foot];
    assert_eq!(roles_of(&body, &leg), want);
}

#[test]
fn a_body_stands_as_a_person_while_its_chest_leans_less_than_its_upright_angle() {
    // Its chest, its third part, 0.3 m ahead of its pelvis and 0.2 m over it: a lean of 56°.
    let (mut body, _) = standing_with(&[0.2, 0.48, 0.73]);
    let chest = 2;
    body.bones[chest].origin = [0.0, 1.2, 0.3];
    let chest_at = |upright_angle: f64| {
        let laws = RagdollLaws {
            upright_angle,
            ..Default::default()
        };
        roles(&body.bones, &body.parts, &laws)[chest]
    };
    assert_eq!(chest_at(45.0), Role::Other, "a creature's trunk");
    assert_eq!(chest_at(60.0), Role::Chest);
}

#[test]
fn a_body_its_names_tell_is_a_person_however_its_rest_pose_lies() {
    // Lying on its back, its head 60 cm from its pelvis along the ground, each part named.
    let mut body = Skeleton::default();
    let mut named = |origin: [f64; 3], parent: Option<usize>, role: Role, side: i8| {
        let at = body.part(origin, parent);
        (body.parts[at].role, body.parts[at].side) = (role, side);
        at
    };
    let pelvis = named([0.0, 0.1, 0.0], None, Role::Pelvis, 0);
    let chest = named([0.0, 0.1, 0.4], Some(pelvis), Role::Chest, 0);
    named([0.0, 0.1, 0.6], Some(chest), Role::Head, 0);
    for side in [-1, 1] {
        let x = -0.2 * f64::from(side);
        named([x, 0.1, 0.4], Some(chest), Role::UpperArm, side);
        named([x / 2.0, 0.1, 0.0], Some(pelvis), Role::Thigh, side);
    }
    let given: Vec<Role> = body.parts.iter().map(|part| part.role).collect();
    let settings = crate::compiler::args::RagdollSettings::default();
    let (_, made) = super::super::assign(&body.bones, body.parts, &settings);
    assert_eq!(made.roles, given, "its names, never the tree's");
}
