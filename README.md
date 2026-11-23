# Lakuna

Share a link and the web opens here. The home page opens one link large, live, with its conversation beside it and the next links to see in one row below; every link page has the same shape. The grid of every link is one step back, at `#all`. No views, likes or other counts are shown. Visitors can browse links and read comments. Registered users can share links, add comments, and edit or delete their own comments. Sharing an existing URL opens its conversation. Sharing asks only for the URL and an optional opening comment: the `analyze-links` function reads the page right away and fills the title and cover from its Open Graph or Twitter tags, its `<title>`, or oEmbed for YouTube and Vimeo. It replaces only the host-name placeholder title and an empty cover. The share form does not wait for that: it first asks `api/preview.js` (a Vercel function, no keys) for the page's title and image and sends them with the share, and cards of links still showing the host name read the same endpoint while people browse. Links that still lack a title or cover are read again at most hourly, a few at a time while people browse; to fill them all at once, run the rebuild call described below. Cards and detail pages of sites with no preview image show a screenshot of the page taken after its scripts run (Microlink, falling back to WordPress mShots), so apps that render in the browser are shown as visitors see them.

## Run

Use Node 24+, run `npm ci`, and copy `.env.example` to `.env.local`. Set the Supabase URL and publishable key. Run `npm run dev` for development or `npm run build` for static hosting. Serve `dist/` through Cloudflare Workers Static Assets. A fresh checkout requires the two public environment settings at build time.

The UI uses semantic HTML, CSS, and browser JavaScript with the Supabase client. The typeface and license are in `public/fonts/`.

## Database and Auth

On a new project, apply `supabase/schema.sql`, `supabase/invited-members.sql`, `supabase/public-reading.sql`, and `supabase/gallery.sql` in order, then apply the SQL files in `supabase/migrations/` in version order. Comment URLs are registered with the comment in one transaction. Public detail pages show up to three destinations mentioned in the conversation, or recent links when none were mentioned. The final access policy allows public reading and registered writers. Keep email signup enabled. Set the Auth site URL and allowed redirects to the deployed origin before sharing the site.

## The stage, sharing and records

A link opens live in a sandboxed frame, or through its host's player for YouTube, Vimeo, Instagram posts and reels, Google Docs, Sheets, Slides, Forms and Drive, Figma, CodePen and PDFs. A site that refuses to be framed (its `X-Frame-Options` or CSP `frame-ancestors`, recorded by the page reader, or a short list of known hosts) and a page the reader could not reach are shown as a record: title, address and the last picture, with a button to open the original.

Sharing is the round + in the header (fixed at the bottom on phones), or pasting a web address anywhere outside a text field. The same URL is one page: sharing it again adds you to its sharers, who are listed as "Shared by"; the maker, when known, is credited separately. A sharer can remove their own share (`unshare_link`). The page goes when its last sharer leaves, unless someone else has commented there; then it stays, without a sharer. "Send" on a link page opens the phone's share sheet or copies the link's own address, `/l/<id>`. On Vercel, `vercel.json` sends that address to `api/l.js`, which answers with a small page carrying the link's title and picture in its Open Graph and Twitter tags, so KakaoTalk and other messengers preview the work, and sends browsers on to `#<id>`. Older `#<id>` links keep working.

Apply `supabase/migrations/20261123140000_shares_and_frames.sql` and redeploy `analyze-links` for sharers and frame records. Until then the site keeps working with one sharer per link and the known-hosts list.

## Profiles and collections

A registered member can claim a public profile at `#@handle` with a name and a short bio. Links they share are recorded against them and gathered on the profile. Collections group any link, their own or someone else's, so saving another member's work and bundling a theme are the same action; each has a public page at `#c/<id>`. Profiles, collections and their membership are world-readable; only the owner can edit. In keeping with the site, no counts of views or likes are shown.

Sign up with an email, first and last name, a handle, and a password entered twice, and accept the Terms and Privacy Policy (`public/terms.html`, `public/privacy.html`, still drafts). The newsletter opt-in is optional. The database creates the member's profile from these details when the account is created and keeps consent in a private table. Confirm the email if prompted, and log in. Operators can review reports in the Supabase dashboard.

The initial 26 links, titles, and creator credits are from the [Soft Coding Club archive](https://softcodingclub.vercel.app/). The gallery caches screenshots and available site icons.

## Related works

Each detail page lists up to six works that resemble it in content, with the reason shown under each card: shared techniques (three.js, p5.js, WebGL, shaders, sound, camera input and so on), shared words from the page, or the same site. Works are never ranked by views, likes or other activity.

The `analyze-links` Supabase Edge Function reads each shared page once. It records the page's words and description, and it detects techniques in its markup, inline code, script URLs and up to four of its script bundles. It then stores each work's twelve closest works in `link_similar`. Pages that cannot be read still relate through their title and URL. No paid API or key is needed.

Apply `supabase/migrations/20261123120000_similar_works.sql`, then deploy the function with `supabase functions deploy analyze-links --no-verify-jwt`. The detail page calls it the first time someone opens a work that has not been read yet. Each call also reads up to six other links that are waiting, so links added from comments are covered too. To read every existing link and recompute all relations at once, set the `ANALYZE_REBUILD_SECRET` function secret and send `POST` with `{"rebuild": true}` and the `x-rebuild-secret` header. Repeat until the response lists no analysed links.

Collections connect works too. `public.recommend_links(link_id, limit)` (migration `20261123130000_recommendations.sql`) returns one ranked list that blends two signals. The first is works that people saved in the same collections: each person counts once, and the count is normalised by how widely each work is collected, so widely collected works are not pushed everywhere. The second is the machine similarity above. The collection signal gains weight as more people collect the work (collectors ÷ (collectors + 3)), so machine similarity fills the gaps early on and saved connections take over as they accumulate. In the browser, `recommendations(client, linkId, columns, limit)` in `src/similar.js` calls it and returns the link rows with their reasons. The detail page shows the result as Related works.

Run the tests with `node --test src/*.test.js`.
