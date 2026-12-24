//! One function per schema step, applied in order.

use super::*;

/// Outcome of [`migrate`].
#[derive(Debug, Clone, PartialEq)]
pub struct Migrated {
    pub data: VaultData,
    /// Schema version the payload had before migrating.
    pub from_version: u32,
    pub changed: bool,
}

pub(super) type Step = fn(Value) -> Result<Value>;

/// The accent of every 2.x vault that did not choose one.
const V2_X_ACCENT: &str = "#10B981";

/// `MIGRATIONS[n]` upgrades schema `n + 1` to `n + 2`.
pub(super) const MIGRATIONS: &[Step] = &[v1_to_v2, v2_to_v3, v3_to_v4, v4_to_v5, v5_to_v6, v6_to_v7, v7_to_v8, v8_to_v9, v9_to_v10, v10_to_v11, v11_to_v12, v12_to_v13, v13_to_v14, v14_to_v15, v15_to_v16];

pub(super) fn obj(v: &mut Value) -> Result<&mut Map<String, Value>> {
    v.as_object_mut()
        .ok_or_else(|| Error::Migration("vault payload is not a JSON object".into()))
}

pub(super) fn v1_to_v2(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;

    // theme_accent -> theme { accent, ghost_accent, glass_opacity }
    let accent = root
        .remove("theme_accent")
        .and_then(|a| a.as_str().map(str::to_owned))
        .unwrap_or_else(|| V2_X_ACCENT.into());
    root.insert(
        "theme".into(),
        json!({ "accent": accent, "ghost_accent": "#E11D48", "glass_opacity": 0.92 }),
    );

    // settings gain the new switches (existing values are preserved)
    let mut settings = match root.remove("settings") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    let d = Settings::default();
    settings.entry("block_third_party_cookies").or_insert(json!(d.block_third_party_cookies));
    settings.entry("fingerprint_guard").or_insert(json!(d.fingerprint_guard));
    settings.entry("ghost_decoy").or_insert(json!("news"));
    root.insert("settings".into(), Value::Object(settings));

    // bookmarks gain stable ids + timestamps
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    if let Some(Value::Array(items)) = root.remove("bookmarks") {
        for item in items {
            let title = item.get("title").and_then(Value::as_str).unwrap_or_default().to_owned();
            let url = item.get("url").and_then(Value::as_str).unwrap_or_default().to_owned();
            if url.is_empty() {
                continue; // an entry without a URL carries no information
            }
            let base = blake3_hex(format!("{url}\n{title}").as_bytes())[..16].to_string();
            let mut id = base.clone();
            let mut n = 1;
            while !seen.insert(id.clone()) {
                id = format!("{base}-{n}");
                n += 1;
            }
            out.push(json!({ "id": id, "title": title, "url": url, "created_ms": 0 }));
        }
    }
    root.insert("bookmarks".into(), Value::Array(out));
    root.insert("schema_version".into(), json!(2));
    Ok(v)
}

pub(super) fn v2_to_v3(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // Only an untouched factory theme follows the redesign; custom colours stay.
    let factory = root.get("theme").is_some_and(|t| {
        let is = |k: &str, want: &str| t.get(k).and_then(Value::as_str).is_some_and(|c| c.eq_ignore_ascii_case(want));
        is("accent", V2_THEME.0) && is("ghost_accent", V2_THEME.1)
    });
    if factory {
        root.insert("theme".into(), serde_json::to_value(Theme::default())?);
    }
    // Every new collection and setting has a serde default.
    root.insert("schema_version".into(), json!(3));
    Ok(v)
}

pub(super) fn v3_to_v4(mut v: Value) -> Result<Value> {
    // Every new setting has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(4));
    Ok(v)
}

pub(super) fn v4_to_v5(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // A bookmark was last changed when it was made, as far as anyone knows.
    if let Some(Value::Array(items)) = root.get_mut("bookmarks") {
        for item in items.iter_mut().filter_map(Value::as_object_mut) {
            let created = item.get("created_ms").cloned().unwrap_or(json!(0));
            item.entry("updated_ms").or_insert(created);
        }
    }
    // Settings the user changed must win over an untouched vault when syncing.
    let customised = |value: Option<&Value>, factory: Value| {
        value.and_then(Value::as_object).is_some_and(|m| m.iter().any(|(k, v)| factory.get(k).is_some_and(|d| d != v)))
    };
    if customised(root.get("settings"), serde_json::to_value(Settings::default())?) {
        root.insert("settings_updated_ms".into(), json!(1));
    }
    if customised(root.get("theme"), theme_of_2_x()) {
        root.insert("theme_updated_ms".into(), json!(1));
    }
    root.insert("schema_version".into(), json!(5));
    Ok(v)
}

pub(super) fn v5_to_v6(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(6));
    Ok(v)
}

pub(super) fn v6_to_v7(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(7));
    Ok(v)
}

pub(super) fn v7_to_v8(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(8));
    Ok(v)
}

pub(super) fn v8_to_v9(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(9));
    Ok(v)
}

pub(super) fn v9_to_v10(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(10));
    Ok(v)
}

pub(super) fn v10_to_v11(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(11));
    Ok(v)
}

pub(super) fn v11_to_v12(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(12));
    Ok(v)
}

pub(super) fn v12_to_v13(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(13));
    Ok(v)
}

pub(super) fn v13_to_v14(mut v: Value) -> Result<Value> {
    obj(&mut v)?.insert("schema_version".into(), json!(14));
    Ok(v)
}

pub(super) fn v14_to_v15(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // 2.0.0 cleared copied secrets after 30 s and the new default is not to: a vault that
    // exists keeps what it had. Everything else new has a serde default.
    let mut settings = match root.remove("settings") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    settings.entry("clipboard_clear_secs").or_insert(json!(30));
    root.insert("settings".into(), Value::Object(settings));
    root.insert("schema_version".into(), json!(15));
    Ok(v)
}

pub(super) fn v15_to_v16(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // 3.0 has other colours by default; a vault that exists keeps the look it had, including
    // whatever it never wrote down because it was the default then.
    let mut theme = match root.remove("theme") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    if let Value::Object(was) = theme_of_2_x() {
        for (key, value) in was {
            theme.entry(key).or_insert(value);
        }
    }
    root.insert("theme".into(), Value::Object(theme));
    // The new tab page keeps what it showed; its new modules wait until they are asked for.
    let mut settings = match root.remove("settings") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    let hidden = settings.entry("home_hidden").or_insert_with(|| json!([]));
    if let Some(list) = hidden.as_array_mut() {
        list.extend(["clock", "recent", "reading", "spaces"].map(|id| json!(id)));
    }
    // So do the bars: what was the default then is written down now that the default is another.
    settings.entry("show_status_bar").or_insert(json!(true));
    settings.entry("compact_bar").or_insert(json!(false));
    settings.entry("toolbar").or_insert_with(|| json!(["passwords", "palette", "clear", "lock"]));
    root.insert("settings".into(), Value::Object(settings));
    root.insert("whats_new".into(), json!(true));
    root.insert("schema_version".into(), json!(16));
    Ok(v)
}

/// Upgrade an arbitrary decoded payload to the current schema.
pub fn migrate(mut value: Value) -> Result<Migrated> {
    let from = value
        .get("schema_version")
        .and_then(Value::as_u64)
        .ok_or_else(|| Error::Migration("missing or invalid schema_version".into()))?;
    if from == 0 {
        return Err(Error::Migration("schema_version 0 is invalid".into()));
    }
    if from > CURRENT_SCHEMA as u64 {
        return Err(Error::UnsupportedVersion(from.min(u32::MAX as u64) as u32));
    }
    let from = from as u32;
    for version in from..CURRENT_SCHEMA {
        value = MIGRATIONS[(version - 1) as usize](value)?;
    }
    let data: VaultData = serde_json::from_value(value)
        .map_err(|e| Error::Migration(format!("payload does not match schema: {e}")))?;
    Ok(Migrated { data, from_version: from, changed: from != CURRENT_SCHEMA })
}

/// Decode raw plaintext bytes and migrate them.
pub fn migrate_bytes(plaintext: &[u8]) -> Result<Migrated> {
    migrate(serde_json::from_slice(plaintext)?)
}

/// What a vault wore before 3.0 where it says nothing: the factory look of 2.x.
fn theme_of_2_x() -> Value {
    json!({
        "preset": "onyx", "light_preset": "white", "mode": "obsidian", "accent": V2_X_ACCENT, "accent_auto": false,
        "ghost_accent": "#E11D48", "glass_opacity": 0.92, "glass_blur": 24, "site_tint": true,
        "wallpaper": { "id": "" }
    })
}
