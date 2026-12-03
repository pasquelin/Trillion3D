//! A job's `ragdoll` as the compiler reads it: whether a skinned model gets the ragdoll fitted to
//! its skin (`compiler/tables/ragdoll.rs`) and how. The field is `true` or none (the defaults),
//! `false` (no ragdoll), or an object naming the settings it changes, each left out for its
//! default (`ragdollAbi.ts`). A job that keeps the defaults keeps its cache key. Read and checked
//! here once; what does not read is the job's refusal (`INVALID_OPTIONS`,
//! `validate_compile_options`).
use super::name_match::present;
use super::reader::{number, whole};
use crate::compiler::tables::ragdoll::abi::*;
use crate::compiler::validate::OPTIONS;
use crate::Result;
use serde_json::Value;

/// Each `field` of `into` read by `reader` from `map`, by its setting's name and range
/// (`<SETTING>_SETTING`, `<SETTING>_RANGE`, `abi.rs`).
macro_rules! read {
    ($reader:ident, $map:ident, $into:ident { $($field:ident: $name:ident, $range:ident;)* }) => {
        $( $reader($map, $name, $range, &mut $into.$field)?; )*
    };
}

mod laws;
pub(crate) use laws::RagdollLaws;

/// The settings the ragdoll is fitted with (`ragdollAbi.ts` says what each means).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct RagdollSettings {
    pub min_bone_size: f64,
    pub min_weld_size: f64,
    pub min_vertices: u32,
    /// `true` when a vertex counts for every bone weighting it, `false` for its dominant bone.
    pub any_weight: bool,
    pub body_for_all: bool,
    pub radius_percentile: f64,
    pub mass: f64,
    /// Every other number the fit reads a body by.
    pub laws: RagdollLaws,
}

impl Default for RagdollSettings {
    fn default() -> Self {
        Self {
            min_bone_size: DEFAULT_RAGDOLL_MIN_BONE_SIZE,
            min_weld_size: DEFAULT_RAGDOLL_MIN_WELD_SIZE,
            min_vertices: DEFAULT_RAGDOLL_MIN_VERTICES,
            any_weight: DEFAULT_RAGDOLL_VERTEX_WEIGHT != RAGDOLL_VERTEX_WEIGHTS[0],
            body_for_all: DEFAULT_RAGDOLL_BODY_FOR_ALL,
            radius_percentile: DEFAULT_RAGDOLL_RADIUS_PERCENTILE,
            mass: DEFAULT_RAGDOLL_MASS,
            laws: RagdollLaws::default(),
        }
    }
}

/// A job's `ragdoll`: the settings it asks for, none for no ragdoll, and what named them when they
/// are not the defaults, its cache identity.
#[derive(Clone, Debug)]
pub struct RagdollOptions {
    settings: Option<RagdollSettings>,
    identity: Option<Value>,
}

impl Default for RagdollOptions {
    fn default() -> Self {
        Self {
            settings: Some(RagdollSettings::default()),
            identity: None,
        }
    }
}

fn settings_of(value: &Value) -> Result<RagdollSettings> {
    let map = OPTIONS.known(value, &RAGDOLL_SETTINGS, RAGDOLL_FIELD)?;
    let mut s = RagdollSettings::default();
    read! { number, map, s {
        min_bone_size: RAGDOLL_MIN_BONE_SIZE_SETTING, RAGDOLL_MIN_BONE_SIZE_RANGE;
        min_weld_size: RAGDOLL_MIN_WELD_SIZE_SETTING, RAGDOLL_MIN_WELD_SIZE_RANGE;
        radius_percentile: RAGDOLL_RADIUS_PERCENTILE_SETTING, RAGDOLL_RADIUS_PERCENTILE_RANGE;
        mass: RAGDOLL_MASS_SETTING, RAGDOLL_MASS_RANGE;
    }}
    read! { whole, map, s {
        min_vertices: RAGDOLL_MIN_VERTICES_SETTING, RAGDOLL_MIN_VERTICES_RANGE;
    }}
    if let Some(value) = present(map.get(RAGDOLL_VERTEX_WEIGHT_SETTING)) {
        let named = value
            .as_str()
            .filter(|w| RAGDOLL_VERTEX_WEIGHTS.contains(w));
        let takes = RAGDOLL_VERTEX_WEIGHTS.join(" or ");
        let what = RAGDOLL_VERTEX_WEIGHT_SETTING;
        let named =
            named.ok_or_else(|| OPTIONS.bad(format!("{what} must be {takes}, got {value}")))?;
        s.any_weight = named != RAGDOLL_VERTEX_WEIGHTS[0];
    }
    if let Some(value) = present(map.get(RAGDOLL_BODY_FOR_ALL_SETTING)) {
        s.body_for_all = OPTIONS.boolean(Some(value), RAGDOLL_BODY_FOR_ALL_SETTING)?;
    }
    s.laws.read(map)?;
    Ok(s)
}

impl RagdollOptions {
    /// The ragdoll the job's `ragdoll` field names, the defaults for none; `Err` with the job's
    /// refusal when it does not read.
    pub fn read(value: Option<&Value>) -> std::result::Result<Self, String> {
        Self::parse(value).map_err(|e| e.message)
    }

    fn parse(value: Option<&Value>) -> Result<Self> {
        let settings = match present(value) {
            None | Some(Value::Bool(true)) => return Ok(Self::default()),
            Some(Value::Bool(false)) => None,
            Some(other) => Some(settings_of(other)?),
        };
        // Settings that are the defaults, however named, keep the job's key.
        let identity = (settings != Some(RagdollSettings::default())).then(|| value.cloned());
        Ok(Self {
            settings,
            identity: identity.flatten(),
        })
    }

    /// The settings the ragdoll is fitted with, none when the job asks for none.
    pub(crate) fn settings(&self) -> Option<&RagdollSettings> {
        self.settings.as_ref()
    }

    /// What named the ragdoll, for the cache key: `None` while it is the defaults.
    pub fn identity(&self) -> Option<&Value> {
        self.identity.as_ref()
    }
}

impl crate::Options {
    /// This job's ragdoll, or its refusal (`INVALID_OPTIONS`) when it does not read.
    pub(crate) fn ragdoll(&self) -> Result<&RagdollOptions> {
        super::refused(&self.ragdoll)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_ragdoll_is_fitted_with_the_defaults_unless_the_job_says_otherwise() {
        for named in [None, Some(json!(null)), Some(json!(true)), Some(json!({}))] {
            let read = RagdollOptions::read(named.as_ref()).expect("read");
            assert_eq!(read.settings(), Some(&RagdollSettings::default()));
            assert_eq!(
                read.identity(),
                None,
                "the defaults keep the key: {named:?}"
            );
        }
        let off = RagdollOptions::read(Some(&json!(false))).expect("false");
        assert_eq!(off.settings(), None);
        assert_eq!(off.identity(), Some(&json!(false)));
        let job =
            json!({"minBoneSize": 0.2, "vertexWeight": "any", "bodyForAll": true, "mass": 90});
        let tuned = RagdollOptions::read(Some(&job)).expect("tuned");
        let settings = tuned.settings().expect("a ragdoll");
        assert_eq!(settings.min_bone_size, 0.2);
        assert!(settings.any_weight && settings.body_for_all);
        assert_eq!(settings.mass, 90.0);
        assert_eq!(tuned.identity(), Some(&job));
    }

    #[test]
    fn settings_that_do_not_read_are_the_jobs_refusal_by_name() {
        for (bad, named) in [
            (json!("yes"), "ragdoll"),
            (json!({"bones": 3}), "ragdoll"),
            (json!({"minBoneSize": -1}), "minBoneSize"),
            (json!({"minVertices": 0}), "minVertices"),
            (json!({"vertexWeight": "most"}), "vertexWeight"),
            (json!({"bodyForAll": 1}), "bodyForAll"),
            (json!({"radiusPercentile": 0.2}), "radiusPercentile"),
            (json!({"mass": 0}), "mass"),
        ] {
            let refusal = RagdollOptions::read(Some(&bad)).expect_err("refused");
            assert!(refusal.contains(named), "{bad}: {refusal}");
        }
    }

    #[test]
    fn every_number_of_the_fits_laws_is_a_setting_within_its_range() {
        // A locked turn — its least its most — is a range of motion as any other.
        let job = json!({"boneSnap": 20, "thighLimits": [-20, 110, -30, 45, -40, 40],
            "handLimits": [-75, 75, 0, 0, -5, 5], "groundChains": 4, "bendAcross": 0.2,
            "palmFlatness": 1.5, "uprightAngle": 30});
        let tuned = RagdollOptions::read(Some(&job)).expect("tuned");
        let laws = &tuned.settings().expect("a ragdoll").laws;
        assert_eq!(laws.bone_snap, 20.0);
        assert_eq!(laws.thigh_limits, [-20.0, 110.0, -30.0, 45.0, -40.0, 40.0]);
        assert_eq!(laws.hand_limits, [-75.0, 75.0, 0.0, 0.0, -5.0, 5.0]);
        assert_eq!(laws.ground_chains, 4);
        let read = [laws.bend_across, laws.palm_flatness, laws.upright_angle];
        assert_eq!(read, [0.2, 1.5, 30.0]);
        assert_eq!(
            laws.calf_limits,
            RagdollLaws::default().calf_limits,
            "the others kept"
        );
        assert_eq!(tuned.identity(), Some(&job));
        for (bad, named) in [
            (json!({"thighLimits": [0, 90]}), "thighLimits"),
            (json!({"spineLimits": [0, 0, 0, 0, 0, 200]}), "spineLimits"),
            (json!({"massShares": "even"}), "massShares"),
            (json!({"boneSnap": 100}), "boneSnap"),
            (json!({"groundChains": 1}), "groundChains"),
            (json!({"uprightAngle": 91}), "uprightAngle"),
            // Settings that make no body: a segment weighing nothing, a least past its most.
            (
                json!({"massShares": [0, 0, 0, 0, 0, 0, 0, 0]}),
                "massShares",
            ),
            (
                json!({"massShares": [0.5, 0.08, 0.03, 0.02, 0, 0.1, 0.05, 0.02]}),
                "massShares",
            ),
            (
                json!({"thighLimits": [10, 0, -30, 45, -40, 40]}),
                "thighLimits",
            ),
            (
                json!({"tailLimits": [-30, 30, -30, 30, 10, -10]}),
                "tailLimits",
            ),
        ] {
            let refusal = RagdollOptions::read(Some(&bad)).expect_err("refused");
            assert!(refusal.contains(named), "{bad}: {refusal}");
        }
    }
}
