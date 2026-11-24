// The one address people write to: questions, takedown requests, privacy matters.
// Change it here and only here. The footer of the welcome page and the Terms and Privacy
// pages all read it: any <a data-contact> becomes a mailto link (its value, if any, is the
// subject line), and any element with data-contact-text shows the address itself.
// The mailbox has to exist before this goes live (domain email forwarding is enough).
const CONTACT_EMAIL = "hello@lakuna.app";

for (const el of document.querySelectorAll("[data-contact], [data-contact-text]")) {
  if (el.hasAttribute("data-contact")) {
    const subject = el.getAttribute("data-contact");
    el.href = `mailto:${CONTACT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
  }
  if (el.hasAttribute("data-contact-text")) el.textContent = CONTACT_EMAIL;
}
