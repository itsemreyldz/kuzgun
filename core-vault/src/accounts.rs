//! Where large services let you close an account or cancel a subscription. A fixed
//! list on this device; nothing is looked up online.

use crate::sites::host_key;

const PAGES: [(&str, &str); 24] = [
    ("netflix.com", "https://www.netflix.com/cancelplan"),
    ("spotify.com", "https://support.spotify.com/close-account/"),
    ("google.com", "https://myaccount.google.com/deleteaccount"),
    ("youtube.com", "https://www.youtube.com/paid_memberships"),
    ("facebook.com", "https://www.facebook.com/help/delete_account"),
    ("instagram.com", "https://www.instagram.com/accounts/remove/request/permanent/"),
    ("x.com", "https://x.com/settings/deactivate"),
    ("twitter.com", "https://x.com/settings/deactivate"),
    ("linkedin.com", "https://www.linkedin.com/psettings/account-management/close-submit"),
    ("github.com", "https://github.com/settings/admin"),
    ("live.com", "https://account.live.com/closeaccount.aspx"),
    ("microsoft.com", "https://account.microsoft.com/services"),
    ("apple.com", "https://privacy.apple.com/"),
    ("discord.com", "https://support.discord.com/hc/en-us/articles/212500837"),
    ("amazon.com", "https://www.amazon.com/privacy/data-deletion"),
    ("amazon.com.tr", "https://www.amazon.com.tr/privacy/data-deletion"),
    ("reddit.com", "https://www.reddit.com/settings/account"),
    ("paypal.com", "https://www.paypal.com/myaccount/settings/"),
    ("steampowered.com", "https://help.steampowered.com/en/wizard/HelpDeleteAccount"),
    ("twitch.tv", "https://www.twitch.tv/user/delete-account"),
    ("tiktok.com", "https://www.tiktok.com/setting"),
    ("pinterest.com", "https://www.pinterest.com/settings/account-settings"),
    ("dropbox.com", "https://www.dropbox.com/account/delete"),
    ("adobe.com", "https://account.adobe.com/privacy"),
];

/// The account page of the service `url` belongs to, if it is a known one.
pub fn closing_page(url: &str) -> Option<&'static str> {
    let host = host_key(url)?;
    PAGES
        .iter()
        // A sub-domain belongs to its service; the longest match wins.
        .filter(|(domain, _)| host == *domain || host.ends_with(&format!(".{domain}")))
        .max_by_key(|(domain, _)| domain.len())
        .map(|(_, page)| *page)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_service_and_not_a_lookalike() {
        assert_eq!(closing_page("https://www.netflix.com/browse"), Some("https://www.netflix.com/cancelplan"));
        assert_eq!(closing_page("https://music.amazon.com.tr/"), Some("https://www.amazon.com.tr/privacy/data-deletion"));
        assert_eq!(closing_page("https://netflix.com.example.net/"), None);
        assert_eq!(closing_page("https://notnetflix.com/"), None);
        assert!(PAGES.iter().all(|(_, page)| page.starts_with("https://")));
    }
}
