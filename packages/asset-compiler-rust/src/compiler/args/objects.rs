//! A job's object settings as the compiler reads them (`objectOptions.ts` writes them): for each
//! node of the scene, the settings of `OBJECT_SETTINGS` (`ObjectSetting`) — whether it streams on
//! the partition's main grid, whether a skinned one is an instanced skinned object playing a
//! clip baked into the scene's animation banks (`SkinnedInstance`, `../tables/motion/bank.rs`),
//! the distances it is drawn at (`DrawDistance`, `draw_distance.rs`), and the name of the
//! streaming grid it streams on (`RUNTIME_GRID_SETTING`, `PartitionGrid`), whether a view's
//! primed depth draws it (`FAR_FIELD_SETTING`), whether it may enter an HLOD layer
//! (`HLOD_INCLUDE_MARK`) and whether it stands as itself in its chain's actors
//! (`HLOD_INSTANCE_MARK`) — the node's marks of those names set without touching the source.
//! For each setting of a node, the first that names it:
//! 1. the first rule of `objectSettings.objects` whose match names the node, as `meshBuild` names
//!    its objects;
//! 2. `objectSettings`' own setting, the scene's;
//! 3. the node's own `extras` under the setting's name;
//! 4. the default, the reference's.
//!
//! `skinnedInstance` is one value, the source naming it gives it whole: `true` every default,
//! `false` no instance, an object its settings (`SKINNED_INSTANCE_SETTINGS`) over the defaults;
//! so is `drawDistance`: `false` none, an object its keys (`DRAW_DISTANCE_SETTINGS`) over the
//! defaults.
//!
//! A job naming no `objectSettings` compiles as before, its cache key unchanged. Read and checked
//! here once; what does not read is the job's refusal (`INVALID_OPTIONS`,
//! `validate_compile_options`), never the batch's — a node's `extras` setting that does not read
//! included, when the node is resolved.
use super::name_match::{present, NodeNames, Rules};
use super::partition::grid_name_of;
use super::reader::Reader;
use super::*;
use crate::compiler::validate::OPTIONS;
pub(crate) use draw_distance::DrawDistance;
pub(crate) use skinned::{ClipChoice, SkinnedInstance};
use std::cell::LazyCell;

mod draw_distance;
mod skinned;

/// One node's settings, every one resolved (`ObjectSettings::node`): whether it streams on the
/// partition's main grid (`SPATIALLY_LOADED_SETTING`), the instance it is when a skinned one
/// is instanced (`SKINNED_INSTANCE_SETTING`), none when it is not, and the name of the streaming
/// grid it streams on (`RUNTIME_GRID_SETTING`), none for the first grid, whether a view's
/// primed depth draws it (`FAR_FIELD_SETTING`), whether it may enter an HLOD layer and whether it
/// stands as itself in its chain's actors.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ObjectSetting {
    pub spatially_loaded: bool,
    pub skinned: Option<SkinnedInstance>,
    pub draw_distance: Option<DrawDistance>,
    pub runtime_grid: Option<String>,
    pub far_field: bool,
    pub hlod_include: bool,
    pub hlod_instance: bool,
}

impl ObjectSetting {
    /// How the node list writes it (`listing.rs`): each key of `OBJECT_SETTINGS` resolved, `false`
    /// for no instance and no draw distance, `null` for the first grid.
    pub(crate) fn entry(&self) -> Value {
        let skinned = self.skinned.as_ref().map(SkinnedInstance::entry);
        let distance = self.draw_distance.as_ref().map(DrawDistance::entry);
        json!({
            SPATIALLY_LOADED_SETTING: self.spatially_loaded,
            SKINNED_INSTANCE_SETTING: skinned.unwrap_or(Value::Bool(false)),
            DRAW_DISTANCE_SETTING: distance.unwrap_or(Value::Bool(false)),
            RUNTIME_GRID_SETTING: self.runtime_grid,
            FAR_FIELD_SETTING: self.far_field,
            HLOD_INCLUDE_MARK: self.hlod_include,
            HLOD_INSTANCE_MARK: self.hlod_instance,
        })
    }
}

/// The settings one source names, each none where it names none; `skinned` names its instance,
/// or none for `false`.
#[derive(Clone, Debug, Default)]
struct Named {
    spatially_loaded: Option<bool>,
    skinned: Option<Option<SkinnedInstance>>,
    draw_distance: Option<Option<DrawDistance>>,
    runtime_grid: Option<String>,
    far_field: Option<bool>,
    hlod_include: Option<bool>,
    hlod_instance: Option<bool>,
}

impl Named {
    /// The settings of `OBJECT_SETTINGS` `map` holds, its other keys read by others; `what` names
    /// where they were read, for the refusal of one that does not read.
    fn of(map: &Map<String, Value>, what: &str) -> Result<Self> {
        let read = Reader { map, what };
        let spatially_loaded = read.boolean(SPATIALLY_LOADED_SETTING)?;
        let skinned = present(map.get(SKINNED_INSTANCE_SETTING))
            .map(|v| SkinnedInstance::read(v, &format!("{what}{SKINNED_INSTANCE_SETTING}")))
            .transpose()?;
        let draw_distance = present(map.get(DRAW_DISTANCE_SETTING))
            .map(|v| DrawDistance::read(v, &format!("{what}{DRAW_DISTANCE_SETTING}")))
            .transpose()?;
        let far_field = read.boolean(FAR_FIELD_SETTING)?;
        let (hlod_include, hlod_instance) = (
            read.boolean(HLOD_INCLUDE_MARK)?,
            read.boolean(HLOD_INSTANCE_MARK)?,
        );
        let runtime_grid = present(map.get(RUNTIME_GRID_SETTING))
            .map(|v| match grid_name_of(v) {
                Some(name) => Ok(name.to_string()),
                None => Err(OPTIONS.bad(format!(
                    "{what}{RUNTIME_GRID_SETTING} must be the name of a streaming grid, a text \
                     with none of {PARTITION_GRID_NAME_FORBIDDEN}, got {v}"
                ))),
            })
            .transpose()?;
        Ok(Self {
            spatially_loaded,
            skinned,
            draw_distance,
            runtime_grid,
            far_field,
            hlod_include,
            hlod_instance,
        })
    }

    /// These settings, each that names none taken from `lower`.
    fn or(self, lower: &Self) -> Self {
        Self {
            spatially_loaded: self.spatially_loaded.or(lower.spatially_loaded),
            skinned: self.skinned.or_else(|| lower.skinned.clone()),
            draw_distance: self.draw_distance.or(lower.draw_distance),
            runtime_grid: self.runtime_grid.or_else(|| lower.runtime_grid.clone()),
            far_field: self.far_field.or(lower.far_field),
            hlod_include: self.hlod_include.or(lower.hlod_include),
            hlod_instance: self.hlod_instance.or(lower.hlod_instance),
        }
    }

    /// Every setting, the default where none was named: a node no source instances is not; one
    /// none takes out of the HLOD may enter it, none standing as itself.
    fn resolved(self) -> ObjectSetting {
        ObjectSetting {
            spatially_loaded: self.spatially_loaded.unwrap_or(DEFAULT_SPATIALLY_LOADED),
            skinned: self.skinned.flatten(),
            draw_distance: self.draw_distance.flatten(),
            runtime_grid: self.runtime_grid,
            far_field: self.far_field.unwrap_or(DEFAULT_FAR_FIELD),
            hlod_include: self.hlod_include.unwrap_or(true),
            hlod_instance: self.hlod_instance.unwrap_or(false),
        }
    }
}

/// A job's `objectSettings`: the scene's settings, the rules by object, and what named them, its
/// cache identity; none for none.
#[derive(Clone, Debug, Default)]
pub struct ObjectSettings {
    rules: Rules<Named>,
}

impl ObjectSettings {
    /// The settings the job's `objectSettings` field names, none for none; `Err` with the job's
    /// refusal when they do not read.
    pub fn read(value: Option<&Value>) -> std::result::Result<Self, String> {
        let settings: &[&str] = &OBJECT_SETTINGS;
        let names = (OBJECT_SETTINGS_FIELD, settings, OBJECT_SETTINGS_OBJECTS);
        Rules::read(value, names, Named::of)
            .map(|rules| Self { rules })
            .map_err(|e| e.message)
    }

    /// What named the settings, for the cache key: `None` when the job names none.
    pub fn identity(&self) -> Option<&Value> {
        self.rules.identity()
    }

    /// Whether `map`, an object's own settings as a node's `extras` holds them, reads as `node`
    /// reads them; `what` prefixes a refusal.
    pub(crate) fn check_own(map: &Map<String, Value>, what: &str) -> Result<()> {
        Named::of(map, what).map(|_| ())
    }

    /// The settings of published node `node` of `g`, by the precedence the module states; `Err`
    /// when the node's own `extras` setting does not read.
    pub(crate) fn node(&self, g: &Value, node: usize) -> Result<ObjectSetting> {
        let entry = g.get("nodes").and_then(|nodes| nodes.get(node));
        let ruled = if self.rules.objects.is_empty() {
            Named::default()
        } else {
            let names = NodeNames::of(g, node);
            (self.rules.objects.iter())
                .filter(|(matcher, _)| matcher.matches(&names))
                .fold(Named::default(), |named, (_, rule)| named.or(rule))
        };
        // A node whose extras name no setting has none to read: no label is made for it.
        let own = match entry
            .and_then(|n| n.get("extras"))
            .and_then(Value::as_object)
        {
            Some(extras) if OBJECT_SETTINGS.iter().any(|key| extras.contains_key(*key)) => {
                Named::of(extras, &format!("nodes[{node}].extras."))?
            }
            _ => Named::default(),
        };
        Ok(ruled.or(&self.rules.scene).or(&own).resolved())
    }

    /// The HLOD settings of published node `node` of `g` alone — whether it may enter a layer,
    /// whether it stands as itself —, by `node`'s precedence, its other settings left unread; its
    /// `names` read only when a rule asks, once for a caller that matches them too. `Err` when
    /// either of its own `extras` settings does not read.
    pub(crate) fn hlod<'g>(
        &self,
        g: &'g Value,
        node: usize,
        names: &LazyCell<NodeNames<'g>, impl FnOnce() -> NodeNames<'g>>,
    ) -> Result<(bool, bool)> {
        let (mut include, mut instance) = (None, None);
        let ruled = (self.rules.objects.iter()).filter(|(matcher, _)| matcher.matches(names));
        for named in ruled.map(|(_, rule)| rule).chain([&self.rules.scene]) {
            include = include.or(named.hlod_include);
            instance = instance.or(named.hlod_instance);
        }
        let extras = (g.get("nodes").and_then(|nodes| nodes.get(node)))
            .and_then(|entry| entry.get("extras"))
            .and_then(Value::as_object)
            .filter(|map| {
                map.contains_key(HLOD_INCLUDE_MARK) || map.contains_key(HLOD_INSTANCE_MARK)
            });
        if let Some(map) = extras {
            let read = Reader {
                map,
                what: &format!("nodes[{node}].extras."),
            };
            include = include.or(read.boolean(HLOD_INCLUDE_MARK)?);
            instance = instance.or(read.boolean(HLOD_INSTANCE_MARK)?);
        }
        Ok((include.unwrap_or(true), instance.unwrap_or(false)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Behaviour: every switch of an object reads by the one reader of the job's maps: one that is
    // no boolean is refused by name, saying what it takes and what it got.
    #[test]
    fn a_switch_that_is_no_boolean_is_refused_by_name_with_what_it_takes() {
        for key in [SPATIALLY_LOADED_SETTING, FAR_FIELD_SETTING] {
            let refusal = ObjectSettings::read(Some(&json!({ key: "yes" }))).expect_err(key);
            assert_eq!(
                refusal,
                format!("objectSettings.{key} must be true or false, got \"yes\""),
            );
        }
        let looping = json!({ SKINNED_INSTANCE_SETTING: {"looping": 3} });
        let refusal = ObjectSettings::read(Some(&looping)).expect_err("looping");
        assert!(
            refusal.ends_with("skinnedInstance.looping must be true or false, got 3"),
            "{refusal}"
        );
    }

    // Behaviour: the HLOD settings read alone are the full settings' — the first rule naming one,
    // then the scene's, then the node's own `extras`, then the default —, whichever names which.
    #[test]
    fn the_hlod_settings_read_alone_are_the_full_settings_ones() {
        let (include, instance) = (HLOD_INCLUDE_MARK, HLOD_INSTANCE_MARK);
        let g = json!({"nodes": [
            {"name": "A"}, {"name": "B", "extras": { include: false }},
            {"name": "C", "extras": { instance: true, include: true }},
            {"name": "D", "extras": { instance: false }}, {"name": "E", "mesh": 0},
        ]});
        for settings in [
            json!({}),
            json!({ include: false }),
            json!({ instance: true, "objects": [{"match": {"index": 2}, include: false}] }),
            json!({ include: false, "objects": [{"match": "A", include: true},
                                                {"match": {"index": 0}, include: false}] }),
            json!({"objects": [{"match": "A", instance: true}, {"match": {"index": 0}, include: false},
                               {"match": {"node": {"regex": "^[A-D]$"}}, instance: false}]}),
        ] {
            let objects = ObjectSettings::read(Some(&settings)).expect("reads");
            for node in 0..5 {
                let full = objects.node(&g, node).expect("reads");
                let names = LazyCell::new(|| NodeNames::of(&g, node));
                let alone = objects.hlod(&g, node, &names).expect("reads");
                assert_eq!(
                    alone,
                    (full.hlod_include, full.hlod_instance),
                    "{settings} {node}"
                );
            }
        }
        let refused = json!({"nodes": [{"extras": { include: "no" }}]});
        let names = LazyCell::new(|| NodeNames::of(&refused, 0));
        let objects = ObjectSettings::default();
        assert!(objects.hlod(&refused, 0, &names).is_err());
    }
}
