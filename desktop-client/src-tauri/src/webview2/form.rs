//! Whether the page in front was asked for by sending a form. Loading such a page again sends the form again: an order,
//! a payment or a notice goes out twice. So nothing that KUZGUN does by itself may load it again.

use super::*;
use std::collections::HashSet;

thread_local! {
    /// Pages in front that a form led to. Webviews live on one thread, and this is only asked there.
    static SENT: RefCell<HashSet<String>> = RefCell::default();
}

/// A form led to the page this pane shows.
pub(super) fn sent(pane: &str) -> bool {
    SENT.with(|s| s.borrow().contains(pane))
}

/// How one pane came to what it shows.
pub struct Form {
    pane: String,
    /// The address last gone to, and whether the page before it was a form's answer.
    going: RefCell<(String, bool)>,
}

/// A request is named without the place in the page.
fn asked_for(url: &str) -> &str {
    url.split('#').next().unwrap_or(url)
}

impl Form {
    pub fn new(pane: &str) -> Self {
        Self { pane: pane.to_string(), going: RefCell::default() }
    }

    fn set(&self, on: bool) {
        SENT.with(|s| if on { s.borrow_mut().insert(self.pane.clone()) } else { s.borrow_mut().remove(&self.pane) });
    }

    pub(super) fn begun(&self, url: &str) {
        self.going.replace((asked_for(url).to_string(), sent(&self.pane)));
        self.set(false);
    }

    /// A frame may send a form of its own; that is not how the page came here.
    pub(super) fn requested(&self, url: &str, method: &str) {
        if method.eq_ignore_ascii_case("POST") && self.going.borrow().0 == asked_for(url) {
            self.set(true);
        }
    }

    /// The way led nowhere (it became a download, or was stopped): the page before it is still there.
    pub(super) fn stayed(&self) {
        self.set(self.going.borrow().1);
    }

    pub(super) fn sent(&self) -> bool {
        sent(&self.pane)
    }
}

impl Drop for Form {
    fn drop(&mut self) {
        // The thread may be ending too.
        let _ = SENT.try_with(|s| s.borrow_mut().remove(&self.pane));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_form_that_led_to_this_page_counts() {
        let form = Form::new("t1");
        form.begun("https://shop.example/pay#top");
        form.requested("https://ads.example/x", "POST");
        assert!(!form.sent(), "a frame's own form");
        form.requested("https://shop.example/pay", "GET");
        assert!(!form.sent());
        form.requested("https://shop.example/pay", "POST");
        assert!(form.sent() && !sent("t2"));
        // A file was fetched from the answer: it is still the answer that stands there.
        form.begun("https://shop.example/invoice.pdf");
        form.stayed();
        assert!(form.sent());
        // The answer sent the page on, as shops do: that address can be asked for as often as one likes.
        form.begun("https://shop.example/thanks");
        form.requested("https://shop.example/thanks", "GET");
        assert!(!form.sent());
        form.begun("https://shop.example/pay");
        form.requested("https://shop.example/pay", "POST");
        drop(form);
        assert!(!sent("t1"), "nothing is left of a closed tab");
    }
}
