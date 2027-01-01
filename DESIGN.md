---
name: Money Buckets
description: A spending plan that fills itself in, in black ink on white paper with four colors for where the money goes.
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
  tree: "#d6d6d6"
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
    fontSize: "1.125rem"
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

What the app looks like and why, as it's built now. Tokens live in `frontend/src/assets/main.css`, the gray scale in `frontend/src/palette.ts`, the bucket colors in `frontend/src/spendingPlan/plan.ts` and the PrimeVue preset in `frontend/src/theme.ts`. When this file and the code disagree, fix whichever one is wrong in the same change.

## Overview

Money Buckets is black ink on white paper, with four colors that say where money goes. The neutrals are near-black type, white cards, a pale page and a slightly deeper sidebar. The colors belong to the four parts of a spending plan: fixed costs, guilt-free spending, savings and investments. They show up as glossy icon tiles in the sidebar, arcs of a ring, bands of a flow and dots beside a name, and nothing else uses them.

It should feel alive without being loud. The life comes from the data: a balance drawn day by day in dots, income flowing into the plan, figures that roll to their new values. Everything around those drawings stays plain, with few words, one font and lots of straight edges that line up.

Three ideas decide most questions:

- **The plan fills itself in.** The app finds pay, bills and subscriptions so the user doesn't have to type them. Screens that show recurring payments say where they are on the plan. A saved plan is never changed silently; changes are suggested and the user takes them or ignores them.
- **Fixed costs, savings and investments are automatic.** The only number to steer by from day to day is what's left to spend guilt-free, so that's the one the app leads with.
- **Phone and computer do the same things.** Phones rearrange the layout and borrow the feel of a native app. They never lose a feature.

## Colors

### Ink and paper
- **Ink** (`ink`): text, primary buttons, switches that are on, selection, focus outlines and tooltips. There's no brand hue; black is the accent.
- **Ink Secondary** (`ink-secondary`): second lines, captions, secondary labels and resting navigation.
- **Ink Subdued** (`ink-subdued`): decoration only. It's too faint to read at 2.7:1.
- **Canvas** (`canvas`) is the page, **Surface** (`surface`) is cards and dialogs, and **Inset** (`inset`, `inset-hover`) is anything recessed: icon circles, bar tracks, filled fields, tags and highlighted rows.
- **Sidebar** (`sidebar`): the narrow rail. The full sidebar has a faint warm-to-cool wash instead (`--app-sidebar-wide`).
- **Tile** (`tile`): the near-black of account and card tiles.
- **Hairlines** (`divider`, `ring`, `control-border`): alpha black, so they look the same on every surface.
- **Dots** (`dot`, `dot-strong`): the days under the balance. The stronger one is the current pay period.
- **Not-counted Gray** (`not-counted-gray`): money in and excluded transactions, which are outside the plan, and switches that are off.

### The four buckets

| Bucket | Color | Icon |
| --- | --- | --- |
| Fixed costs | Blue (`fixed-costs-blue`) | House |
| Guilt-free spending | Orange (`guilt-free-orange`) | Coffee |
| Savings | Green (`savings-green`) | Piggy bank |
| Investments | Violet (`investments-violet`) | Sprout |

That's the order wherever spending is shown. The plan editor asks for fixed costs, investments and savings, and guilt-free is what's left; the money flow chart follows that order too, with guilt-free last.

A bucket color means its bucket and nothing else, and the bucket's name is always beside it, since blue and violet are hard to tell apart for some color-blind people. Violet also marks the Invested trend on Investments. There, cash is drawn in Ink and what's owed in gray, so blue and green keep their meaning. Payees keep their own logos, or a gray icon.

### Status
- **Success** (`success`): money in, and a change for the better.
- **Soon** (`soon`): a payment due within three days, and a bill that isn't in the plan and is waiting on the user.
- **Danger** (`danger`): failed loads and saves, and deleting things. Going over the plan isn't an error, so it's said in Ink.

## Typography

One font, Hanken Grotesk, for everything. Size and weight make the hierarchy: 400 for reading, 500 for names and labels, 550 for amounts, 600 for titles and big figures. Titles are tightened slightly (-0.01 to -0.025em), and so are the totals in the plan editor. Other text, big figures included, keeps the font's own spacing.

Every font size is a `--text-*` token. They're in rem, and the root scales with the window from 14 to 17px. At 900px and below the root is 16px and the small sizes step up.

| Use | Token | Computer | Phone |
| --- | --- | --- | --- |
| A page's headline figure | `--text-4xl` | 2.5rem | 2.25rem |
| Large figures, such as what goes out a month | `--text-2xl` | 1.75rem | 1.5rem |
| Figures in a card, empty-state headings | `--text-xl` | 1.5rem | 1.375rem |
| Page titles | `--text-lg`, `--text-3xl` on phones | 1.125rem | 1.75rem |
| Dialog and panel titles | `--text-lg` | 1.125rem | 1.1875rem |
| Card and section titles (`.card-title`) | `--text-md` | 1rem | 1.0625rem |
| Rows, paragraphs, buttons | `--text-base` | 0.875rem | 1rem |
| Second text, compact controls | `--text-sm` | 0.8125rem | 0.875rem |
| Lines under a row's name | `--text-xs` | 0.75rem | 0.8125rem |
| Tab labels and tiny tags | `--text-2xs` | 0.6875rem | 0.6875rem |

A card that's about one figure uses the quieter `.card-label` for its title, so the figure is read first.

Amounts always use tabular figures. Balances and transactions show cents, summaries round to whole dollars (`money.ts`), and a plan amount keeps the cents it was typed with (`spendingPlan/money.ts`). A figure is one size and one color; cents are never shrunk.

## Layout

| Width | Navigation | Page |
| --- | --- | --- |
| 1200px and up | Full sidebar, 16.5rem | Columns; details open beside a list |
| 901 to 1199px | Icon rail, 5.5rem | Columns; details open over the list |
| 641 to 900px | Tab bar | One column |
| 640px and below | Tab bar | One column; dialogs become sheets |

- Page padding is `--app-page-padding`. Home, Accounts and Recurring stop growing at 84rem, and Settings is a single 40rem column.
- **Cards hold what leads a page** or needs an answer. Lists sit straight on the page under a heading with a hairline below it, and their text lines up with the text in the cards above. Never put a card in a card.
- Spacing goes in quarter-rems: up to 0.5 inside a control, 0.75 to 1 between related things, 1.25 to 2 between sections.
- **Phones say less, not just smaller.** A row is a name, one short second line and an amount. Leave out what the heading above already says, and never stack full-width buttons in a list.
- List rows are at least 3.25rem tall and have no dividers. Rows that ask for an answer do.
- Heading rows keep their height while a button or menu loads (`--app-control-height`), so nothing jumps.
- On touch screens every target is at least 44px (`--app-touch-target`). Small controls keep their look and get an invisible box with `.hit-area`. Fields never use text under 16px there, so phones don't zoom in.

## Depth and Shape

A card is a sheet of paper on a desk: a crisp 1px ring, a contact shadow and a soft shadow tucked underneath (`--app-shadow-border`, on `.panel`). Popovers float a little higher (`--app-shadow-border-sm`), and the phone's tab bar higher still (`--app-shadow-float`). Nothing else casts a shadow except a tile, which has a small one in its own color. The only blur is behind the phone's title bar.

Corners get rounder with size: 0.5rem for chips and rows, 0.625rem for buttons and fields, 1rem for cards and 1.25rem for the top of a sheet. Payee icons, switches, dots, bars and the phone's tab bar are fully round.

### Tiles
A tile (`.tile`) is a 1.5rem rounded square with a white icon, lit from above: a lighter tint at the top down to the color itself, a bright top edge and a small shadow. It never shades toward black, which turns warm colors muddy. Bucket tiles have their bucket's color. Account tiles and the tiles on Home's cards are black. Tiles mark things the user has, so pages and actions keep plain line icons (Lucide, stroke 1.75) and payees keep round ones.

## Navigation

- **Full sidebar** (`MainMenu.vue`): Home, Transactions, Recurring and Investments, then two sections that fold. Plan has the Spending Plan page with the four buckets joined to it by a thin line, each with what's left. Accounts has All accounts with every tracked account joined to it the same way. Settings is at the bottom. Recurring shows how many guesses are waiting, in a black badge.
- **Everything in the sidebar goes to a page.** Nothing there opens a dialog. What's nested under a page is a place on it: a bucket scrolls to its lines on the Spending Plan, and an account opens its details on Accounts.
- **Rail and tab bar** (`AppSidebar.vue`): an icon over a label. Transactions and Recurring share one entry, Activity, and are tabs on it. On phones the tab bar is a white pill floating over the foot of the page, with Home, Activity, Plan, Investments and Accounts. Every page keeps its name, and the current one is Ink on a soft gray shape and nothing more. Settings is under the avatar. Tapping the current tab goes back to the top.
- **Page header** (`PageHeader.vue`): the title, its actions and the avatar. On phones the title is large, actions shrink to icons, and a slim bar with the page's name appears once the title scrolls away.
- **Pages stay open** (`AppFrame.vue`). Going back shows a page as it was left, scroll and all, while it quietly loads again.

## Pages

### Home
Two cards, then two lists. **Balance** has the figure, a chip with its 30-day change, a line saying what's left after known bills until payday, and the dotted timeline. **Spending** has a ring of the month by bucket, its rows, and what's left of guilt-free spending over a bar. Under them are Recent transactions and Coming up. On phones the order is balance, spending, transactions, coming up.

Coming up leads each row with its date and ends its second line with a tag for how soon it is. Guesses to confirm sit below it. Answering Yes puts the bill on the plan, and the row says which line it's on, with Undo.

### Transactions
One list with the account to show, and a row of text filters for each bucket and money in. Picking a row opens the transaction panel. On phones the list keeps loading as you scroll.

### Recurring
It leads with what goes out a month and how much of that is in the spending plan. One card then holds the guesses ("Does Brooklyn Boulders repeat?"), and a bill just confirmed that needs a line. Other bills the plan doesn't have wait for the monthly check-in. Answers leave their result in place for the rest of the visit, with Undo. Below are Bills, Subscriptions, Savings and investments, and Pay, each with its monthly total, soonest first. A row names its plan line beside a dot in the bucket's color, or says "Not in your plan". Every amount is what the payment comes to in a month, so the rows add up to the totals; one that comes less often says what it really is underneath ("$120.00 yearly"). On phones the date goes under the amount. Payees the user ruled out fold away at the end. Payments that don't count, because the user said so or because they only move money between the user's own accounts, aren't listed here, under Coming up or in the check-in. Home's balance forecast still includes them, since the money does leave.

### Spending Plan
- **The monthly check-in** (`PlanCheckIn.vue`), here and at the top of Home: on the first visit of a month, every change to the plan in one card with one black button, "Use this plan". It leads with what the plan would leave for guilt-free spending, which follows as rows are skipped. Until the button is pressed the plan stays as it is, and a month without changes is one line that needs nothing. It would rather miss a change than bring up one that isn't real: amounts have to move by 10% and be charged in both of the two months before, two payments to one payee are one row, and a bill its line already covers isn't news. What's skipped stays quiet until the amount changes again. Afterwards one line says the plan is set, with Undo. Only pay that fell by a quarter or stopped is brought up right away.
- **What's left for guilt-free spending**, then the **money flow** (`MoneyFlowChart.vue`): the month's income running into the four buckets and on into their lines, all at one scale. Buckets are tall tiles, and bands fade from the bucket's color. Pointing at one dims the rest. Narrow screens leave out the lines.
- **The buckets and their lines.** A paid line has a check and its amount; a partly spent one has a thin bar and "$197 of $420". Lines with nothing yet fold into one row. Guilt-free spending is listed by category, without bars, because the plan gives it one amount. A line opens to what's planned and this month's charges. The split of income and its targets are small print at the foot.
- **Before there's a plan** (`PlanStart.vue`): "Your plan is half done", with the pay, bills and subscriptions already found and one button to finish it.

### Accounts
Accounts are listed by kind, each kind with its total, and no summary on top. Picking one shows its balance, three months of history, latest transactions and switches, beside the list or in a sheet at 900px and below. A shared account shows the user's share. A second line only says what an account is left out of.

### Investments
A large net worth chart with a time range, then three columns: Invested, Cash and Owed, each with its total, change and trend line above its accounts. Picking a total or an account puts it on the large chart. Owed is a positive amount, so its arrow is green when it falls. Columns stack at 1100px and below.

### Settings
One column of cards: Connected banks, Your account, Your data, and Delete account alone at the bottom. Banks are managed here. A bank that needs signing in says so and has a black button; Disconnect is in its menu and asks first. Only real settings belong here, with nothing to fill the page out.

### Landing page
The public page at `/` for someone signed out (`LandingPage.vue`) is the one place that's loud. A black top stands for a month's pay, and the four bucket colors pour out of it at full strength, every band to scale (`landing/pour.ts`), each running down to what it pays for. It's the money flow turned on its end, so buckets keep their colors and names and nothing else gets a color. Headings are bigger than the app's type scale. All figures are made up and add up.

- The money pours in once as the page opens, with a soft edge, then holds still while the reader scrolls.
- In the black top, sample transactions get their bucket's tile and drop into its color (`FallingTransactions.vue`), beside the headline on computers and under the form below 1200px. It loops, so it has a pause button, and it stops once scrolled past.
- With reduced motion the bands are there from the start and a few sorted transactions sit still.
- Copy says what the app does today. Sign in goes straight to WorkOS, and so does opening one of the app's pages while signed out.

### Before the app
The page an invitation link opens, setup (`/welcome`) and the legal pages have no sidebar. Setup is one 30rem card a step at a time, with the steps and how far along they are underneath. Connecting a bank is required; the plan and investments can wait.

## Components

### Buttons
- **Primary** is Ink with white text, for the one thing a card or dialog is for. In a list of questions each row has one.
- **Secondary** is white with a hairline border, and is the most common.
- **Text** buttons are for quiet actions in a heading, such as View all.
- **Danger** is only for deleting and disconnecting.
- All have a 0.625rem radius and a weight of 500. On touch screens they shrink slightly while pressed.
- Keyboard focus is a 2px Ink outline, 2px away, on every control.

### Fields and menus
A choice of what a card or list shows is a quiet menu (`.quiet-select`) that reads as text until it's pointed at. Amounts in the plan editor sit in filled fields (`AmountInput.vue`) that tidy themselves when left. A switch is a real checkbox drawn as a pill, Ink when on.

### Rows
- **Transaction**: a round payee icon, the name, the bucket's dot and name, the date and the amount, on one line where there's room and two where there isn't. Pending has a small tag. The row under the pointer gets an inset highlight that reaches past the text.
- **Account**: a black tile, the name, a quiet second line and the balance.
- **Question or suggestion** (`ActionRow.vue`): an icon, what it's about, a line of detail and up to two buttons beside it. On phones it's still one short row: the name, a few words ("$17.99 → $19.99"), one small black button and an X to ignore.

### Transaction panel
`TransactionPanel.vue` shows a transaction or a recurring payment beside its list, 22.5rem wide, or in a dialog below 1200px and on Home. Settings that hold for every payment from the payee come before those for just this one. Each saves as it's picked, with "Saved · Undo" beside the amount, so there's no Save button.

### Plan editor
On a computer the whole plan is on screen: pay on top, then fixed costs, investments and savings in columns. "Your spending" opens beside them. On phones and tablets it opens on an overview, and one part is edited at a time. What's left for guilt-free stays in the footer while amounts are typed.

### Dialogs and sheets
Every dialog is an `AppDialog.vue`. On phones, small ones (`bottom-sheet`) are as tall as what's in them and large ones (`app-sheet`) leave a strip of the page showing. A sheet follows a finger down, closes past a third of its height or with a flick, stays above the keyboard, and closes with a swipe back. Short confirmations stay centred. A dialog with unsaved changes asks before it closes.

### Info tip
Explanations go behind a small info icon (`InfoTip.vue`) that opens on hover or focus. If a screen needs a paragraph to be understood, change the screen.

## Charts

- **Balance timeline** (`BalanceTimeline.vue`): a column of dots for each day, solid up to Today and hollow for the 14 days ahead, which count only known bills and pay. Phones show fewer past days. Pointing at a day, or dragging along on a phone, shows its balance and payments. A newly linked account starts counting from its first day.
- **Ring** (`SpendingRing.vue`): rounded arcs with the total out in the middle. Pointing at a bucket puts its amount there.
- **Bars** (`PlanBar.vue`, `PlanSplit.vue`): plain and solid. Past the plan, the planned part keeps its color and the rest is Ink.
- **Lines** (`BalanceChart.vue`, `BalanceSparkline.vue`): one line, a very faint fill and light gridlines. Trend lines have no scale, because the figure beside them has the number.

The figures beside a chart always say the numbers in text, and a name goes with every color.

## Loading, Missing and Failed

- The first load shows a skeleton in the shape of what's coming (`SkeletonCard`, `SkeletonRows`). Later loads happen behind what's on screen.
- If a later load fails, what's there stays, with a line saying so and Try again. A page that can't load at all says that in a card.
- Never hide a figure without saying why. "We couldn't check your spending plan" beats a blank.
- Something still on its way, like bills from a new bank, says how long it can take.
- After an answer or a change, say what happened in the same place and offer Undo where it can be undone.

## Motion

Motion shows that data arrived or changed. The timeline is drawn left to right, the ring draws and the bars fill, once, in about half a second. After that figures roll and arcs glide when the account or period changes. Hover states take 120 to 150ms. Sheets open in 420ms and close in 280ms on `cubic-bezier(0.32, 0.72, 0, 1)`. Pages and tabs switch without an animation. Only the landing page has anything that loops. All of it is off under `prefers-reduced-motion`.

## Words

- Plain and short, in the second person: "Verizon isn't in your plan", "goes out a month".
- Say the consequence of a button before it's pressed: "Yes adds it to your plan."
- Buttons are verbs: Add, Update, Ignore, Undo, Try again.
- No finance or bank-connection jargon, and no "buckets" drawn as actual buckets beyond the logo.
- Don't repeat what an icon, heading or column already says.

## Rules

**Do**
- Take colors, sizes, radii and shadows from the tokens. Add a token if one is really missing.
- Keep selection, primary actions and focus in Ink.
- Check every screen at phone, rail and sidebar widths, with a keyboard, and with reduced motion.
- Lead with one figure or one drawing per card.

**Don't**
- Use a bucket color for anything but that bucket, or red for going over the plan.
- Add a brand hue, a colored background, a dark glow or a decorative gradient. The gradients here are the light on a tile, the bands of the money flow, the sidebar and its current row.
- Use yellow or mustard. It was tried for guilt-free spending and looked dirty.
- Open a dialog from the sidebar.
- Change a saved plan without asking.
