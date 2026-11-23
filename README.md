# Lakuna

Share a link and the web opens here. The structure follows `docs/ia.md`. Home is a feed of links by their latest share, a grid of still covers on desktop and one column on phones where the item in the middle of the screen runs, and records show their last picture. Rows chosen by rules (Just shared, Conversations going on, Collections lately, Walk by technique, From the archive, Gone, but kept) live at `/see/<row>` and `/see/recent` is the only full record in time order, by month. There is no all-links page, no search and no counts of any kind. Visitors can browse links and read comments. Registered users can share links, add comments, and edit or delete their own comments. Sharing an existing URL opens its conversation. Sharing asks only for the URL and an optional opening comment: the `analyze-links` function reads the page right away and fills the title and cover from its Open Graph or Twitter tags, its `<title>`, or oEmbed for YouTube and Vimeo. It replaces only the host-name placeholder title and an empty cover. The share form does not wait for that: it first asks `api/preview.js` (a Vercel function, no keys) for the page's title and image and sends them with the share, and cards of links still showing the host name read the same endpoint while people browse. Links that still lack a title or cover are read again at most hourly, a few at a time while people browse; to fill them all at once, run the rebuild call described below. Cards and detail pages of sites with no preview image show a screenshot of the page taken after its scripts run (Microlink, falling back to WordPress mShots), so apps that render in the browser are shown as visitors see them.

## Run

Use Node 24+, run `npm ci`, and copy `.env.example` to `.env.local`. Set the Supabase URL and publishable key. Run `npm run dev` for development or `npm run build` for static hosting. Serve `dist/` through Cloudflare Workers Static Assets. A fresh checkout requires the two public environment settings at build time.

The UI uses semantic HTML, CSS, and browser JavaScript with the Supabase client. The typeface and license are in `public/fonts/`.

## Database and Auth

On a new project, apply `supabase/schema.sql`, `supabase/invited-members.sql`, `supabase/public-reading.sql`, and `supabase/gallery.sql` in order, then apply the SQL files in `supabase/migrations/` in version order. Comment URLs are registered with the comment in one transaction. Public detail pages show up to three destinations mentioned in the conversation, or recent links when none were mentioned. The final access policy allows public reading and registered writers. Keep email signup enabled. Set the Auth site URL and allowed redirects to the deployed origin before sharing the site.

## Pages, paths and sharing

Every page has a real path: `/l/<id>` (a link), `/see/<row>`, `/@handle`, `/c/<id>`, `/settings`, `/login`, `/signup`. `vercel.json` sends every other path to `index.html`; old `#<id>`, `#@handle`, `#c/<id>` and `#all` addresses are rewritten to the new paths on arrival. The link page's `?in=` remembers the path you came by (`see/<row>`, `c/<id>`, `@handle`), and a "Next" line in the panel (or the ← → keys) walks it; at its end → continues with the first link under Related (same sharers, similar techniques from `recommend_links`, addresses mentioned in the conversation; collections holding the link are listed above them).

A link runs in a sandboxed frame about four fifths of the page wide, or through its host's player for YouTube, Vimeo, Instagram posts and reels, Google Docs, Sheets, Slides, Forms and Drive, Figma, CodePen and PDFs. The address bar above it is the only way to open the original; it also holds full screen (F, Esc) and the toggle for the narrow panel (title; one meta line of credit, sharers and date; icons for Send and Save, with Report and Remove my share under More; then Conversation | Related). Buttons are icons from one line set with their labels as tooltips. On phones the work fills most of the first screen. A site that refuses to be framed (its `X-Frame-Options` or CSP `frame-ancestors`, recorded by the page reader, or a short list of known hosts) and a page the reader could not reach are shown as a record: title, address and the last picture.

Sharing is the "Paste a link to share" field in the top bar (a square + fixed at the bottom on phones), pasting a web address anywhere outside a text field, or the Android share sheet (`public/manifest.webmanifest` has a `share_target` that opens `/share`). Addresses are compared after `linkKey` in `src/links.js` drops the scheme, a leading `www.`, host case, a trailing slash, `utm_*`/`fbclid`/`gclid`/`ref` and plain `#fragments` (`#/` and `#!` routes stay); short links are followed through `api/preview.js` to where they land. An address that is already here shows "Already here" with its first sharer and Share it too / Just open it; your own shows "You already shared this". Sharing again adds you to the sharers, moves the link to the top of the feed, and an optional note lands in the conversation marked "while sharing". A sharer can remove their own share (`unshare_link`); the page goes only when no sharer and nobody else's comment remains. Send opens the phone's share sheet or copies `/l/<id>`; for messenger crawlers (by user agent) `vercel.json` sends that address to `api/l.js`, which answers with the link's Open Graph and Twitter tags. Collections (`/c/<id>`) and profiles (`/@handle`) have their own Send and are answered the same way. The preview picture is drawn on request by `api/og.js` from the templates in `api/_og/cards.js`: the work's own picture large, its title, Made by and Shared by kept apart, and the [lakuna] mark, in black and white with no counts. Korean glyphs come from Google Fonts' Noto Sans KR, cut to the characters on the card; the Latin face is Overused Grotesk at weight 400 (`api/_og/grotesk-400.ttf`). Cards are cached for a day; bump `CARD_VERSION` in `api/l.js` after changing a template so messengers fetch the new one.

Apply `supabase/migrations/20261123140000_shares_and_frames.sql` and redeploy `analyze-links` for sharers and frame records. Until then the site keeps working with one sharer per link and the known-hosts list.

## Profiles and collections

A registered member can claim a public profile at `/@handle` with a name and a short bio. Links they share are recorded against them and gathered on the profile. Collections group any link, their own or someone else's, so saving another member's work and bundling a theme are the same action; each has a public page at `/c/<id>`. Profiles, collections and their membership are world-readable; only the owner can edit. In keeping with the site, no counts of views or likes are shown.

Sign up with an email, first and last name, a handle, and a password entered twice, and accept the Terms and Privacy Policy (`public/terms.html`, `public/privacy.html`, still drafts). The newsletter opt-in is optional. The database creates the member's profile from these details when the account is created and keeps consent in a private table. Confirm the email if prompted, and log in. Operators can review reports in the Supabase dashboard.

The initial 26 links, titles, and creator credits are from the [Soft Coding Club archive](https://softcodingclub.vercel.app/). The gallery caches screenshots and available site icons.

## Related works

Each detail page lists up to six works that resemble it in content, with the reason shown under each card: shared techniques (three.js, p5.js, WebGL, shaders, sound, camera input and so on), shared words from the page, or the same site. Works are never ranked by views, likes or other activity.

The `analyze-links` Supabase Edge Function reads each shared page once. It records the page's words and description, and it detects techniques in its markup, inline code, script URLs and up to four of its script bundles. It then stores each work's twelve closest works in `link_similar`. Pages that cannot be read still relate through their title and URL. No paid API or key is needed.

Apply `supabase/migrations/20261123120000_similar_works.sql`, then deploy the function with `supabase functions deploy analyze-links --no-verify-jwt`. The detail page calls it the first time someone opens a work that has not been read yet. Each call also reads up to six other links that are waiting, so links added from comments are covered too. To read every existing link and recompute all relations at once, set the `ANALYZE_REBUILD_SECRET` function secret and send `POST` with `{"rebuild": true}` and the `x-rebuild-secret` header. Repeat until the response lists no analysed links.

Collections connect works too. `public.recommend_links(link_id, limit)` (migration `20261123130000_recommendations.sql`) returns one ranked list that blends two signals. The first is works that people saved in the same collections: each person counts once, and the count is normalised by how widely each work is collected, so widely collected works are not pushed everywhere. The second is the machine similarity above. The collection signal gains weight as more people collect the work (collectors ÷ (collectors + 3)), so machine similarity fills the gaps early on and saved connections take over as they accumulate. In the browser, `recommendations(client, linkId, columns, limit)` in `src/similar.js` calls it and returns the link rows with their reasons. The detail page shows the result as Related works.

Run the tests with `node --test src/*.test.js`.

## Invitations

Sign-up is by invitation. Apply `supabase/migrations/20261123170000_invite_codes.sql`: it creates fifty single-use codes (like `LKN-7Q4M-X2PA`) in `link_private.invite_codes`, and from then on a new account needs one. Until it is applied, sign-up stays open. List the codes and who used them in the SQL editor:

```sql
select c.code, c.note, c.used, c.max_uses, r.user_id
from link_private.invite_codes c left join link_private.invite_redemptions r using (code)
order by c.created_at;
```

Add a code with `insert into link_private.invite_codes(code, note, max_uses) values ('LKN-FRIENDS', 'for the studio', 5);`. People without a code can leave an email on the welcome page; read them with `select * from public.invite_requests order by created_at desc;`. Accounts invited from the Supabase dashboard need no code. A member who has shared three works receives one invitation link good for five people (migration `20261123180000_shared_invite_links.sql`), listed under Settings → Invitations as `/invite/LKN-7Q4M-X2PA`; the same migration makes one owner link good for fifty (`select code from link_private.invite_codes where note = 'owner link';`). That address opens an invitation card; messengers show `public/og-invite.png` as its preview.

