//! What a bone's name says of it: a role in a body and a side, or a bone that gives its vertices
//! to its parent (a finger, a toe, an eye, the jaw, a clavicle, a helper). The name is cut into
//! words — at separators, at a lower case letter followed by a capital, at a capital followed by
//! a lower case letter after capitals, between letters and digits —, after the namespace and the
//! FBX path a file puts before a colon or a bar (`mixamorig:LeftArm`, `Armature|Hips`); the words
//! naming a side (`l`, `left`, `r`, `right`) are taken out, as are those of a rig's prefix
//! (`DEF`, `Bip01`, `CC_Base`, `J_Bip`) and the numbers, and the rest, joined, is matched. It
//! reads `LeftForeArm`, `LeftUpLeg` and `LeftLeg`, Unreal's mannequin (`upperarm_l`,
//! `calf_twist_01_l`, `ball_l`), `forearm.L` and `DEF-shin.R`, `CC_Base_L_Upperarm`,
//! `J_Bip_L_LowerLeg`, `Bip01 L Forearm`, `lShldrBend` and `lThighTwist`.

/// What a part is in a body: the contract's roles (`RagdollRole`), in its order, so a role's rank
/// is its name's in `abi::RAGDOLL_ROLES`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Role {
    Pelvis,
    Spine,
    Chest,
    Neck,
    Head,
    UpperArm,
    LowerArm,
    Hand,
    Thigh,
    Calf,
    Foot,
    /// A creature's (`roles/topology/animal.rs`): a tail's, a wing's, a front and a hind leg's
    /// parts, each limb a chain of parts of its role from the body out.
    Tail,
    Wing,
    ForeLeg,
    HindLeg,
    Other,
}

impl Role {
    /// Its name in the contract.
    pub(super) fn name(self) -> &'static str {
        super::abi::RAGDOLL_ROLES[self as usize]
    }

    /// Whether a body has one of it a side: a part named as its parent part joins it (a twist
    /// bone, a second neck bone). Spine bones stay apart, each a part, as do a creature's limbs'.
    pub(super) fn single(self) -> bool {
        !matches!(
            self,
            Role::Spine
                | Role::Chest
                | Role::Tail
                | Role::Wing
                | Role::ForeLeg
                | Role::HindLeg
                | Role::Other
        )
    }

    /// Whether a bone below one named so gives its vertices to it: a skull takes its eyes, jaw,
    /// visor and hair, a hand its fingers and what it holds, a foot its toes.
    pub(super) fn extremity(self) -> bool {
        matches!(self, Role::Head | Role::Hand | Role::Foot)
    }

    /// Whether it lies on the body's middle, sided 0.
    pub(super) fn central(self) -> bool {
        matches!(
            self,
            Role::Pelvis | Role::Spine | Role::Chest | Role::Neck | Role::Head | Role::Tail
        )
    }

    /// Whether it is a creature's wing or leg: a limb of three hinges (`hinges.rs`), of one side
    /// whole.
    pub(super) fn hinged(self) -> bool {
        matches!(self, Role::Wing | Role::ForeLeg | Role::HindLeg)
    }
}

/// What a name says a bone is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Kind {
    /// It gives its vertices to its parent and makes no part.
    Fold,
    /// A role.
    Part(Role),
    /// A leg alone: the calf under a thigh or a calf (`LeftLeg`, `LeftLegRoll`), the thigh
    /// elsewhere.
    Leg,
    /// A hip: the pelvis unsided, the thigh sided.
    Hip,
}

/// A bone's name, read: what it is and its side, -1 left, 1 right, 0 none named.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Named {
    pub kind: Kind,
    pub side: i8,
}

/// Words of a rig's prefix, which say nothing of the bone.
const PREFIXES: [&str; 13] = [
    "def",
    "org",
    "bip",
    "cc",
    "base",
    "j",
    "c",
    "b",
    "bn",
    "jnt",
    "joint",
    "bone",
    "mixamorig",
];
/// Words that make a bone give its vertices to its parent.
const FOLD_WORDS: [&str; 29] = [
    "index", "middle", "ring", "little", "digit", "palm", "toe", "toes", "ball", "eye", "eyes",
    "lid", "jaw", "lip", "lips", "ear", "nose", "hair", "end", "nub", "tip", "ik", "pole",
    "target", "ctrl", "control", "mch", "slot", "prop",
];
/// Parts of a joined name that make a bone give its vertices to its parent.
const FOLD_PARTS: [&str; 18] = [
    "finger",
    "thumb",
    "pinky",
    "carpal",
    "clavicle",
    "collar",
    "shoulder",
    "scapula",
    "breast",
    "tongue",
    "teeth",
    "tooth",
    "brow",
    "cheek",
    "helper",
    "corrective",
    "weapon",
    "socket",
];
/// Words naming a creature's limb, on any body, matched whole before any part of a joined name:
/// a `Wing_L` or a `tail_03` is one, a swing, a ponytail or a coattail stays what the rest of its
/// name says.
const LIMB_WORDS: [(&str, Role); 4] = [
    ("tail", Role::Tail),
    ("tails", Role::Tail),
    ("wing", Role::Wing),
    ("wings", Role::Wing),
];
/// Parts of a joined name and the role each names, matched in this order: an armature is no arm.
const ROLE_PARTS: [(&str, Kind); 35] = [
    ("armature", Kind::Part(Role::Other)),
    ("forearm", Kind::Part(Role::LowerArm)),
    ("lowerarm", Kind::Part(Role::LowerArm)),
    ("elbow", Kind::Part(Role::LowerArm)),
    ("upperarm", Kind::Part(Role::UpperArm)),
    ("uparm", Kind::Part(Role::UpperArm)),
    ("shldr", Kind::Part(Role::UpperArm)),
    ("humerus", Kind::Part(Role::UpperArm)),
    ("hand", Kind::Part(Role::Hand)),
    ("wrist", Kind::Part(Role::Hand)),
    ("thigh", Kind::Part(Role::Thigh)),
    ("upleg", Kind::Part(Role::Thigh)),
    ("upperleg", Kind::Part(Role::Thigh)),
    ("femur", Kind::Part(Role::Thigh)),
    ("calf", Kind::Part(Role::Calf)),
    ("shin", Kind::Part(Role::Calf)),
    ("lowerleg", Kind::Part(Role::Calf)),
    ("knee", Kind::Part(Role::Calf)),
    ("tibia", Kind::Part(Role::Calf)),
    ("foot", Kind::Part(Role::Foot)),
    ("ankle", Kind::Part(Role::Foot)),
    ("arm", Kind::Part(Role::UpperArm)),
    ("leg", Kind::Leg),
    ("pelvis", Kind::Part(Role::Pelvis)),
    ("hips", Kind::Part(Role::Pelvis)),
    ("hip", Kind::Hip),
    ("neck", Kind::Part(Role::Neck)),
    ("head", Kind::Part(Role::Head)),
    ("skull", Kind::Part(Role::Head)),
    ("chest", Kind::Part(Role::Chest)),
    ("thorax", Kind::Part(Role::Chest)),
    ("spine", Kind::Part(Role::Spine)),
    ("waist", Kind::Part(Role::Spine)),
    ("abdomen", Kind::Part(Role::Spine)),
    ("torso", Kind::Part(Role::Spine)),
];

/// The words of `name`, lower case, after its namespace.
fn words(name: &str) -> Vec<String> {
    let name = name.rsplit([':', '|']).next().unwrap_or(name);
    let chars: Vec<char> = name.chars().collect();
    let mut words = Vec::new();
    let mut word = String::new();
    for (k, &c) in chars.iter().enumerate() {
        if !c.is_alphanumeric() {
            words.push(std::mem::take(&mut word));
            continue;
        }
        let before = k.checked_sub(1).map(|b| chars[b]);
        let after = chars.get(k + 1).copied();
        let cut = before.is_some_and(|b| {
            (b.is_lowercase() && c.is_uppercase())
                || (b.is_uppercase() && c.is_uppercase() && after.is_some_and(char::is_lowercase))
                || (b.is_ascii_digit() != c.is_ascii_digit() && b.is_alphanumeric())
        });
        if cut {
            words.push(std::mem::take(&mut word));
        }
        word.extend(c.to_lowercase());
    }
    words.push(word);
    words.retain(|word| !word.is_empty());
    words
}

/// The side a word names, 0 for none.
fn side_of(word: &str) -> i8 {
    match word {
        "l" | "left" | "lft" => -1,
        "r" | "right" | "rt" => 1,
        _ => 0,
    }
}

/// What the name `name` says once its side is taken out: its words but those naming a side, joined
/// — the name its twin on the other side bears (`thigh_twist_01_l`, `thigh_twist_01_r`: `thigh
/// twist 01`), numbers kept, so the fore and hind legs of a creature are told apart.
pub(super) fn unsided(name: &str) -> String {
    let mut words = words(name);
    words.retain(|word| side_of(word) == 0);
    words.join(" ")
}

/// What the bone named `name` is, and its side.
pub(super) fn read(name: &str) -> Named {
    let words = words(name);
    let side = words
        .iter()
        .map(|w| side_of(w))
        .find(|&s| s != 0)
        .unwrap_or(0);
    let kept: Vec<&str> = (words.iter().map(String::as_str))
        .filter(|w| side_of(w) == 0 && !PREFIXES.contains(w))
        .filter(|w| !w.chars().all(|c| c.is_ascii_digit()))
        .collect();
    let joined = kept.concat();
    let folds = kept.iter().any(|w| FOLD_WORDS.contains(w))
        || FOLD_PARTS.iter().any(|part| joined.contains(part));
    let limb = LIMB_WORDS.iter().find(|(word, _)| kept.contains(word));
    let role = limb.map(|&(_, role)| Kind::Part(role)).or_else(|| {
        let part = ROLE_PARTS.iter().find(|(part, _)| joined.contains(part));
        part.map(|&(_, kind)| kind)
    });
    let kind = match role {
        _ if folds => Kind::Fold,
        // A pelvis half (`DEF-pelvis.L`) gives its vertices to the hips above it.
        Some(Kind::Part(Role::Pelvis)) if side != 0 => Kind::Fold,
        Some(kind) => kind,
        // A twist or roll bone no limb's name names follows its parent.
        None if kept.iter().any(|w| ["twist", "roll"].contains(w)) => Kind::Fold,
        None => Kind::Part(Role::Other),
    };
    Named { kind, side }
}

/// The role a part named `named` plays under a part of role `parent`.
pub(super) fn role_in(named: Named, parent: Option<Role>) -> Role {
    match named.kind {
        Kind::Part(role) => role,
        Kind::Leg if matches!(parent, Some(Role::Thigh | Role::Calf)) => Role::Calf,
        Kind::Leg => Role::Thigh,
        Kind::Hip if named.side != 0 => Role::Thigh,
        Kind::Hip => Role::Pelvis,
        Kind::Fold => Role::Other,
    }
}

#[cfg(test)]
mod tests;
