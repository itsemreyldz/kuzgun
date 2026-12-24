//! Which site and account a page stands in.

use super::*;

impl Panes {
    /// Address of the page in `id`, and the account it is in as one word.
    pub fn standing(&self, id: &str) -> Option<(String, String)> {
        self.entries.lock().get(id).map(|e| (e.committed.clone(), format!("{}/{}/{}", e.private, e.container, e.tunnel)))
    }

    /// Address and account of a page whose data stays after its tab.
    pub fn everyday(&self, id: &str) -> Option<(String, String)> {
        let entries = self.entries.lock();
        let e = entries.get(id).filter(|e| lasting(e))?;
        Some((e.committed.clone(), e.container.clone()))
    }

    /// Tabs of the site `key` in one account, and their addresses.
    pub fn of_site(&self, key: &str, container: &str) -> (Vec<String>, Vec<String>) {
        let within = |e: &PaneEntry| core_vault::privacy::shreds(&[key.to_string()], &e.committed).is_some();
        self.entries.lock().iter().filter(|(_, e)| lasting(e) && e.container == container && within(e)).map(|(id, e)| (id.clone(), e.committed.clone())).unzip()
    }
}

fn lasting(e: &PaneEntry) -> bool {
    !e.private && e.tunnel.is_empty() && e.container != containers::TEMPORARY && is_page_url(&e.committed)
}
