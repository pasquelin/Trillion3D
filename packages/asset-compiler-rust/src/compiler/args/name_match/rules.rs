//! A job option read into its rules: the scene's settings and the rules by object, each a match
//! (`NameMatch`) and its settings, in order.
use super::*;

/// What a job's option names for each object, the scene's setting and the rules by object: `value`
/// an object of `settings` and of the rules' list `objects`, each rule `{ match, …settings }`,
/// `field` naming it in a refusal; `read` reads the settings one object of it holds, `what`
/// prefixing their keys. The scene's settings, then each rule's match with its settings, in order.
fn read_rules<N>(
    value: &Value,
    (field, settings, objects): (&str, &[&str], &str),
    read: impl Fn(&Map<String, Value>, &str) -> Result<N>,
) -> Result<(N, Vec<(NameMatch, N)>)> {
    let fields = [settings, &[objects][..]].concat();
    let map = OPTIONS.known(value, &fields, field)?;
    let scene = read(map, &format!("{field}."))?;
    let mut rules = Vec::new();
    if let Some(listed) = present(map.get(objects)) {
        let what = format!("{field}.{objects}");
        for (at, rule) in OPTIONS.array(listed, &what)?.iter().enumerate() {
            let what = format!("{what}[{at}]");
            let fields = [settings, &["match"][..]].concat();
            let named = OPTIONS.known(rule, &fields, &what)?;
            let matched = present(named.get("match"))
                .ok_or_else(|| OPTIONS.bad(format!("{what}.match is required")))?;
            let matcher = NameMatch::option(matched, &format!("{what}.match"))?;
            rules.push((matcher, read(named, &format!("{what}."))?));
        }
    }
    Ok((scene, rules))
}

/// A job option read into its rules: the scene's settings, the rules by object in order, and the
/// value that named them, the option's cache identity; none for an option the job leaves out.
#[derive(Clone, Debug, Default)]
pub(crate) struct Rules<N> {
    pub(crate) scene: N,
    pub(crate) objects: Vec<(NameMatch, N)>,
    identity: Option<Value>,
}

impl<N> Rules<N> {
    /// The match of each rule, in order.
    pub(crate) fn matchers(&self) -> impl Iterator<Item = &NameMatch> {
        self.objects.iter().map(|(matcher, _)| matcher)
    }
}

impl<N: Default> Rules<N> {
    /// The rules the job's field `value` names (`read_rules`), none for none.
    pub(crate) fn read(
        value: Option<&Value>,
        names: (&str, &[&str], &str),
        read: impl Fn(&Map<String, Value>, &str) -> Result<N>,
    ) -> Result<Self> {
        let Some(value) = present(value) else {
            return Ok(Self::default());
        };
        let (scene, objects) = read_rules(value, names, read)?;
        Ok(Self {
            scene,
            objects,
            identity: Some(value.clone()),
        })
    }

    /// `read` for a job's field: the refusal as the job's message.
    pub(crate) fn read_for_job(
        value: Option<&Value>,
        names: (&str, &[&str], &str),
        read: impl Fn(&Map<String, Value>, &str) -> Result<N>,
    ) -> std::result::Result<Self, String> {
        Self::read(value, names, read).map_err(|e| e.message)
    }

    /// What named the settings, for the cache key: `None` when the job names none.
    pub(crate) fn identity(&self) -> Option<&Value> {
        self.identity.as_ref()
    }
}
