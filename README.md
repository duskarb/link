# Lacuna

An English-language index of URLs and their conversations. Visitors can browse links, open previews, and read comments. Registered users can share links, add comments, and edit or delete their own comments. Sharing an existing URL opens its conversation. A title and an opening comment are optional.

## Run

Use Node 24+, run `npm ci`, and copy `.env.example` to `.env.local`. Set the Supabase URL and publishable key. Run `npm run dev` for development or `npm run build` for static hosting. Serve `dist/` through Cloudflare Workers Static Assets. A fresh checkout requires the two public environment settings at build time.

The UI uses semantic HTML, CSS, and browser JavaScript with the Supabase client. The typeface and license are in `public/fonts/`.

## Database and Auth

On a new project, apply `supabase/schema.sql`, `supabase/invited-members.sql`, `supabase/public-reading.sql`, and `supabase/gallery.sql` in order, then apply the SQL files in `supabase/migrations/` in version order. Comment URLs are registered with the comment in one transaction. Public detail pages show up to three destinations mentioned in the conversation, or recent links when none were mentioned. The final access policy allows public reading and registered writers. Keep email signup enabled. Set the Auth site URL and allowed redirects to the deployed origin before sharing the site.

## Profiles and collections

A registered member can claim a public profile at `#@handle` with a name and a short bio. Links they share are recorded against them and gathered on the profile. Collections group any link, their own or someone else's, so saving another member's work and bundling a theme are the same action; each has a public page at `#c/<id>`. Profiles, collections and their membership are world-readable; only the owner can edit. In keeping with the site, no counts of views or likes are shown.

Sign up with an email and password, confirm the email if prompted, and log in. Operators can review reports in the Supabase dashboard.

The initial 26 links, titles, and creator credits are from the [Soft Coding Club archive](https://softcodingclub.vercel.app/). The gallery caches screenshots and available site icons.
