use super::*;

/// What `name` reads as: its kind and its side.
fn named(name: &str) -> (Kind, i8) {
    let Named { kind, side } = read(name);
    (kind, side)
}

const L: i8 = -1;
const R: i8 = 1;
const PART: fn(Role) -> Kind = Kind::Part;

#[test]
fn a_name_is_cut_into_words_after_its_namespace() {
    assert_eq!(words("mixamorig:LeftForeArm"), ["left", "fore", "arm"]);
    assert_eq!(
        words("Armature|DEF-upper_arm.L"),
        ["def", "upper", "arm", "l"]
    );
    assert_eq!(
        words("Bip01 L UpperArm"),
        ["bip", "01", "l", "upper", "arm"]
    );
    assert_eq!(words("IKFootRoot"), ["ik", "foot", "root"]);
    assert_eq!(words("lShldrBend"), ["l", "shldr", "bend"]);
    assert_eq!(words("thigh_twist_01_l"), ["thigh", "twist", "01", "l"]);
}

#[test]
fn namespaced_names_give_their_roles_and_sides() {
    for (name, kind, side) in [
        ("mixamorig:Hips", PART(Role::Pelvis), 0),
        ("mixamorig:Spine2", PART(Role::Spine), 0),
        ("mixamorig:Neck", PART(Role::Neck), 0),
        ("mixamorig:Head", PART(Role::Head), 0),
        ("mixamorig:HeadTop_End", Kind::Fold, 0),
        ("mixamorig:LeftShoulder", Kind::Fold, L),
        ("mixamorig:LeftArm", PART(Role::UpperArm), L),
        ("mixamorig:RightForeArm", PART(Role::LowerArm), R),
        ("mixamorig:LeftHand", PART(Role::Hand), L),
        ("mixamorig:LeftHandIndex1", Kind::Fold, L),
        ("mixamorig:RightUpLeg", PART(Role::Thigh), R),
        ("mixamorig:RightLeg", Kind::Leg, R),
        ("mixamorig:LeftFoot", PART(Role::Foot), L),
        ("mixamorig:LeftToeBase", Kind::Fold, L),
    ] {
        assert_eq!(named(name), (kind, side), "{name}");
    }
}

#[test]
fn mannequin_and_other_rigs_names_give_their_roles_and_sides() {
    for (name, kind, side) in [
        ("pelvis", PART(Role::Pelvis), 0),
        ("spine_03", PART(Role::Spine), 0),
        ("clavicle_l", Kind::Fold, L),
        ("upperarm_twist_01_r", PART(Role::UpperArm), R),
        ("lowerarm_l", PART(Role::LowerArm), L),
        ("index_01_l", Kind::Fold, L),
        ("calf_twist_01_r", PART(Role::Calf), R),
        ("ball_l", Kind::Fold, L),
        ("ik_foot_root", Kind::Fold, 0),
        ("root", PART(Role::Other), 0),
        ("DEF-shin.R", PART(Role::Calf), R),
        ("forearm.L", PART(Role::LowerArm), L),
        ("Bip01 L Forearm", PART(Role::LowerArm), L),
        ("Bip01 L ForeTwist", Kind::Fold, L),
        ("CC_Base_L_Upperarm", PART(Role::UpperArm), L),
        ("CC_Base_Hip", Kind::Hip, 0),
        ("J_Bip_C_UpperChest", PART(Role::Chest), 0),
        ("J_Bip_R_LowerLeg", PART(Role::Calf), R),
        ("lThighBend", PART(Role::Thigh), L),
        ("LeftHip", Kind::Hip, L),
        ("Armature", PART(Role::Other), 0),
        ("tail_03", PART(Role::Tail), 0),
        ("LeftWing2", PART(Role::Wing), L),
        // A creature's limb is named by a whole word: a swing, a ponytail, a coattail are none.
        ("Wings_R", PART(Role::Wing), R),
        ("Swing", PART(Role::Other), 0),
        ("Ponytail", PART(Role::Other), 0),
        ("coattail_l", PART(Role::Other), L),
        // Pelvis halves (`DEF-pelvis.L`) fold into the hips; an ankle helper
        // (`LeftAnkleMechanism`) reads as a foot, which the fit then folds beside the foot
        // (`select.rs`).
        ("DEF-pelvis.L", Kind::Fold, L),
        ("LeftAnkleMechanism", PART(Role::Foot), L),
        ("Visor", PART(Role::Other), 0),
    ] {
        assert_eq!(named(name), (kind, side), "{name}");
    }
}

#[test]
fn a_leg_or_a_hip_takes_its_role_from_its_place() {
    let leg = read("LeftLeg");
    assert_eq!(role_in(leg, Some(Role::Thigh)), Role::Calf);
    assert_eq!(role_in(leg, Some(Role::Pelvis)), Role::Thigh);
    // A roll bone under the calf (`LeftLegRoll`) is the calf, which it then joins: no thigh at
    // mid-shin.
    assert_eq!(role_in(read("LeftLegRoll"), Some(Role::Calf)), Role::Calf);
    assert_eq!(role_in(read("Hip"), None), Role::Pelvis);
    assert_eq!(role_in(read("Hip_L"), Some(Role::Pelvis)), Role::Thigh);
    assert_eq!(Role::UpperArm.name(), "upperArm");
    assert_eq!(Role::HindLeg.name(), "hindLeg");
    assert_eq!(Role::Other.name(), "other");
}

#[test]
fn twins_names_read_alike_once_their_sides_are_taken_out() {
    // A part's twin bears its name with the other side's word, whichever rig names it; a number
    // stays, so a creature's legs are told apart.
    for (left, right, alike) in [
        (
            "mixamorig:LeftForeArm",
            "mixamorig:RightForeArm",
            "fore arm",
        ),
        (
            "upperarm_twist_01_l",
            "upperarm_twist_01_r",
            "upperarm twist 01",
        ),
        ("DEF-forearm.L", "DEF-forearm.R", "def forearm"),
        ("Bip01 L Calf", "Bip01 R Calf", "bip 01 calf"),
        ("lShldrBend", "rShldrBend", "shldr bend"),
        ("leg2_l", "leg2_r", "leg 2"),
    ] {
        assert_eq!(unsided(left), alike, "{left}");
        assert_eq!(unsided(right), alike, "{right}");
    }
    assert_ne!(unsided("leg1_l"), unsided("leg2_r"));
}
