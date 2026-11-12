//! A humanoid 1.82 m tall, standing in a T-pose facing `+Z`, skinned to the skeleton a rig names
//! its way: namespaced names (`mixamorig:LeftForeArm`, under an armature scaled to centimetres),
//! Unreal's mannequin (`lowerarm_l`, its twist and IK bones, its two neck bones, each bone's `x`
//! along it), or names that say nothing: plain names (`Bone.007`, on the namespaced rig's tree),
//! or numbered joints (`joint12`) on the mannequin's tree, its twist bones carrying the next
//! segment. Each segment of the body is a tube of rings weighted to its bone, its first ring shared
//! with the parent bone; fingers, a thumb, eyes and toes are tubes of their own.

/// The rigs the humanoid is named and built by.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Rig {
    Namespaced,
    Mannequin,
    Plain,
    /// The mannequin's bones numbered, each twist bone carrying its limb's next segment — the
    /// forearm under the upper arm's, the calf under the thigh's —, as `lShldrTwist` carries
    /// `lForearmBend` (`build.rs`).
    Numbered,
}

/// A bone: its key, its parent's, where it stands (the left one; `_r` mirrors it), and its
/// namespaced rig's and mannequin names, `""` where the rig has none.
type Joint = (
    &'static str,
    &'static str,
    [f64; 3],
    &'static str,
    &'static str,
);

const JOINTS: [Joint; 27] = [
    ("root", "", [0.0, 0.0, 0.0], "", "root"),
    ("pelvis", "root", [0.0, 1.0, 0.0], "Hips", "pelvis"),
    ("spine1", "pelvis", [0.0, 1.1, 0.0], "Spine", "spine_01"),
    ("spine2", "spine1", [0.0, 1.25, 0.0], "Spine1", "spine_02"),
    ("spine3", "spine2", [0.0, 1.4, 0.0], "Spine2", "spine_03"),
    ("neck", "spine3", [0.0, 1.5, 0.0], "Neck", "neck_01"),
    ("neck2", "neck", [0.0, 1.55, 0.0], "", "neck_02"),
    ("head", "neck2", [0.0, 1.6, 0.0], "Head", "head"),
    ("headtop", "head", [0.0, 1.82, 0.0], "HeadTop_End", ""),
    ("eye_l", "head", [0.03, 1.7, 0.08], "LeftEye", ""),
    (
        "clavicle_l",
        "spine3",
        [0.04, 1.48, 0.0],
        "LeftShoulder",
        "clavicle_l",
    ),
    (
        "upperarm_l",
        "clavicle_l",
        [0.18, 1.48, 0.0],
        "LeftArm",
        "upperarm_l",
    ),
    (
        "twistarm_l",
        "upperarm_l",
        [0.32, 1.48, 0.0],
        "",
        "upperarm_twist_01_l",
    ),
    (
        "lowerarm_l",
        "upperarm_l",
        [0.46, 1.48, 0.0],
        "LeftForeArm",
        "lowerarm_l",
    ),
    (
        "hand_l",
        "lowerarm_l",
        [0.72, 1.48, 0.0],
        "LeftHand",
        "hand_l",
    ),
    (
        "index1_l",
        "hand_l",
        [0.81, 1.48, 0.02],
        "LeftHandIndex1",
        "index_01_l",
    ),
    (
        "index2_l",
        "index1_l",
        [0.845, 1.48, 0.02],
        "LeftHandIndex2",
        "index_02_l",
    ),
    (
        "index3_l",
        "index2_l",
        [0.87, 1.48, 0.02],
        "LeftHandIndex3",
        "index_03_l",
    ),
    (
        "thumb1_l",
        "hand_l",
        [0.75, 1.48, 0.045],
        "LeftHandThumb1",
        "thumb_01_l",
    ),
    (
        "thumb2_l",
        "thumb1_l",
        [0.78, 1.48, 0.07],
        "LeftHandThumb2",
        "thumb_02_l",
    ),
    (
        "thigh_l",
        "pelvis",
        [0.1, 0.95, 0.0],
        "LeftUpLeg",
        "thigh_l",
    ),
    (
        "twistleg_l",
        "thigh_l",
        [0.1, 0.75, 0.0],
        "",
        "thigh_twist_01_l",
    ),
    ("calf_l", "thigh_l", [0.1, 0.52, 0.0], "LeftLeg", "calf_l"),
    ("foot_l", "calf_l", [0.1, 0.08, 0.0], "LeftFoot", "foot_l"),
    (
        "toe_l",
        "foot_l",
        [0.1, 0.04, 0.13],
        "LeftToeBase",
        "ball_l",
    ),
    ("ikroot", "root", [0.0, 0.0, 0.0], "", "ik_foot_root"),
    ("ikfoot_l", "ikroot", [0.1, 0.08, 0.0], "", "ik_foot_l"),
];

/// A tube of the body: the bone its vertices weigh on, its two ends and its two radii.
type Segment = (&'static str, [f64; 3], [f64; 3], [f64; 2]);

const SEGMENTS: [Segment; 22] = [
    ("pelvis", [0.0, 0.88, 0.0], [0.0, 1.05, 0.0], [0.16, 0.11]),
    ("spine1", [0.0, 1.05, 0.0], [0.0, 1.18, 0.0], [0.15, 0.10]),
    ("spine2", [0.0, 1.18, 0.0], [0.0, 1.32, 0.0], [0.16, 0.11]),
    ("spine3", [0.0, 1.32, 0.0], [0.0, 1.46, 0.0], [0.17, 0.11]),
    (
        "clavicle_l",
        [0.05, 1.48, 0.0],
        [0.17, 1.48, 0.0],
        [0.05, 0.05],
    ),
    ("neck", [0.0, 1.46, 0.0], [0.0, 1.55, 0.0], [0.055, 0.055]),
    ("neck2", [0.0, 1.55, 0.0], [0.0, 1.6, 0.0], [0.055, 0.055]),
    ("head", [0.0, 1.6, 0.01], [0.0, 1.82, 0.01], [0.09, 0.1]),
    (
        "eye_l",
        [0.03, 1.7, 0.09],
        [0.03, 1.7, 0.11],
        [0.012, 0.012],
    ),
    (
        "upperarm_l",
        [0.18, 1.48, 0.0],
        [0.32, 1.48, 0.0],
        [0.05, 0.05],
    ),
    (
        "twistarm_l",
        [0.32, 1.48, 0.0],
        [0.46, 1.48, 0.0],
        [0.045, 0.045],
    ),
    (
        "lowerarm_l",
        [0.46, 1.48, 0.0],
        [0.72, 1.48, 0.0],
        [0.04, 0.04],
    ),
    (
        "hand_l",
        [0.72, 1.48, 0.0],
        [0.81, 1.48, 0.0],
        [0.045, 0.015],
    ),
    (
        "index1_l",
        [0.81, 1.48, 0.02],
        [0.845, 1.48, 0.02],
        [0.009, 0.009],
    ),
    (
        "index2_l",
        [0.845, 1.48, 0.02],
        [0.87, 1.48, 0.02],
        [0.008, 0.008],
    ),
    (
        "index3_l",
        [0.87, 1.48, 0.02],
        [0.89, 1.48, 0.02],
        [0.007, 0.007],
    ),
    (
        "thumb1_l",
        [0.75, 1.48, 0.045],
        [0.78, 1.48, 0.07],
        [0.01, 0.01],
    ),
    ("thigh_l", [0.1, 0.95, 0.0], [0.1, 0.75, 0.0], [0.08, 0.08]),
    (
        "twistleg_l",
        [0.1, 0.75, 0.0],
        [0.1, 0.52, 0.0],
        [0.07, 0.07],
    ),
    ("calf_l", [0.1, 0.52, 0.0], [0.1, 0.08, 0.0], [0.055, 0.055]),
    (
        "foot_l",
        [0.1, 0.04, -0.05],
        [0.1, 0.04, 0.13],
        [0.045, 0.04],
    ),
    ("toe_l", [0.1, 0.03, 0.13], [0.1, 0.03, 0.2], [0.045, 0.025]),
];

/// A bone of the humanoid: its key, its parent's, where it stands, its namespaced rig's and
/// mannequin names (`""` where the rig has none).
pub(super) struct Bone {
    pub key: String,
    pub parent: String,
    pub at: [f64; 3],
    namespaced: String,
    mannequin: String,
}

/// `key` on the right: `_l` turned `_r`.
fn right(key: &str) -> String {
    key.strip_suffix("_l")
        .map_or_else(|| key.to_string(), |k| format!("{k}_r"))
}

/// Every bone of the humanoid, parents first: the middle and left ones, then the right twins,
/// mirrored across `x = 0`.
pub(super) fn bones() -> Vec<Bone> {
    let bone = |&(key, parent, at, namespaced, mannequin): &Joint, twin: bool| Bone {
        key: if twin { right(key) } else { key.into() },
        parent: if twin { right(parent) } else { parent.into() },
        at: if twin { [-at[0], at[1], at[2]] } else { at },
        namespaced: if twin {
            namespaced.replace("Left", "Right")
        } else {
            namespaced.into()
        },
        mannequin: if twin {
            right(mannequin)
        } else {
            mannequin.into()
        },
    };
    let left = JOINTS.iter().map(|j| bone(j, false));
    let twins = (JOINTS.iter().filter(|j| j.0.ends_with("_l"))).map(|j| bone(j, true));
    left.chain(twins).collect()
}

/// A tube as the body lays it out: its bone's key, its ends and its radii.
pub(super) type Tube = (String, [f64; 3], [f64; 3], [f64; 2]);

/// Every tube of the body, its right twins mirrored.
pub(super) fn segments() -> Vec<Tube> {
    let mirror = |p: [f64; 3]| [-p[0], p[1], p[2]];
    let left = (SEGMENTS.iter()).map(|&(key, a, b, r)| (key.to_string(), a, b, r));
    let twins = (SEGMENTS.iter().filter(|s| s.0.ends_with("_l")))
        .map(|&(key, a, b, r)| (right(key), mirror(a), mirror(b), r));
    left.chain(twins).collect()
}

impl Bone {
    /// The name rig `rig` gives it, the `rank`-th bone of its rig; none where the rig has no such
    /// bone.
    pub(super) fn name(&self, rig: Rig, rank: usize) -> Option<String> {
        let namespaced = !self.namespaced.is_empty();
        match rig {
            Rig::Namespaced => namespaced.then(|| format!("mixamorig:{}", self.namespaced)),
            Rig::Mannequin => (!self.mannequin.is_empty()).then(|| self.mannequin.clone()),
            Rig::Numbered => (!self.mannequin.is_empty()).then(|| format!("joint{rank}")),
            Rig::Plain => namespaced.then(|| match rank {
                0 => "Bone".to_string(),
                _ => format!("Bone.{rank:03}"),
            }),
        }
    }
}
