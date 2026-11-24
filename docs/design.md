# Design system

Lakuna is a quiet frame for other people's work. The works bring their own colour and type, so the interface uses one face, one weight, ink, one grey and hairlines. Hierarchy comes from order, size, space and grey, never from bold or colour.

Everything below is defined as a custom property at the top of `src/style.css`. Change a value there, not where it is used. Any value in the stylesheet that is not a token is one of the following:

- an optical nudge, in em or under 3px;
- part of the invitation card, which is a drawing of `public/og-invite.png` and keeps its own warm colours, sizes and shadow;
- part of the browser windows under How it works on the welcome page, a drawing around stills of the site (`public/welcome/`);
- a file-kind colour (Docs blue, Sheets green and so on). These are the makers' own colours and the only colour the site draws.

`public/legal.css` is served apart from the app's stylesheet. It copies the same values and must be kept in step by hand. `public/manifesto.css` is the one page set in ink, after the tone of aside.com/manifesto: near-black ground, Overused Grotesk at one size (17px), headings set apart only by weight and capitals, its own on-ink greys, and the founder's signature (`public/signature.png`, drawn in the on-ink paper colour). The OG cards in `api/_og/cards.js` are pictures, and their greys (`#76776f`, `#d9d9d4`, `#f3f3f0`) are a little off the tokens. Align them the next time a card template changes, and bump `CARD_VERSION`.

## Tokens

| Group | Tokens | Rule |
| --- | --- | --- |
| Colour | `--paper` `--ink` `--ink-hover` `--muted` `--edge` `--rule` `--mat` `--night` `--scrim` `--glass` `--muted-on-ink` `--rule-on-ink` | Text is `--ink` or `--muted`, nothing else. `--edge` outlines things you act on (fields, outlined buttons, link underlines). `--rule` only divides. `--mat` is the surface under something (empty covers, hovers, panels, the paste field). `--glass` is the frosted top bar, which has no line under it. The welcome page's footer is the one dark band: paper text on `--ink`, with `--muted-on-ink` for quiet text and `--rule-on-ink` for its rule. |
| Type | `--text-xs` … `--text-3xl`, `--leading*`, `--weight-strong`, `--mono` | The app is all `--text-m`. The welcome, invitation and first-step pages step up to `--text-l`/`--text-xl`, with one `--text-2xl` statement or `--text-3xl` headline. Addresses are `--mono` at `--text-s`. |
| Space | `--space-1` (4px) … `--space-9` (64px), `--gutter` | A 4px scale. Fluid gaps use `clamp()` with ends on the same scale. |
| Shape | `--radius-control` `--radius-s` `--radius-m` `--radius-l` | See below. |
| Depth | `--shadow-field` `--shadow-picture` `--shadow-float` `--hairline` | Most things are flat and separated by rules. Shadows go only on what floats: menus and the + button (`float`), the large share and invite fields (`field`), and pictures on the welcome page (`picture`). |
| Layers | `--z-menu` < `--z-header` < `--z-fab` < `--z-overlay` < `--z-notice` | Small numbers (1–4) are only for stacking inside a cover. |
| Motion | `--ease-out`, `--duration-fast/-/-slow` | Fades and slow scale-ups only. Respect `prefers-reduced-motion`. |
| Measures | `--header-h` `--bar-h` `--control-h` `--ib-size` `--icon-size` `--page-max` `--welcome-max` | The link page computes its one-screen heights from these. |

Breakpoints, which media queries cannot read from tokens: phones ≤ 540px, phones and tablets ≤ 800px, narrow phones ≤ 380px, and `(pointer: coarse)` for 39px touch rows.

## Shape

- **Control shape (`--radius-control`, a pill):** anything you press that holds words, any one-line field that holds its own button, the round + button on phones, and the nudge bar.
- **Small square (`--radius-s`, 4px):** boxes you type longer text into (form fields, the comment box), icon buttons, menu rows, the address bar.
- **`--radius-m` (8px):** pictures inside cards, menus, the notice.
- **`--radius-l` (16px):** panels and dialogs.

To give every control square corners instead, set `--radius-control: 4px`. Buttons inside fields follow it automatically.

## Components

| Class | Use |
| --- | --- |
| `.btn` + `.btn-primary` | The one thing to do on this screen. At most one in view. |
| `.btn` + `.btn-outline` | The other way (Log in beside Join). |
| `.btn-l`, `.btn-block` | Larger (invitation), full width (dialog submit). |
| `.link`, `.link.quiet` | Anything quieter than a button: underlined, ink or grey. |
| `.ib`, `.ib-fill` | Icon button, 32px, with `aria-label` and `title`. `.ib-fill` is the send button in the comment box. |
| `.i` | An icon from the one sprite in `index.html`: 24-unit drawing, 1.5 stroke, 18px. |
| form `input`, `textarea` | Box fields with a label above. |
| `.control-field` | One line plus its button: invite code, first website. Add `.control-field-flat` in bars and dialogs (top bar, invitation link). |
| `.badge`, `.badge-quiet`, `.kind` | A count on a button; progress towards something (`1/3`); a file kind on a cover. |
| `.nudge` | A one-line floating bar, pill-shaped, for something waiting on the member: its action and a × to close it. It stays until the thing is done or closed (today: an invitation link nobody has copied, sent or used yet). |
| `.meter` | A row of marks for a small number: places left on an invitation link, websites shared towards one. |
| `.tabs`, `.menu` (in `details.more`), `dialog`, `#notice` | Tabs, the More menu, dialogs, the passing notice. |
| `.cover` (+ `.stack`, `.mini`, `[data-kind]`, `[data-record]`) and `.item` | A work's picture or running page, and the card around it. |

## Adding something

1. Use an existing component before writing a new rule.
2. If a new rule needs a colour, size, space, radius, shadow or layer, use a token. If no token fits, add one here and in `:root`, with a comment saying what it is for.
3. Put component rules in part 3 of the stylesheet and page layout in part 4. Page rules may place and size components but should not restyle them.
