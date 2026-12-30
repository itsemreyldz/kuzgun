//! KUZGUN's own entries in the page's right-click menu.

use super::*;

/// KUZGUN's own entries in a page's right-click menu: `(label, action)`.
const HIDE: (&str, &str) = ("Bu öğeyi kalıcı gizle", "hide");
const KEEP: (&str, &str) = ("Sepete ekle", "basket");
const GLANCE: (&str, &str) = ("Önizle", "glance");
const CLEAN: (&str, &str) = ("Temiz bağlantıyı kopyala", "clean");
const TRANSLATE: (&str, &str) = ("Seçimi çevir", "translate");

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Link,
    Picture,
    /// Marked text of the page itself.
    Text,
    /// Marked text of a field somebody types into, or nothing.
    Other,
}

/// What was right-clicked, as something to keep.
unsafe fn clicked(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> windows_core::Result<(String, Kind)> {
    let target = args.ContextMenuTarget()?;
    let mut has = BOOL::default();
    target.HasLinkUri(&mut has)?;
    if has.as_bool() {
        return Ok((wide_string(|p| target.LinkUri(p))?, Kind::Link));
    }
    target.HasSourceUri(&mut has)?;
    if has.as_bool() {
        return Ok((wide_string(|p| target.SourceUri(p))?, Kind::Picture));
    }
    target.HasSelection(&mut has)?;
    if has.as_bool() {
        let mut field = BOOL::default();
        target.IsEditable(&mut field)?;
        return Ok((wide_string(|p| target.SelectionText(p))?, if field.as_bool() { Kind::Other } else { Kind::Text }));
    }
    Ok((String::new(), Kind::Other))
}

pub(super) unsafe fn page_menu(core: &ICoreWebView2, environment: &ICoreWebView2Environment, hooks: &Shared) -> windows_core::Result<()> {
    let core11: ICoreWebView2_11 = core.cast()?;
    let environment: ICoreWebView2Environment9 = environment.cast()?;
    let hooks = hooks.clone();
    let mut token = 0i64;
    core11.add_ContextMenuRequested(
        &ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let items = args.MenuItems()?;
            let mut count = 0u32;
            items.Count(&mut count)?;
            let (value, kind) = clicked(&args)?;
            let value: String = value.chars().take(20_000).collect();
            let mut entries: Vec<(&'static str, &str)> = Vec::new();
            if kind == Kind::Link && panes::is_page_url(&value) {
                entries.extend([GLANCE, CLEAN]);
            }
            if kind == Kind::Text && !value.trim().is_empty() {
                entries.push(TRANSLATE);
            }
            entries.push(HIDE);
            if !value.is_empty() {
                entries.push(KEEP);
            }
            for &(label, action) in &entries {
                let item = environment.CreateContextMenuItem(&HSTRING::from(core_vault::lang::tr(label)), None, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND)?;
                let hooks = hooks.clone();
                let kept = if action == HIDE.1 { String::new() } else { value.clone() };
                let mut token = 0i64;
                item.add_CustomItemSelected(
                    &CustomItemSelectedEventHandler::create(Box::new(move |_, _| {
                        (hooks.emit)(PaneEvent::Menu { id: hooks.id.clone(), action: action.to_string(), value: kept.clone() });
                        Ok(())
                    })),
                    &mut token,
                )?;
                items.InsertValueAtIndex(count, &item)?;
                count += 1;
            }
            // A native menu cannot be driven by a test: record it and keep it closed.
            #[cfg(feature = "e2e")]
            {
                *crate::e2e::MENU.lock() = entries.iter().map(|(label, _)| core_vault::lang::tr(label).to_string()).collect();
                *crate::e2e::CLICKED.lock() = value.clone();
                args.SetHandled(true)?;
            }
            Ok(())
        })),
        &mut token,
    )
}
