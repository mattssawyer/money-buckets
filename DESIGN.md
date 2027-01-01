---
name: Money Buckets
description: A Conscious Spending Plan that keeps itself up to date, drawn in black ink on white paper.
colors:
  fixed-costs-blue: "#2a78d6"
  investments-violet: "#9b66f8"
  savings-green: "#1baf7a"
  guilt-free-orange: "#ff9226"
  ink: "#171717"
  ink-secondary: "#666666"
  ink-subdued: "#9e9e9e"
  ink-inverse: "#ffffff"
  canvas: "#fcfcfc"
  sidebar: "#f1f1f1"
  dot: "#d8d8d8"
  dot-strong: "#a7a7a7"
  soon: "#8a4b00"
  soon-surface: "#ffefd2"
  success-surface: "#dcf5e7"
  tile: "#2f2f34"
  surface: "#ffffff"
  inset: "#f3f3f3"
  inset-hover: "#ebebeb"
  not-counted-gray: "#cfcfcf"
  success: "#0b7a45"
  danger: "#c91313"
  danger-surface: "#fff1f0"
  danger-border: "#ffdedb"
  divider: "rgb(11 11 11 / 8%)"
  ring: "rgb(11 11 11 / 8%)"
  card-ring: "rgb(11 11 11 / 6%)"
  control-border: "rgb(11 11 11 / 10%)"
typography:
  display:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 600
    lineHeight: 1.15
    fontFeature: "tnum"
  headline:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
  caption:
    fontFamily: "Hanken Grotesk Variable, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  swatch: "2px"
  chip: "0.5rem"
  control: "0.625rem"
  container: "1rem"
  pill: "999px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "0.75rem"
  lg: "1rem"
  card: "1.25rem"
  page: "1.5rem"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ink-inverse}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
  button-primary-hover:
    backgroundColor: "#242424"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
  button-secondary-hover:
    backgroundColor: "#f7f7f7"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.container}"
    padding: "1.125rem 1.25rem 1.25rem"
  input-compact:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.chip}"
    padding: "0.375rem 0.625rem"
  tooltip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ink-inverse}"
    rounded: "{rounded.chip}"
    padding: "0.5rem 0.65rem"
  switch-on:
    backgroundColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    width: "2.25rem"
    height: "1.25rem"
  switch-off:
    backgroundColor: "{colors.not-counted-gray}"
    rounded: "{rounded.pill}"
  payee-icon:
    backgroundColor: "{colors.inset}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.pill}"
    size: "2rem"
---

# Design System: Money Buckets

## Overview

**Creative North Star: "The Quiet Ledger"**

Money Buckets is black ink on white paper. Almost everything is a neutral: near-black type, white cards on a pale page, a slightly deeper sidebar, gray secondary text, hairline dividers. Color is kept for one job, which is showing where money goes. The four bucket colors (fixed costs, investments, savings, guilt-free spending) are the main hues, and the sidebar keeps them in view on every page. Merchant logos bring their own. Success green, the amber of something due soon and danger red show up only when they carry meaning. Because there's so little color, a bucket color tells you something every time it appears.

The feel is calm and crafted. Calm means nothing shouts: going over plan is said in plain black, not red. Explanations sit behind an info tooltip instead of filling the screen, and the page only moves when data arrives or you point at something. Crafted means the small things line up. Money uses tabular figures. Type sizes come from one scale. Hairlines are alpha black so they read the same on any surface. Heading rows keep their height while a button or select loads in, so nothing jumps. Density is moderate: there's room to breathe, but it's a working tool, not a landing page.

Future screens should not drift toward bank-app blue (corporate blue headers or brand chrome) or a crypto/neon dashboard (dark glow, flashy charts). The blue in this system belongs to fixed costs and nothing else.

**Key Characteristics:**
- Neutral gray scale with near-black as the primary "accent"; color reserved for buckets and meaning
- One font (Hanken Grotesk) on one type scale, set plainly: close to normal letter spacing and no oversized figures
- White cards with a crisp edge and a soft shadow on a #fcfcfc page
- A full sidebar with the buckets and accounts nested in it, on small glossy tiles
- Cards for the figures that lead a page; lists sit straight on the page under a ruled heading
- One memorable drawing per card (the dotted timeline, the bucket ring, the plain bar) and very few words around it
- Tabular figures for every amount
- The same layout at every size: a left sidebar on desktop becomes a narrow rail on small laptops and a bottom tab bar on phones, and big dialogs become full-screen sheets

## Colors

A white ledger with four bucket inks. Neutrals do almost all the work, and color always stands for something.

### Primary
- **Ink** (`ink`): the primary color. Body text, headings, primary buttons, the on state of switches, the active nav marker, focus outlines and the tooltip background. The app has no brand hue. Near-black is the accent.

### Secondary
The four bucket colors work as a single categorical set. The blue and violet are the closest pair for people with red-green color blindness, so a bucket's name is always beside its color. Spending views (Home, transaction lists) order buckets fixed costs, guilt-free, savings, investments, the server's order, and so does the Spending Plan page. The plan's editor asks for them as fixed costs, investments, savings, then guilt-free, which is what's left.
- **Fixed-costs Blue** (`fixed-costs-blue`): fixed costs everywhere they're charted or tagged, and nothing else. On the Investments page bank accounts are drawn in ink and loans in gray, so blue keeps its one meaning.
- **Investments Violet** (`investments-violet`): the investments bucket, and investment accounts on the Investments page.
- **Savings Green** (`savings-green`): the savings bucket.
- **Guilt-free Orange** (`guilt-free-orange`): guilt-free spending, including its bar on Home and its band on the Spending Plan page.

### Tertiary
Status colors, used only when they mean something:
- **Success** (`success`): money coming in, such as inflow amounts in transaction lists. It is dark enough to read as small text on white.
- **Soon** (`soon`, `soon-surface`): the tag on a payment due within three days. Pay has the same tag in Success on `success-surface`, and later payments a gray one.
- **Danger** (`danger`, `danger-surface`, `danger-border`): real errors and destructive actions, such as failed loads and account deletion.

### Neutral
- **Canvas** (`canvas`): the page background, a shade off white. Cards stand forward by their edge and shadow.
- **Sidebar** (`sidebar`): the rail’s surface, and side panels inside dialogs. The full sidebar has a faint warm-to-cool wash instead (`--app-sidebar-wide`), so it reads as a place of its own.
- **Dot** (`dot`, `dot-strong`): the days under a balance. Decoration only. The stronger one marks the current pay period.
- **Tab bar and title bar**: canvas at 86% with a blur, on phones.
- **Surface** (`surface`): cards, dialogs, popovers, and the switch knob.
- **Inset** (`inset`, `inset-hover`): recessed areas inside a card, such as payee icon fallbacks, progress tracks, the switch's off state and hovered nav icons. Skeletons use inset too.
- **Ink Secondary** (`ink-secondary`): meta lines, captions, secondary labels and inactive nav.
- **Ink Subdued** (`ink-subdued`): decoration only, such as placeholder marks and the "Not sorted yet" bucket color. At 2.7:1 on white it's too faint for anything that has to be read; use Ink Secondary for text and icons.
- **Not-counted Gray** (`not-counted-gray`): excluded transactions and money coming in, which sit outside the plan's buckets.
- **Hairlines** (`divider`, `ring`, `control-border`): alpha black at 8%, 8% and 10%, used for list dividers, card rings and control borders. Because they're alpha, they work on canvas, surface and inset alike.

### Named Rules
**The Ink Is the Accent Rule.** Primary actions, selection and focus are near-black. Don't add a brand hue to make buttons, links or active states "pop".

**The Bucket Color Rule.** The four bucket colors mean their buckets and nothing else. Never use Fixed-costs Blue as a link color, Savings Green as a generic success, or Guilt-free Orange as a warning. Each bucket keeps its color on every chart, legend, tag and bar. A bucket’s tile in the sidebar is its color; every other tile is black. Payee icons are the merchant’s logo or gray; the dot beside the bucket's name carries the color.

**The Plain Over Rule.** Going over a plan target is said in words, in Ink, never in red. Danger is for errors and destructive actions only.

## Typography

**Display Font:** Hanken Grotesk Variable (with system-ui, sans-serif)
**Body Font:** Hanken Grotesk Variable
**Label/Mono Font:** none distinct. Figures use Hanken Grotesk with tabular numerals.

**Character:** One plain, slightly warm grotesque at every level. Hierarchy comes from size and weight (400 to 600), not from a second typeface or squeezed letters. Page titles are 600 at -0.015em, card and dialog titles 600 at -0.01em, and everything else, big figures above all, keeps the font's own spacing.

The root size scales with the viewport: `clamp(14px, 0.5vw + 7.5px, 17px)`, about 15px on laptops and 17px on large desktops. At 900px and below it's 16px and the scale is a step larger, for a screen held in a hand: rows 16px, meta lines 13px and tab labels 11px, which is the smallest text on a phone. Every size below is in rem, so it follows the root. All font sizes come from the `--text-*` scale in `frontend/src/assets/main.css`. The big steps shrink at 900px and below.

### Hierarchy
- **Display**: big money figures. There are two steps: figures inside a card, such as guilt-free spending left and the ring's total (1.5rem, 1.375rem on phones), and a page's headline figure, such as Home's balance (2.5rem, 2.25rem on phones). They are weight 600 with tabular numerals, in one size and one color: cents are never shrunk or grayed.
- **Headline**: empty-state headings (1.5rem). Page titles (the global `h1`) are smaller, at 1.125rem, so the figures lead. On phones they're 1.75rem, as in phone apps.
- **Title**: card and section titles (the global `.card-title`). A card that's about one figure, such as Balance or Spending on Home, uses the quieter `.card-label` (body size, weight 500, Ink Secondary) so the figure is read first. Dialog and panel titles go one step up, to 1.125rem.
- **Body**: list rows, paragraphs and controls. Transaction names use weight 500, and amounts use 550 with tabular numerals.
- **Label**: secondary text and compact controls, such as legend titles, the guilt-free bar's heading and compact selects.
- **Caption**: meta lines under a row (date, account, category) and legend meta. Nav labels and tiny tags go one step smaller, to 0.6875rem at weight 500.

### Named Rules
**The One Scale Rule.** Every font size is a `--text-*` token. The same kind of text is the same size on every page. If a size you need doesn't exist, the design is wrong, not the scale.

**The Tabular Money Rule.** Every amount uses `font-variant-numeric: tabular-nums` and is formatted by `money.ts`: cents for balances and transactions, whole dollars for summaries such as bucket and category totals on Home, and a + or − sign for money in and out.

## Layout

Desktop is a fixed left sidebar (16.5rem wide, or a 5.5rem rail below 1200px) next to a scrolling page. Page padding is one token (`--app-page-padding`: 1.25rem on top, 2rem at the sides, 2.5rem at the bottom), and Home stops growing at 84rem. Home is two independent columns (`1.25fr 1fr`): Balance over Recent transactions, and Spending over Coming up. Balance and Spending are cards of the same height (at least 21.75rem from 901px up); the two lists have no card, and their text lines up with the text inside the cards above. Cards are 1.25rem apart. On phones the order is balance, spending, transactions, coming up. At 900px and below, everything stacks into a single column, the rail becomes a 3.75rem bottom tab bar that respects the safe area, and the page gains bottom padding so the tab bar never covers content. At 640px and below, lists outside cards run the width of the page, and dialogs become sheets.

Spacing works in quarter-rems: 0.25 and 0.5 inside a component, 0.75 to 1 between related items, and 1.25 to 1.5 for card padding and page edges. Card padding is 1.125rem on top and 1.25rem on the sides and bottom. Lists are dense but tappable: rows are at least 3.25rem tall. Tables and dialogs divide rows with hairlines; Home, Investments and Spending Plan rule only the heading and uses space and a hover highlight between rows.

On touch screens (900px and below, or any coarse pointer), everything tappable is at least 44px (`--app-touch-target`). Rows and form fields grow to that height. PrimeVue buttons, paginator buttons and anything marked `.hit-area` keep their look but get an invisible box at least 44px square, centred on them (shared rule in `main.css`). Switches grow with a transparent border instead, since their knob uses `::after`. Clickable rows show an inset-gray highlight while pressed. On touch devices, form fields never use text under 16px, so phones don't zoom into them.

Heading rows reserve their full height from the start (`--app-control-height`, `--app-control-height-sm`), so a row is just as tall before its button or select loads as after. Loading states are skeleton cards in the final layout, not spinners.

**The Same Task Everywhere Rule.** Phone and desktop get the same tasks and the same information. Phones re-flow layout; they never drop features.

**The Stays Put Rule.** The sidebar or tab bar and every opened page stay alive (`AppFrame.vue`). Going back to a page shows it as it was left, scroll and all, and its `refresh()` loads new data behind it: no loading state, and what's on screen stays if that fails. Skeletons are for a page's first load only. Tabs switch without an animation.

## Elevation & Depth

Barely lifted. Cards have a crisp 1px alpha ring, a contact shadow and a soft one tucked underneath, like a sheet lying on the page. Inside a card, depth goes the other way: recessed inset tones mark tracks, icon tiles and the switch's off state. Stronger shadows are only for things that float above the page, such as popovers and tooltips.

### Shadow Vocabulary
- **Hairline lift** (`box-shadow: 0 0 0 1px rgb(11 11 11 / 6%), 0 1px 2px rgb(11 11 11 / 5%), 0 10px 20px -12px rgb(11 11 11 / 12%)`): every card (`.panel`).
- **Float** (`box-shadow: 0 1px 6px rgb(11 11 11 / 6%), 0 0 0 1px rgb(11 11 11 / 8%)`): popovers. Tooltips use the shadow without the ring.

### Named Rules
**The Paper, Not Glass Rule.** Depth is a sheet of paper on a desk, not a floating panel. Don't use colored shadows, or any that spread wider than the card. The only blur in the app is behind the phone's tab bar and title bar.

## Shapes

Gently rounded, on a three-step radius scale that grows with the size of the thing: chips, rows and small tiles use 0.5rem; buttons, inputs, selects, popovers and messages use 0.625rem; cards and containers use 1rem. Fully round shapes are kept for payee icons, the info-tip button, switches and progress bars. Legend swatches are 0.5rem dots. Borders are rare: cards use the shadow ring instead of a border, and only form controls have a real 1px border, in control-border alpha. The logo is a dark bucket split into three, on a light rounded square. It's the one illustrated mark.

## Components

Quiet and precise: every control is a neutral shape with one clear state change.

### Buttons
- **Shape:** gently rounded (0.625rem). Padding is 0.5rem by 0.75rem with a 500-weight label. The large size is 0.6875rem by 1rem at 0.9375rem type.
- **Primary:** the one thing a screen is for, such as Save plan. Home has none in ordinary use: Add an account is secondary there. Ink background with white text. On hover it steps one gray lighter, and when pressed one more.
- **Secondary:** a white surface with a control-border hairline and Ink text, turning #f7f7f7 on hover. This is the most common button in the app.
- **Text:** no background. Used for "View all" and other card-header actions, pulled out to the card edge with a negative margin.
- **Focus:** a 2px Ink outline with a 2px offset, the same for every focusable element.

### Cards / Containers
- **Corner Style:** 1rem.
- **Background:** Surface white on the canvas.
- **Shadow Strategy:** Hairline lift (see Elevation & Depth).
- **Border:** none. The ring is part of the shadow.
- **Internal Padding:** 1.125rem on top, 1.25rem on the sides and bottom.
- **Heading:** a card title on the left and an optional compact action on the right, in a row with a reserved height.

### Inputs / Fields
- **Style:** a white surface, a 1px control-border, a 0.5rem radius for compact selects and fields, and a 0.625rem radius for full-size controls.
- **Focus:** the same 2px Ink outline. Compound fields such as the share-% box put the outline around the whole field, not just the inner input.
- **Error:** PrimeVue error messages with a pale red surface, a red hairline and Danger text, without a shadow.

### Navigation
- **Desktop sidebar (1200px and up):** the logo and name, then 2.25rem rows: Home, Transactions, Recurring (with a black count of guesses to confirm) and Investments. Every row goes to a page, and nothing in the sidebar opens a dialog. Two sections that fold follow. Plan has the Spending Plan page and, joined to it by a thin curved line, the four buckets with what's left of each this month. Accounts has the Accounts page, as All accounts, and joined to it the same way, every tracked account with your part of its balance. What's nested under a page is a place on it: a bucket scrolls the Spending Plan to its lines and picks them out for a moment, and an account opens Accounts on its details, with its own row marked as current. Settings is pinned to the bottom. The page you're on has a soft gray gradient behind it. Figures are kept between pages and update quietly; when one can't load, a line says so with Try again. It lives in `MainMenu.vue`, with its data in `sidebar.ts`.
- **Rail (901 to 1199px):** the logo, then icon-over-label items (18px Lucide icons at stroke 1.75, labels at 0.6875rem/500), with Settings pinned to the bottom. Inactive items are Ink Secondary, and hovered icons get an inset tile. The active item is Ink, its icon sits on the same 7% ink tile, faintly filled, and a 4px Ink bar marks the left edge.
- **Transaction types:** above the full transaction list, a row of quiet text buttons narrows it to one bucket or to money coming in. Buckets carry their color as a dot, and the one picked sits on Inset. While one is picked, rows leave out the bucket. On phones the row scrolls sideways to the screen's edges.
- **Phone tab bar (900px and below):** Home, Activity, Plan, Investments and Accounts, on a translucent canvas with blur and a hairline top border. The active bar moves to the top edge. Settings is under the avatar and has a back button. Tapping the tab you're on goes back to the top.
- **Page header (`PageHeader.vue`):** the title, its actions and the avatar. On phones the title is large (1.75rem), actions shrink to icons, and once the title scrolls away a slim bar with the page's name fades in at the top.
- **Transactions and Recurring:** a page each (`/transactions`, `/recurring`), with the account to list. Home's View all goes there, and so do a bucket's See transactions on the Spending Plan and an account's View all, which narrow the list for that visit only. Below 1200px they share one entry, Activity, and are tabs on it; it reopens on the last one used. On phones, transactions keep loading as you scroll. Recurring leads with what goes out a month, then asks about guesses in a card, then lists Bills, Subscriptions, Savings and investments, and Pay, each with its monthly total at the user's share, soonest first. Payees the user ruled out fold away at the bottom.
- **Settings:** one 40rem column of titled cards: Connected banks, Your account, Your data, and Delete account alone at the bottom. A bank (`ConnectedBanks.vue`) is one row with how many accounts it has. When it needs the user, the row says so and gets a black Sign in button. Disconnect is in the row's menu and asks first.
- **Transaction panel** (`TransactionPanel.vue`): one transaction or recurring payment, 22.5rem wide beside its list from 1200px up, and a dialog (a bottom sheet on phones) below that and on Home. Settings are plain rows with the value on the right, under "Every … transaction" for what holds for the payee and "Just this one" for what doesn't. Each saves as it's picked, and "Saved · Undo" shows beside the amount; there's no Save button. The payee's other transactions come last.

### Tile
A 1.5rem rounded square with a white icon, lit from above: a slight gradient from a lighter tint down to the color itself (never toward black, which muddies warm colors), a bright top edge and a shadow in its own color (`.tile` in `main.css`). Black for accounts and card titles, and a bucket's color for that bucket. It marks things you have, so pages and actions keep plain line icons, and payees keep round ones.

### Switch
A native checkbox drawn as a 2.25rem by 1.25rem pill. It's an inset gray when off and Ink when on, with a white knob that slides over 150ms. Because it stays a real checkbox, keyboard and screen readers work without extra code.

### Info Tip
The only place for explanations. A 14px Lucide info icon in Ink Secondary turns Ink on hover or focus, and opens a small Ink bubble with white 0.8125rem text, up to 16rem wide, that fades in over 120ms. It works from the keyboard and is announced as a tooltip.

### Transaction Row
Where its card is at least 36rem wide a transaction is a single 3.25rem line in columns: a 2rem round payee icon (the merchant's logo, or a category icon on an inset circle), the name at 500, the bucket's dot and name, the date ("Today", "Yesterday", then "Dec 28"), and the amount on the right. There are no dividers; the row under the pointer gets an inset highlight that reaches past the text. Narrower cards fold it to two lines. A pending transaction has a small inset tag beside its name. Inflows are Success green. The whole row is a button that opens the transaction panel, which has the category. Home shows eight (five on phones) and never scrolls inside the page; View all has the rest.

### Account Row
An account is a black tile, its name, a quiet second line and its balance on the right (`AccountTile.vue`). Accounts lists them by kind, with each group's total beside its heading and nothing above the first group. A shared account is listed at the user's share ("Your 50% of $2,140.50"), and the second line says only what an account is left out of ("Not in spending"). Picking a row shows its details in a card beside the list, or in a sheet at 900px and below: the full balance, three months of history, its latest transactions and its switches.

On Investments the accounts sit in three columns under the chart, Invested, Cash and Owed, each headed by its total, change and trend line. What's owed is a positive amount, so up means owing more; its arrow is green when it falls. Picking a total or an account puts it on the big chart, where an account can be left out of net worth. At 1100px and below the columns stack, the trend line moves beside the total, and each account gets a small one. Phones show an account's change as a percent only.

### Plan Editor
On a computer the whole plan is on screen: pay along the top, then fixed costs, investments and savings as three columns (two when the dialog is narrower or "Your spending" is open beside them), each headed by its tile, total, share and target. On phones and tablets it opens on an overview, with what's left, the split bar and a row for each part, and a tapped part takes the sheet with its name and a back arrow as the title. What's left for guilt-free stays in view while amounts are typed, in the footer. Amounts sit in filled fields (`AmountInput.vue`) that tidy to $1,650 when left; worked-out amounts have no field. A line's quiet second line says what it's made of or what the user usually spends. Everything else about a line (its items, how it's paid, Remove) is behind its chevron, which waits for the pointer where there is one.

### Bottom Sheet
Every dialog is an `AppDialog.vue`. On phones, small editors (`class="bottom-sheet"`) come up from the bottom edge at full width, with Save across the sheet, and whole forms (`.app-sheet`) take the screen but for a strip of the page behind. A sheet follows a finger down from its grabber, or from its content once that's scrolled to the top, and closes past a third of its height or with a flick. Pulling up gives a little and springs back. It opens over 420ms and closes over 280ms on `cubic-bezier(0.32, 0.72, 0, 1)`, stays above the keyboard, and is a step in the browser's history, so swiping back closes it. The short delete confirmation stays centred.

**The Ask First Rule.** A dialog with unsaved changes (`unsaved`) asks before closing, however it's closed.

### Balance Timeline
Home's balance day by day (`BalanceTimeline.vue`), a column of dots each: solid for the last 61 days (33 on phones), a line at Today, then hollow for the 14 days ahead. The days ahead count only known recurring bills and pay on the accounts in the balance (`accounts/forecast.ts`). The current pay period is darker, and Payday is labelled. It's under 8rem tall on a square grid as wide as the card, so its rows follow from its width.

Beside the figure, a gray chip has the change over the last 30 days, with a Success arrow when it's up and an Ink one when it's down, since a balance falling between paychecks isn't an error. Under it, one line says what's left after known bills until payday. Pointing at a day (or dragging along on a phone) turns its column to Ink, and the figure and the line show that day's balance, date and payments. Pointing at a row in Coming up lights its day.

Days before the history starts are a faint baseline. An account added later counts from its first day, which says "Visa added" when pointed at, and what it brought with it isn't part of the change. Under 14 days of history, or when it can't load, faint dots hold the chart's place with a line saying why. When what's coming can't load, the line under the figure says so.

### Coming Up
The next four payments and paychecks, soonest first. Each row leads with its date, then the payee icon, the name and how often, and a small tag for how soon: amber within three days, green for pay, gray otherwise. Guesses to confirm sit under a divider below.

### Bucket Ring and Plain Bar
Spending on Home is a ring of rounded arcs. Its centre shows the period's total money out ("out this month"). Pointing at an arc or its row fades the other buckets and puts that bucket's amount in the centre. Bucket rows beside the ring (below it on phones) have a 0.5rem dot in the bucket's color, start collapsed, and open to categories and transactions; with a mouse their chevron appears on hover. What's left of guilt-free spending is at the card's foot as a 1.5rem "$X left" (or "over") beside "$Y of $Z spent", over a plain bar (`PlanBar.vue`) in Guilt-free Orange. Past the plan the bar covers everything spent: the bucket's color for what was planned, Ink for the rest. A caption says when the number may still change. When it can't show, the same slot says why.

The Spending Plan page is headed by what's left of the guilt-free money, the only part the user steers from day to day: fixed costs, investments and savings are meant to be automatic. Under it the month's income flows into the four buckets and on into their lines (`MoneyFlowChart.vue`), all at one scale. Automatic buckets count at their planned amounts, or at what went out where that's more; guilt-free splits into what's spent and "Left to spend", in the strongest band. Income and buckets are tall tiles with their icons, bands fade from the bucket's color, and pointing at one dims the rest. Money past the plan is a gray block under income. Lines are left out where the chart is narrower than 40rem, and a bucket takes you to its lines below. Below, each bucket lists its lines: a check and the amount when it's paid, a thin bar and "$197 of $420" when it's partly spent, and one row for all those with nothing yet. Guilt-free spending is listed by category without bars, since the plan gives it one amount. A line opens to what's planned on it and this month's charges. The income split and its targets are small print at the foot.

### Motion
Data arrives once: the timeline is drawn left to right, the ring draws, the bars fill (about half a second, easing out). After that, figures roll and arcs glide when the account or period changes, and hover states answer in 120 to 160ms. Page layout never animates in. All of it is off under `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** take every color, radius, shadow and font size from the `--app-*` and `--text-*` tokens in `frontend/src/assets/main.css`, or from the gray scale in `frontend/src/palette.ts` where CSS variables can't reach (charts, the PrimeVue preset).
- **Do** keep primary actions, selection and focus in Ink (#171717).
- **Do** show each bucket in its own color, in the order its view uses: fixed costs, guilt-free, savings, investments wherever spending is shown; fixed costs, investments, savings, guilt-free in the plan's editor.
- **Do** make every tap target at least 44px on touch screens (`--app-touch-target`): add `.hit-area` to small custom controls rather than resizing them.
- **Do** use tabular numerals and `money.ts` formatting for every amount.
- **Do** put explanations behind the Info Tip, not in paragraphs of hint text.
- **Do** show loading as skeleton cards shaped like the final layout, and reserve control heights so nothing shifts.
- **Do** make every screen work at phone and desktop widths: rail to tab bar, two columns to one, and big dialogs to full-screen sheets.
- **Do** respect `prefers-reduced-motion`. Motion explains a change in data or a state; see Motion for what moves and how long.

### Don't:
- **Don't** add a brand hue or colored backgrounds to make the app feel livelier. No bank-app blue headers or brand chrome.
- **Don't** drift toward a crypto/neon dashboard: no dark-mode glow, no colored gradient washes and no flashy chart effects. The gradients here are the light on a tile, the sidebar and its active row.
- **Don't** reuse a bucket color for anything that isn't that bucket.
- **Don't** use red for "over plan". Say it in Ink.
- **Don't** use hard-coded hex values or one-off font sizes in components. Add a token if one is really missing.
- **Don't** repeat on a row what its icon, column or dialog already says.
- **Don't** put cards inside cards. Group things inside a card with hairline dividers and inset tones.
- **Don't** use shadows heavier than Hairline lift and Float (a tile has its own small one), and don't use blur anywhere except the phone's tab bar and title bar.
