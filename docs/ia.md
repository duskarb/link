# Information architecture

Agreed with the owner on 2026-11-23. Build new UI against this document. Wireframes are in `docs/ia/`; the full visual proposal is the artifact "Lakuna 정보 구조".

Principle: one link is one page. Everything else is a path to a link page, and the path you came by decides what ← → do.

## Objects

| Object | Rules |
| --- | --- |
| Link | One normalised URL = one page. States: running, refuses framing (shown as record), gone (kept as record). Sharers (accounts) are separate from the maker (a text credit, not an account). |
| Person `@handle` | Someone who shares. Profile lists their collections and the links they shared, each with their own share date. No follower or share counts. |
| Collection | An ordered set of any links, public only. Saving someone else's work and bundling a theme are the same action. Co-collected links feed recommendations. |
| Conversation | Belongs to one link. URLs written in a comment become links and connect to it. |

Never shown anywhere: views, likes, follower counts, share counts, comment counts, notification badges. No search box, no "All links" page, no follow, no personalised ranking.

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

Move from `#…` routes to real paths. Keep old `#<id>`, `#@handle`, `#c/<id>` and `#all` working by redirecting (`#all` → `/see/recent`).

## Navigation

- Top bar: logo (home) · own `@handle` · round `+` (share). Visitors see Log in and Sign up instead of the handle. No "All links".
- The top bar is sticky while scrolling. On the link page the top bar and the URL bar may merge into one line to give the frame more height.
- Log out exists only at the bottom of `/settings`, not in the bar or on the profile.
- Keyboard on a link page: ← → step through the current path, F fullscreen, Esc exits.

## Home and exploration

![home and exploration](ia/ia-explore.png)

The top of home is a link page for the most recently shared link, running at once. Below it are short rows (about 10 items, horizontal), all chosen by rules, the same for everyone:

1. 방금 공유됨: links ordered by their latest share event. A link appears once; a re-share moves it to the front with "@name가 다시 공유". Row title links to `/see/recent`.
2. 대화가 이어지는 곳: links ordered by their latest comment time (recency, never counts).
3. 새로 엮인 모음: collections by last update.
4. 기법으로 걷기: technique words from `analyze-links` (three.js, p5.js, shader, sound, camera, type…) as plain text. Each opens `/see/tech-<name>`.
5. 다시 꺼낸 링크: a few older links, reshuffled per visit.
6. 사라졌지만 남은 기록: links whose state is a record.

Show only rows that have content. Opening a link from a row sets the path to that row.

Three ways to move on:
- From a row: ← → follow the row order.
- From link to link: the Related tab on the link page groups collections containing this link, other links by the same sharers, similar techniques (`recommend_links`), and URLs mentioned in the conversation.
- Following a person or collection: their order from the start.

At the end of any path, → continues with the first Related link, so there is no dead end.

Path state lives in the URL, e.g. `/l/<id>?in=c/<id>`, `?in=@handle`, `?in=see/recent`. Without `in`, the path is `see/recent`.

## Link page

![link page](ia/ia-link-page.png)

- The live frame dominates: about 80% of the width on desktop. It runs immediately, with no Run button.
- URL bar above the frame: ← →, the URL (the only "open original" on the page), fullscreen, panel toggle.
- The right panel is narrow and collapsible. When collapsed, the frame fills the width. The panel holds the title, then key/value meta (만든 사람, 공유, 처음 공유, 기법, 상태), then actions (보내기, 모음에 담기, 신고, and 공유 취소 for own share), then tabs 대화 | 관련.
- One text size, no bold, hierarchy by order, spacing and muted colour only.
- Sharers are listed by name in share order, with the first marked (처음). A long list folds and expands on tap, never as a number.
- The row of next links under the frame is removed; next lives in ← → and the Related tab.
- Record state (frame refused or gone): the frame area shows the title, address and last picture. Open-original is still only the URL in the bar.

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

A visitor opening `/` gets an are.na-style scroll: a real link running live with one line (웹에 올린 작품을 링크로 나누는 곳), then three principles, each shown with a real example from the database (paste a URL and it opens here, no numbers, gone links stay as records). Then sign up, and below that the same exploration rows members see. Never use invented data. If there is too little real content, hide that block.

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
