//! The numbers the ragdoll's fit reads a body by (`ragdollAbi.ts` says what each means), each a
//! setting of the job's `ragdoll` beside the seven it is named by, its default the law's own value:
//! a job naming none fits the ragdoll it always fitted. Read with those, from the same map, each
//! within its range, a list of numbers each number within it; a body they make none of — a segment
//! weighing nothing, a joint's least past its most — refused by the setting's name.
use super::super::name_match::present;
use super::super::reader::{number, whole};
use crate::compiler::tables::ragdoll::abi::*;
use crate::compiler::validate::OPTIONS;
use crate::Result;
use serde_json::{Map, Value};

/// The numbers of the fit's laws: the capsules', the masses', the joints' ranges, the reading of a
/// person's and a creature's tree, the merge's retry. Angles in degrees, lengths in metres.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct RagdollLaws {
    /// How far the vertices' principal axis may lie from the bone for the capsule to follow it.
    pub bone_snap: f64,
    /// The share of the vertices a capsule's extent along its axis covers from each end, and its
    /// section across it.
    pub axial_percentile: f64,
    /// The share of the vertices within a capsule's radius its length holds.
    pub length_percentile: f64,
    /// The share of a foot's vertices above the point its capsule rests on.
    pub sole_percentile: f64,
    /// The narrowest capsule.
    pub min_radius: f64,
    /// A part holding no vertex's sphere, a share of its narrowest child's radius.
    pub empty_radius: f64,
    /// The height the job's `mass` is the mass of.
    pub reference_height: f64,
    /// The volume, in cubic metres, of a body of the job's `mass` at a human's density.
    pub human_volume: f64,
    /// Each human segment's share of the mass: trunk, head and neck, upper arm, forearm, hand,
    /// thigh, shank, foot.
    pub mass_shares: [f64; 8],
    /// Each role's and creature hinge's range of motion: the bend, the side turn and the twist,
    /// each least then most.
    pub spine_limits: [f64; 6],
    pub neck_limits: [f64; 6],
    pub upper_arm_limits: [f64; 6],
    pub lower_arm_limits: [f64; 6],
    pub hand_limits: [f64; 6],
    pub thigh_limits: [f64; 6],
    pub calf_limits: [f64; 6],
    pub foot_limits: [f64; 6],
    pub other_limits: [f64; 6],
    pub tail_limits: [f64; 6],
    pub wing_root_limits: [f64; 6],
    pub wing_middle_limits: [f64; 6],
    pub wing_lower_limits: [f64; 6],
    pub fore_leg_root_limits: [f64; 6],
    pub fore_leg_middle_limits: [f64; 6],
    pub fore_leg_lower_limits: [f64; 6],
    pub hind_leg_root_limits: [f64; 6],
    pub hind_leg_middle_limits: [f64; 6],
    pub hind_leg_lower_limits: [f64; 6],
    /// The neck's share of the cervical bend, side turn and twist, the head's the rest.
    pub neck_share: [f64; 3],
    /// The shoulder's cone fixed in the trunk: raised, forward, up, across, round
    /// (`anatomy::Cone`).
    pub shoulder_cone: [f64; 5],
    /// How far inside its limits a rest pose is held.
    pub rest_margin: f64,
    /// How far off the middle an unsided part stays unsided, a share of the skeleton's size: a rig
    /// drawn in centimetres, a child's or a giant's sides as an adult's does.
    pub middle_share: f64,
    /// The shortest bone whose direction leads a capsule and a twist, a share of the skeleton's
    /// size, whatever its scale.
    pub shortest_bone_share: f64,
    /// The share of the hip-to-ankle length the thigh takes.
    pub thigh_share: f64,
    /// The share of the shoulder-to-wrist length the upper arm takes.
    pub upper_arm_share: f64,
    /// The angle off the vertical past which a leg's part is its foot.
    pub foot_turn: f64,
    /// The turn along an arm at which a part is its hand.
    pub hand_turn: f64,
    /// The least share of the way along a limb a foot's or a hand's joint lies at.
    pub end_reach: f64,
    /// The least share of the way along an arm a hand splitting into fingers lies at.
    pub split_reach: f64,
    /// The most share of the upper arm's reach across the chest a clavicle's joint lies at.
    pub clavicle_midline: f64,
    /// The most share of the rest of the arm a clavicle is long.
    pub clavicle_length: f64,
    /// How near the ground a creature's leg reaches, a share of its pelvis's height.
    pub grounded_share: f64,
    /// How far a creature's leg drops at least, a share of how far it reaches across.
    pub leg_drop: f64,
    /// The most chains on the ground at a meeting for its two lowest to be legs.
    pub ground_chains: u32,
    /// How far a creature's limb's joint turns at rest to be bent.
    pub bent_angle: f64,
    /// The bone size the merge is tried again at when no bone is large enough.
    pub retry_bone_size: f64,
    /// The least sine of the angle between a part's twist axis and the way it bends for the two to
    /// name the axis it bends about; under it, the body's left across its twist axis.
    pub bend_across: f64,
    /// The least ratio of a hand's width to its thickness across its bone for its vertices to tell
    /// its palm.
    pub palm_flatness: f64,
    /// The most a chest leans off the vertical over the pelvis for a body to stand as a person.
    pub upright_angle: f64,
}

impl Default for RagdollLaws {
    fn default() -> Self {
        Self {
            bone_snap: DEFAULT_RAGDOLL_BONE_SNAP,
            axial_percentile: DEFAULT_RAGDOLL_AXIAL_PERCENTILE,
            length_percentile: DEFAULT_RAGDOLL_LENGTH_PERCENTILE,
            sole_percentile: DEFAULT_RAGDOLL_SOLE_PERCENTILE,
            min_radius: DEFAULT_RAGDOLL_MIN_RADIUS,
            empty_radius: DEFAULT_RAGDOLL_EMPTY_RADIUS,
            reference_height: DEFAULT_RAGDOLL_REFERENCE_HEIGHT,
            human_volume: DEFAULT_RAGDOLL_HUMAN_VOLUME,
            mass_shares: DEFAULT_RAGDOLL_MASS_SHARES,
            spine_limits: DEFAULT_RAGDOLL_SPINE_LIMITS,
            neck_limits: DEFAULT_RAGDOLL_NECK_LIMITS,
            upper_arm_limits: DEFAULT_RAGDOLL_UPPER_ARM_LIMITS,
            lower_arm_limits: DEFAULT_RAGDOLL_LOWER_ARM_LIMITS,
            hand_limits: DEFAULT_RAGDOLL_HAND_LIMITS,
            thigh_limits: DEFAULT_RAGDOLL_THIGH_LIMITS,
            calf_limits: DEFAULT_RAGDOLL_CALF_LIMITS,
            foot_limits: DEFAULT_RAGDOLL_FOOT_LIMITS,
            other_limits: DEFAULT_RAGDOLL_OTHER_LIMITS,
            tail_limits: DEFAULT_RAGDOLL_TAIL_LIMITS,
            wing_root_limits: DEFAULT_RAGDOLL_WING_ROOT_LIMITS,
            wing_middle_limits: DEFAULT_RAGDOLL_WING_MIDDLE_LIMITS,
            wing_lower_limits: DEFAULT_RAGDOLL_WING_LOWER_LIMITS,
            fore_leg_root_limits: DEFAULT_RAGDOLL_FORE_LEG_ROOT_LIMITS,
            fore_leg_middle_limits: DEFAULT_RAGDOLL_FORE_LEG_MIDDLE_LIMITS,
            fore_leg_lower_limits: DEFAULT_RAGDOLL_FORE_LEG_LOWER_LIMITS,
            hind_leg_root_limits: DEFAULT_RAGDOLL_HIND_LEG_ROOT_LIMITS,
            hind_leg_middle_limits: DEFAULT_RAGDOLL_HIND_LEG_MIDDLE_LIMITS,
            hind_leg_lower_limits: DEFAULT_RAGDOLL_HIND_LEG_LOWER_LIMITS,
            neck_share: DEFAULT_RAGDOLL_NECK_SHARE,
            shoulder_cone: DEFAULT_RAGDOLL_SHOULDER_CONE,
            rest_margin: DEFAULT_RAGDOLL_REST_MARGIN,
            middle_share: DEFAULT_RAGDOLL_MIDDLE_SHARE,
            shortest_bone_share: DEFAULT_RAGDOLL_SHORTEST_BONE_SHARE,
            thigh_share: DEFAULT_RAGDOLL_THIGH_SHARE,
            upper_arm_share: DEFAULT_RAGDOLL_UPPER_ARM_SHARE,
            foot_turn: DEFAULT_RAGDOLL_FOOT_TURN,
            hand_turn: DEFAULT_RAGDOLL_HAND_TURN,
            end_reach: DEFAULT_RAGDOLL_END_REACH,
            split_reach: DEFAULT_RAGDOLL_SPLIT_REACH,
            clavicle_midline: DEFAULT_RAGDOLL_CLAVICLE_MIDLINE,
            clavicle_length: DEFAULT_RAGDOLL_CLAVICLE_LENGTH,
            grounded_share: DEFAULT_RAGDOLL_GROUNDED_SHARE,
            leg_drop: DEFAULT_RAGDOLL_LEG_DROP,
            ground_chains: DEFAULT_RAGDOLL_GROUND_CHAINS,
            bent_angle: DEFAULT_RAGDOLL_BENT_ANGLE,
            retry_bone_size: DEFAULT_RAGDOLL_RETRY_BONE_SIZE,
            bend_across: DEFAULT_RAGDOLL_BEND_ACROSS,
            palm_flatness: DEFAULT_RAGDOLL_PALM_FLATNESS,
            upright_angle: DEFAULT_RAGDOLL_UPRIGHT_ANGLE,
        }
    }
}

/// The list setting `key` of `map`, each of its numbers within `range`, as many as `into` holds,
/// left as it is where the map holds none.
fn numbers(
    map: &Map<String, Value>,
    key: &str,
    range: (f64, f64),
    into: &mut [f64],
) -> Result<()> {
    let Some(value) = present(map.get(key)) else {
        return Ok(());
    };
    let (count, (low, high)) = (into.len(), range);
    let takes = format!("an array of {count} numbers, each from {low} to {high}");
    let items = (value.as_array())
        .filter(|items| items.len() == count)
        .ok_or_else(|| OPTIONS.bad(format!("{key} must be {takes}, got {value}")))?;
    for (slot, item) in into.iter_mut().zip(items) {
        *slot = OPTIONS.bounded(item, key, range, &takes)?;
    }
    Ok(())
}

/// The range of motion `key` of `map` as `numbers` reads it, each least — the bend's, the side
/// turn's, the twist's — at most its most.
fn limits(
    map: &Map<String, Value>,
    key: &str,
    range: (f64, f64),
    into: &mut [f64; 6],
) -> Result<()> {
    numbers(map, key, range, into)?;
    match into.chunks(2).all(|pair| pair[0] <= pair[1]) {
        true => Ok(()),
        false => Err(OPTIONS.bad(format!(
            "{key} must hold each least at most its most, got {into:?}"
        ))),
    }
}

impl RagdollLaws {
    /// The laws `map` names, each within its range, the others kept.
    pub(super) fn read(&mut self, map: &Map<String, Value>) -> Result<()> {
        let laws = self;
        read! { number, map, laws {
            bone_snap: RAGDOLL_BONE_SNAP_SETTING, RAGDOLL_BONE_SNAP_RANGE;
            axial_percentile: RAGDOLL_AXIAL_PERCENTILE_SETTING, RAGDOLL_AXIAL_PERCENTILE_RANGE;
            length_percentile: RAGDOLL_LENGTH_PERCENTILE_SETTING, RAGDOLL_LENGTH_PERCENTILE_RANGE;
            sole_percentile: RAGDOLL_SOLE_PERCENTILE_SETTING, RAGDOLL_SOLE_PERCENTILE_RANGE;
            min_radius: RAGDOLL_MIN_RADIUS_SETTING, RAGDOLL_MIN_RADIUS_RANGE;
            empty_radius: RAGDOLL_EMPTY_RADIUS_SETTING, RAGDOLL_EMPTY_RADIUS_RANGE;
            reference_height: RAGDOLL_REFERENCE_HEIGHT_SETTING, RAGDOLL_REFERENCE_HEIGHT_RANGE;
            human_volume: RAGDOLL_HUMAN_VOLUME_SETTING, RAGDOLL_HUMAN_VOLUME_RANGE;
            rest_margin: RAGDOLL_REST_MARGIN_SETTING, RAGDOLL_REST_MARGIN_RANGE;
            middle_share: RAGDOLL_MIDDLE_SHARE_SETTING, RAGDOLL_MIDDLE_SHARE_RANGE;
            shortest_bone_share:
                RAGDOLL_SHORTEST_BONE_SHARE_SETTING, RAGDOLL_SHORTEST_BONE_SHARE_RANGE;
            thigh_share: RAGDOLL_THIGH_SHARE_SETTING, RAGDOLL_THIGH_SHARE_RANGE;
            upper_arm_share: RAGDOLL_UPPER_ARM_SHARE_SETTING, RAGDOLL_UPPER_ARM_SHARE_RANGE;
            foot_turn: RAGDOLL_FOOT_TURN_SETTING, RAGDOLL_FOOT_TURN_RANGE;
            hand_turn: RAGDOLL_HAND_TURN_SETTING, RAGDOLL_HAND_TURN_RANGE;
            end_reach: RAGDOLL_END_REACH_SETTING, RAGDOLL_END_REACH_RANGE;
            split_reach: RAGDOLL_SPLIT_REACH_SETTING, RAGDOLL_SPLIT_REACH_RANGE;
            clavicle_midline: RAGDOLL_CLAVICLE_MIDLINE_SETTING, RAGDOLL_CLAVICLE_MIDLINE_RANGE;
            clavicle_length: RAGDOLL_CLAVICLE_LENGTH_SETTING, RAGDOLL_CLAVICLE_LENGTH_RANGE;
            grounded_share: RAGDOLL_GROUNDED_SHARE_SETTING, RAGDOLL_GROUNDED_SHARE_RANGE;
            leg_drop: RAGDOLL_LEG_DROP_SETTING, RAGDOLL_LEG_DROP_RANGE;
            bent_angle: RAGDOLL_BENT_ANGLE_SETTING, RAGDOLL_BENT_ANGLE_RANGE;
            retry_bone_size: RAGDOLL_RETRY_BONE_SIZE_SETTING, RAGDOLL_RETRY_BONE_SIZE_RANGE;
            bend_across: RAGDOLL_BEND_ACROSS_SETTING, RAGDOLL_BEND_ACROSS_RANGE;
            palm_flatness: RAGDOLL_PALM_FLATNESS_SETTING, RAGDOLL_PALM_FLATNESS_RANGE;
            upright_angle: RAGDOLL_UPRIGHT_ANGLE_SETTING, RAGDOLL_UPRIGHT_ANGLE_RANGE;
        }}
        read! { numbers, map, laws {
            mass_shares: RAGDOLL_MASS_SHARES_SETTING, RAGDOLL_MASS_SHARES_RANGE;
            neck_share: RAGDOLL_NECK_SHARE_SETTING, RAGDOLL_NECK_SHARE_RANGE;
            shoulder_cone: RAGDOLL_SHOULDER_CONE_SETTING, RAGDOLL_SHOULDER_CONE_RANGE;
        }}
        read! { limits, map, laws {
            spine_limits: RAGDOLL_SPINE_LIMITS_SETTING, RAGDOLL_SPINE_LIMITS_RANGE;
            neck_limits: RAGDOLL_NECK_LIMITS_SETTING, RAGDOLL_NECK_LIMITS_RANGE;
            upper_arm_limits: RAGDOLL_UPPER_ARM_LIMITS_SETTING, RAGDOLL_UPPER_ARM_LIMITS_RANGE;
            lower_arm_limits: RAGDOLL_LOWER_ARM_LIMITS_SETTING, RAGDOLL_LOWER_ARM_LIMITS_RANGE;
            hand_limits: RAGDOLL_HAND_LIMITS_SETTING, RAGDOLL_HAND_LIMITS_RANGE;
            thigh_limits: RAGDOLL_THIGH_LIMITS_SETTING, RAGDOLL_THIGH_LIMITS_RANGE;
            calf_limits: RAGDOLL_CALF_LIMITS_SETTING, RAGDOLL_CALF_LIMITS_RANGE;
            foot_limits: RAGDOLL_FOOT_LIMITS_SETTING, RAGDOLL_FOOT_LIMITS_RANGE;
            other_limits: RAGDOLL_OTHER_LIMITS_SETTING, RAGDOLL_OTHER_LIMITS_RANGE;
            tail_limits: RAGDOLL_TAIL_LIMITS_SETTING, RAGDOLL_TAIL_LIMITS_RANGE;
            wing_root_limits: RAGDOLL_WING_ROOT_LIMITS_SETTING, RAGDOLL_WING_ROOT_LIMITS_RANGE;
            wing_middle_limits:
                RAGDOLL_WING_MIDDLE_LIMITS_SETTING, RAGDOLL_WING_MIDDLE_LIMITS_RANGE;
            wing_lower_limits: RAGDOLL_WING_LOWER_LIMITS_SETTING, RAGDOLL_WING_LOWER_LIMITS_RANGE;
            fore_leg_root_limits:
                RAGDOLL_FORE_LEG_ROOT_LIMITS_SETTING, RAGDOLL_FORE_LEG_ROOT_LIMITS_RANGE;
            fore_leg_middle_limits:
                RAGDOLL_FORE_LEG_MIDDLE_LIMITS_SETTING, RAGDOLL_FORE_LEG_MIDDLE_LIMITS_RANGE;
            fore_leg_lower_limits:
                RAGDOLL_FORE_LEG_LOWER_LIMITS_SETTING, RAGDOLL_FORE_LEG_LOWER_LIMITS_RANGE;
            hind_leg_root_limits:
                RAGDOLL_HIND_LEG_ROOT_LIMITS_SETTING, RAGDOLL_HIND_LEG_ROOT_LIMITS_RANGE;
            hind_leg_middle_limits:
                RAGDOLL_HIND_LEG_MIDDLE_LIMITS_SETTING, RAGDOLL_HIND_LEG_MIDDLE_LIMITS_RANGE;
            hind_leg_lower_limits:
                RAGDOLL_HIND_LEG_LOWER_LIMITS_SETTING, RAGDOLL_HIND_LEG_LOWER_LIMITS_RANGE;
        }}
        read! { whole, map, laws {
            ground_chains: RAGDOLL_GROUND_CHAINS_SETTING, RAGDOLL_GROUND_CHAINS_RANGE;
        }}
        // A segment of no mass makes parts of none, which no body holds (`RagdollAsset`).
        match laws.mass_shares.iter().all(|&share| share > 0.0) {
            true => Ok(()),
            false => Err(OPTIONS.bad(format!(
                "{RAGDOLL_MASS_SHARES_SETTING} must each be above 0, got {:?}",
                laws.mass_shares
            ))),
        }
    }
}
