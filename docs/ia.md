# Information architecture

Agreed with the owner on 2026-11-23. Build new UI against this document. Wireframes are in `docs/ia/`; the full visual proposal is the artifact "Lakuna 정보 구조".

Principle: one link is one page. Everything else is a path to a link page, and the path you came by decides what ← → do.

## Objects

| Object | Rules |
| --- | --- |
| Link | One normalised URL = one page. States: running, refuses framing (shown as record), gone (kept as record). Sharers (accounts) are separate from the maker (a text credit, not an account). |
| Person `@handle` | Someone who shares. Profile lists their collections and the links they shared, each with their own share date. On your own profile a Liked section (only you see it) gathers the links you liked, newest like first, and ← → walk it. No follower or share counts. |
| Collection | An ordered set of any links, public only. Saving someone else's work and bundling a theme are the same action. Co-collected links feed recommendations. |
| Conversation | Belongs to one link. URLs written in a comment become links and connect to it. |

Never shown anywhere: views, like counts, follower counts, share counts, comment counts, notification badges. A like is a private note to whoever shared a link: the member who gives it sees their own filled heart, the link's sharers hear of it under Activity and see who liked it (by name, never a number) on their own link page, and nobody else sees it. Likes never order or pick anything. No search box, no "All links" page, no follow, no personalised ranking.

## Sitemap

![sitemap](ia/ia-sitemap.png)

| Path | Page |
| --- | --- |
| `/` | Home. Member: link page of the most recently shared link, then exploration rows below. Visitor: the intro scroll first (see Visitors). |
| `/see/<row>` | One row expanded. `/see/recent` is the only full chronological record, grouped by month. |
| `/l/<id>` | Link page. Already exists with OG preview for messengers. |
| `/@<handle>` | Person. |
| `/c/<id>` | Collection, with "Play from start". |
| `/settings` | Profile, account, log out and delete at the bottom. |
| `/login`, `/signup`, `/terms`, `/privacy` | As now. |
| `/manifesto` | Why Lakuna exists, in English and Korean. A static page outside the app, linked from the visitor footer. |

Move from `#…` routes to real paths. Keep old `#<id>`, `#@handle`, `#c/<id>` and `#all` working by redirecting (`#all` → `/see/recent`).

## Navigation

- Top bar: logo (home) · own `@handle` · round `+` (share). Visitors see Log in and Sign up instead of the handle. No "All links".
- The top bar is sticky while scrolling. On the link page the top bar and the URL bar may merge into one line to give the frame more height.
- Log out exists only at the bottom of `/settings`, not in the bar or on the profile.
- Keyboard on a link page: ← → step through the current path, F fullscreen, Esc exits.

## Home and exploration

![home and exploration](ia/ia-explore.png)

Home is one vertical feed of links under three tabs, Mixed (default), Just shared (newest share first) and Collections (every collection that holds something, the one that last grew first; each shows its three latest works in one frame, its title, the keeper's note and @keeper · when it last grew, never how many works it holds). Mixed keeps the newest shares near the top, in a new order each time home is entered, and puts between them a work alike to the one before, an older one by chance, one being talked about and one just saved, each with its reason first in the meta line; it uses time, likeness and chance only, never counts, and the same rules apply to everyone (only the chance differs per visit). Each item is a still cover with one line under it: favicon and title, then credit · who shared it · when. The feed is for looking, so it has no buttons; conversation and Share are on the link page. Rules:

- A link appears once, at its latest share. A re-share moves it to the top with "@name shared it again" in the meta line, never a count.
- Desktop shows the feed as a grid, phones as one column. Nothing runs in the feed, because a work deserves its own page in full, and a page starting up while you scroll past it is noise.
- Techniques are not shown on the feed or the link page.
- Records (refused or gone) show their last picture and never run.
- Opening an item goes to its link page with the path `see/recent`. The feed loads more as you scroll.

The rows are no longer on home and are not linked from the link page; `/see/<row>` addresses still work. Related is at most two quiet lists: the collections holding the link, and "More like this" (the same sharers, alike works, addresses from the conversation, then recent shares when there are few).

The UI uses one line-icon set (24 grid, one stroke weight, drawn at one size). Every icon button carries its text label as tooltip and aria-label. The header keeps a "Paste a link to share" field; on phones it becomes a square + button. All UI copy is English.

Three ways to move on:
- From the feed or a `/see` row: ← → follow that order.
- From link to link: the Related tab on the link page groups collections containing this link, other links by the same sharers, similar techniques (`recommend_links`), and URLs mentioned in the conversation.
- Following a person or collection: their order from the start.

At the end of any path, → continues with the first Related link, so there is no dead end.

Path state lives in the URL, e.g. `/l/<id>?in=c/<id>`, `?in=@handle`, `?in=see/recent`. Without `in`, the path is `see/recent`.

## Link page

![link page](ia/ia-link-page.png)

- The live frame dominates: about 80% of the width on desktop. It runs immediately, with no Run button.
- URL bar above the frame: the URL (the only "open original" on the page), fullscreen, panel toggle. No arrows there, since they read as the browser's back and forward.
- The right panel is narrow and collapsible. When collapsed, the frame fills the width. The panel holds the title, then key/value meta (만든 사람, 공유, 처음 공유, 기법, 상태), then actions (보내기, 모음에 담기, 신고, and 공유 취소 for own share), then tabs 대화 | 관련.
- One text size, no bold, hierarchy by order, spacing and muted colour only.
- Sharers are listed by name in share order, with the first marked (처음). A long list folds and expands on tap, never as a number.
- The row of next links under the frame is removed; next lives in one "Next <title> →" line under the panel icons, the ← → keys, and the Related tab. Going back is the browser's own back.
- Record state (frame refused or gone): the frame area shows the title, address and last picture. Open-original is still only the URL in the bar.

On desktop the link page fits one screen: the page itself does not scroll. The work scrolls inside its frame, and the conversation and Related scroll inside the panel. On phones and tablets the page scrolls like any page, and a website shows as its picture first, as Are.na does: a site running in a small frame on a phone rarely works (no storage, desktop layouts, the scroll caught inside). Under the picture are Open site (the browser) and Run here (the frame, full screen; leaving full screen goes back to the picture). Players for video, Docs, Figma and the rest still play in place.

## Mobile

![mobile](ia/ia-mobile.png)

- The frame takes most of the first screen; below it, the title, then tabs 대화 | 관련 | 정보.
- The top bar shrinks to logo plus URL line. Share is a round `+` fixed bottom right.
- Leave a margin under the frame so frame scroll and page scroll do not fight.
- A web app manifest `share_target` makes Lakuna appear in the Android share sheet; iOS gets a Shortcut guide.

## Sharing

Start from `+`, by pasting a URL anywhere outside a text field, or from the phone share sheet. The share dialog has one URL field. Once a URL is pasted, the dialog shows its title and picture, an optional first comment, and a Share button. After sharing, the link page opens and runs.

### Same URL shared again

![re-share](ia/ia-reshare.png)

- Normalise before lookup. Treat these as the same URL: http and https, with and without `www.`, a trailing `/`, host case, tracking parameters (`utm_*`, `fbclid`, `gclid`, `ref`), and a plain `#fragment`. Keep fragments starting with `#/` or `#!` and all other query values. Resolve short links (bit.ly etc.) to the URL they land on.
- When the URL already exists, the dialog says "이미 있는 링크예요" with the title and "처음 공유 @first, date". The button becomes "나도 공유", next to "그냥 열기". The optional comment is posted into that page's conversation marked "공유하며".
- When the current user already shared it, the dialog says "이미 공유하신 링크예요" and offers only Open.
- On the link page, sharers are listed as "@a (처음), @b", and each sharer's note appears in the conversation with "공유하며".
- In 방금 공유됨 the link appears once, moved to the front by the latest share.
- Unsharing removes only your name. The page stays while any sharer or comment remains.
- Different URLs for the same work (github.io and a custom domain) stay separate pages for now. They connect through Related.

## Visitors (logged out)

![visitors](ia/ia-visitors.png)

A visitor opening `/` first sees one whole screen and nothing else, like are.na's front page: Log in in the corner, and in one centred column the mark, two sentences on what Lakuna is, and the way in (ask for an invite; members invite with a link). A quiet "How it works ↓" at the foot leads on; nothing below shows until you scroll. Below the fold: Shared lately first (up to twelve real works, each with who brought it and when, and Look around), then How it works in four parts side by side (share by address, talk beside the work, keep in collections, no numbers), each over a small real example from the database; then How to join in three steps (ask or open a member's link, share three websites, invite five); then a footer with what Lakuna is, every /see row under Look around, How it works, How invitations work, Ask for an invite, Terms, Privacy and the typeface. Never use invented data; an example with nothing real to show stays empty. A comment's author shows as its @handle, or "A member" where a visitor cannot see who wrote it.

A visitor can open five works. The page they arrived on always opens, because a link someone sent must never be blocked; works already seen stay open. A sixth shows a wall instead of the work: its cover held back and greyed, "Lakuna opens by invitation", a field to ask for an invite, Log in and Go back. Lists, profiles and collections stay open. Members never meet the wall.

A visitor arriving at `/l/<id>`, `/@handle` or `/c/<id>` sees that page directly. Anyone can view links and read comments. Sharing, commenting and collecting need an account.

## Page priorities

| Page | Purpose | Content order |
| --- | --- | --- |
| Home (visitor) | Understand by scrolling | live real work → principles → sign up → rows |
| Home (member) | See one work now, then choose a path | latest link running → rows |
| Link | Run the work, talk | frame → title, maker, sharers → actions → 대화 / 관련 |
| Row expanded | Follow one rule to the end | row name and rule → blocks (recent: month headers) |
| Person | Follow one person's taste | name, bio → collections → shared links |
| Collection | Walk a theme | title, description, owner → play from start → ordered blocks |
| Settings | Manage own account | profile → account → log out, delete |

## Decisions

- Member home opens the most recently shared link, with no per-user "seen" tracking.
- Technique words are used as rows and paths, as text only.
- Routes move from hash to real paths, and old hashes redirect.
- The maker stays a text credit (no maker pages yet).
- Collections are public only.
- Add a share target for the phone share sheet.
- No hand-picked editorial row for now.
- Different URLs for the same work are not merged for now.
