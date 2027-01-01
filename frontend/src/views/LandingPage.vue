<script setup lang="ts">
import { Dumbbell, Plus } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import { useAuth } from '../auth'
import FallingTransactions from '../landing/FallingTransactions.vue'
import InviteForm from '../landing/InviteForm.vue'
import SortingDemo from '../landing/SortingDemo.vue'
import {
  BILLS,
  GUILT_FREE,
  GYM,
  INVESTMENTS,
  pour,
  SAVINGS,
  SPENT,
  TAKE_HOME,
  total,
  type Landmarks,
} from '../landing/pour'
import { formatMoney, formatWholeDollars } from '../money'
import { PLAN_COLORS } from '../spendingPlan/plan'

/**
 * The public page at / for someone signed out. A month's pay pours out of the black top, and each
 * bucket's money runs down the page to what it's for, until only what's left to spend remains.
 */
const { signIn } = useAuth()
const logoUrl = `${import.meta.env.BASE_URL}logo.svg`
const REPO_URL = 'https://github.com/mattssawyer/money-buckets'

const FAQ = [
  {
    q: 'Do I have to give you my bank password?',
    a: 'No. You sign in to your bank through Plaid, which passes along your balances and transactions. Money Buckets never gets your bank username, password or full account numbers.',
  },
  {
    q: 'Can it move my money?',
    a: 'No. It can only read your accounts. Transfers to savings and investments are yours to set up at your bank.',
  },
  {
    q: 'How long does it take to set up?',
    a: 'Connecting a bank takes a few minutes. Your bills can take a few hours to come in, so it’s easiest to come back later and make your plan then.',
  },
  {
    q: 'What if it gets something wrong?',
    a: 'Open the transaction and pick another bucket. Everything else from that payee follows, past and future.',
  },
  {
    q: 'What does it cost?',
    a: 'Nothing. It’s free, and you need an invite to join.',
  },
  {
    q: 'Can I leave and take my data with me?',
    a: 'Yes. You can download your transactions in Settings. Deleting your account there disconnects your banks and deletes what we store about you.',
  },
]

const page = useTemplateRef('page')
const hero = useTemplateRef('hero')
const billsEnd = useTemplateRef('billsEnd')
const savingsEnd = useTemplateRef('savingsEnd')
const sorting = useTemplateRef('sorting')
const list = useTemplateRef('list')
const left = useTemplateRef('left')

const landmarks = ref<Landmarks>()
/** How far the gym's payment has poured in, from 0 to 1. */
const gymIn = ref(0)
const gym = computed(() => GYM.amount * gymIn.value)
/** The bottom of the gym's band, which runs down as it's added and back up on undo. */
const gymFront = computed(() => {
  if (!landmarks.value) return 0
  const { source, bills } = landmarks.value
  return source + (bills - source) * gymIn.value
})
const answer = ref<'yes' | 'no'>()

const drawing = computed(() => landmarks.value && pour(landmarks.value, gym.value))
const fixedCosts = computed(() => total(BILLS) + gym.value)
const guiltFree = computed(() => GUILT_FREE - gym.value)
function measure() {
  const frame = page.value?.getBoundingClientRect()
  if (!frame?.width) return
  const box = (element: HTMLElement) => {
    const { top, bottom, left: x, width } = element.getBoundingClientRect()
    return { top: top - frame.top, bottom: bottom - frame.top, left: x - frame.left, width }
  }
  landmarks.value = {
    width: frame.width,
    margin: box(billsEnd.value!).left,
    source: box(hero.value!).bottom - 1,
    bills: box(billsEnd.value!).top,
    savings: box(savingsEnd.value!).top,
    sortingTop: box(sorting.value!).top,
    list: box(list.value!),
    left: box(left.value!).top,
  }
}

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true

const GYM_MS = 1000
let gymFrame = 0
function reply(to: 'yes' | 'no' | undefined) {
  answer.value = to
  cancelAnimationFrame(gymFrame)
  const from = gymIn.value
  const goal = to === 'yes' ? 1 : 0
  if (still() || from === goal) {
    gymIn.value = goal
    return
  }
  const began = performance.now()
  const tick = (now: number) => {
    const t = Math.min(Math.max(now - began, 0) / GYM_MS, 1)
    gymIn.value = from + (goal - from) * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
    if (t < 1) gymFrame = requestAnimationFrame(tick)
  }
  gymFrame = requestAnimationFrame(tick)
}

/** The buttons swap places with the result, so focus goes along. */
const yes = useTemplateRef('yes')
const undo = useTemplateRef('undo')
async function answerWith(to: 'yes' | 'no' | undefined) {
  reply(to)
  await nextTick()
  const next = to ? undo.value : yes.value
  next?.focus({ preventScroll: true })
}

let resizes: ResizeObserver | undefined
const titleBefore = document.title
onMounted(() => {
  document.title = 'Money Buckets: your money, sorted for you'
  measure()
  if (typeof ResizeObserver === 'undefined') return
  resizes = new ResizeObserver(measure)
  resizes.observe(page.value!)
})
onBeforeUnmount(() => {
  document.title = titleBefore
  cancelAnimationFrame(gymFrame)
  resizes?.disconnect()
})
</script>

<template>
  <div ref="page" class="landing">
    <svg
      v-if="drawing && landmarks"
      class="pour"
      :width="landmarks.width"
      :height="landmarks.left + 2"
      aria-hidden="true"
    >
      <clipPath id="gym"><rect width="100%" :height="gymFront" /></clipPath>
      <g>
        <path
          v-for="band in drawing.bands"
          :key="band.key"
          :d="band.path"
          :fill="band.color"
          :clip-path="band.key === GYM.name ? 'url(#gym)' : undefined"
        />
      </g>
    </svg>
    <!-- Hides the bands as the page opens, and slides off them so the money pours in. -->
    <div v-if="landmarks" class="cover" :style="{ top: `${landmarks.source}px` }" />

    <header ref="hero" class="hero">
      <div class="wrap">
        <div class="bar">
          <span class="brand">
            <img :src="logoUrl" alt="" width="32" height="32" />
            Money Buckets
          </span>
          <!-- Straight to WorkOS, so Back returns here; /login is for opening it in a new tab. -->
          <a href="/login" class="sign-in" @click.exact.prevent="signIn">Sign in</a>
        </div>
        <h1><span>Your money,</span> <span>sorted for you.</span></h1>
        <p class="lede">
          Money Buckets finds your bills and paychecks, puts every transaction in a bucket, and
          shows what’s yours to spend guilt-free.
        </p>
        <InviteForm />
        <p class="pay">
          One month’s pay <strong>{{ formatWholeDollars(TAKE_HOME) }}</strong>
        </p>
      </div>
      <FallingTransactions />
    </header>

    <main>
      <ul
        class="buckets"
        aria-label="Where a month’s pay goes, with made-up numbers"
        :style="{
          gridTemplateColumns: `${fixedCosts}fr ${total(INVESTMENTS)}fr ${total(SAVINGS)}fr ${guiltFree}fr`,
        }"
      >
        <li class="bucket bucket-big bucket-fixed">
          Fixed costs <span>{{ formatWholeDollars(fixedCosts) }}</span>
        </li>
        <li class="bucket">
          Investments <span>{{ formatWholeDollars(total(INVESTMENTS)) }}</span>
        </li>
        <li class="bucket">
          Savings <span>{{ formatWholeDollars(total(SAVINGS)) }}</span>
        </li>
        <li class="bucket bucket-big">
          Guilt-free <span>{{ formatWholeDollars(guiltFree) }}</span>
        </li>
      </ul>

      <ul v-if="drawing" class="ends">
        <li
          v-for="end in drawing.ends"
          :key="end.key"
          :class="{ 'is-out': end.key === GYM.name && gymIn < 0.85 }"
          :aria-hidden="(end.key === GYM.name && answer !== 'yes') || undefined"
          :style="{ left: `${end.x}px`, top: `${end.y}px` }"
        >
          {{ end.name }} <span>{{ formatWholeDollars(end.amount) }}</span>
        </li>
      </ul>

      <section class="bills" aria-labelledby="bills-title">
        <div class="wrap">
          <div ref="billsEnd" class="ends-room" />
          <div class="text">
            <h2 id="bills-title">It finds the bills and subscriptions you forgot about.</h2>
            <p class="body">
              Connect your bank and Money Buckets finds the payments that repeat. When you make your
              plan, they’re already filled in. If it isn’t sure about one, it asks.
            </p>
            <div class="panel ask">
              <span class="ask-icon" aria-hidden="true"><Dumbbell /></span>
              <p class="ask-text" aria-live="polite">
                <!-- Fresh elements for each answer, so the new words fade in. -->
                <template v-if="!answer">
                  <strong :key="`${answer}`">Does Summit Climbing repeat?</strong>
                  <span :key="`${answer}-more`">-{{ formatMoney(GYM.amount) }}, looks monthly</span>
                </template>
                <template v-else-if="answer === 'yes'">
                  <strong :key="`${answer}`">Added to your bills</strong>
                  <span :key="`${answer}-more`"
                    >Guilt-free is now {{ formatWholeDollars(GUILT_FREE - GYM.amount) }}</span
                  >
                </template>
                <template v-else>
                  <strong :key="`${answer}`">Left out of your bills</strong>
                  <span :key="`${answer}-more`">It won’t ask again</span>
                </template>
              </p>
              <span :key="`${answer}`" class="ask-actions">
                <template v-if="!answer">
                  <button ref="yes" type="button" class="solid" @click="answerWith('yes')">
                    Yes
                  </button>
                  <button type="button" @click="answerWith('no')">No</button>
                </template>
                <button v-else ref="undo" type="button" @click="answerWith(undefined)">Undo</button>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section class="savings" aria-labelledby="savings-title">
        <div class="wrap">
          <div ref="savingsEnd" class="ends-room" />
          <div class="text">
            <h2 id="savings-title">Savings come off the top.</h2>
            <p class="body">
              Decide once what you’ll save and invest each month. Money Buckets sets it aside in
              your plan, so you never mistake it for spending money.
            </p>
          </div>
        </div>
      </section>

      <section ref="sorting" class="sorting" aria-labelledby="sorting-title">
        <div class="wrap">
          <div class="text">
            <h2 id="sorting-title">No more tagging every purchase.</h2>
            <p class="body">
              Groceries, dinner out, a flight home. Each one finds its bucket on its own. Wrong
              bucket? Change it once and that payee stays fixed.
            </p>
          </div>
          <div ref="list" class="list"><SortingDemo /></div>
        </div>
      </section>

      <section ref="left" class="left" aria-labelledby="left-title">
        <div class="wrap">
          <h2 id="left-title">Yours to spend guilt-free</h2>
          <p class="figure">{{ formatWholeDollars(guiltFree - SPENT) }}</p>
          <p class="body">Rent, savings and retirement are already covered. Buy the coffee.</p>
        </div>
      </section>

      <section class="faq" aria-labelledby="faq-title">
        <div class="wrap">
          <h2 id="faq-title">Before you connect a bank</h2>
          <div class="questions">
            <details v-for="item in FAQ" :key="item.q">
              <summary>{{ item.q }}<Plus class="sign" aria-hidden="true" /></summary>
              <p>{{ item.a }}</p>
            </details>
          </div>
        </div>
      </section>
    </main>

    <footer class="end">
      <div class="wrap">
        <h2>Close the spreadsheet.</h2>
        <InviteForm />
        <nav class="links" aria-label="Footer">
          <RouterLink to="/privacy">Privacy</RouterLink>
          <RouterLink to="/terms">Terms</RouterLink>
          <a :href="REPO_URL" target="_blank" rel="noopener">GitHub</a>
          <a href="/login" @click.exact.prevent="signIn">Sign in</a>
        </nav>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.landing {
  /* Bigger than the app's type scale, which is made for screens of figures. */
  --landing-h2: clamp(2.25rem, 3.7vw, 3.5rem);
  --landing-body: 1.25rem;
  --landing-guilt-free: v-bind('PLAN_COLORS.guiltFree');
  --landing-ink-soft: #4a4a4a;
  --landing-ink-hover: #333333;
  /* Text on the black parts. */
  --landing-on-ink: #d0d0d0;
  --landing-on-ink-quiet: #b8b8b8;

  position: relative;
  overflow-x: clip;
  font-variant-numeric: tabular-nums;
}

.wrap {
  width: 100%;
  max-width: 88rem;
  margin: 0 auto;
  padding: 0 4rem;
}

.pour {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}

/* The color of the page with a soft top edge, so the money never ends in a hard line. */
.cover {
  --soft: 14rem;

  position: absolute;
  left: 0;
  width: 100%;
  height: calc(100vh + var(--soft));
  margin-top: calc(-1 * var(--soft));
  background: linear-gradient(transparent, var(--app-canvas) var(--soft));
  pointer-events: none;
  animation: uncover 1400ms cubic-bezier(0.45, 0, 0.25, 1) both;
}

@keyframes uncover {
  to {
    visibility: hidden;
    transform: translateY(100%);
  }
}

.buckets,
.ends {
  animation: label-in 500ms 350ms ease both;
}

@keyframes label-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cover {
    display: none;
  }

  .buckets,
  .ends {
    animation: none;
  }
}

h1,
h2 {
  font-weight: 600;
  line-height: 1.06;
  letter-spacing: -0.022em;
  text-wrap: balance;
}

h2 {
  font-size: var(--landing-h2);
}

.text {
  position: relative;
  max-width: 35rem;
}

.body {
  max-width: 29em;
  margin-top: 1.125rem;
  color: var(--landing-ink-soft);
  font-size: var(--landing-body);
  line-height: 1.5;
}

/* The black top: the pay everything pours out of. */
.hero {
  position: relative;
  color: var(--app-text-inverse);
  background: var(--app-text);
}

.hero .wrap {
  display: flex;
  flex-direction: column;
  min-height: clamp(38rem, 72svh, 48rem);
  padding-top: 1.5rem;
  padding-bottom: 1.125rem;
}

.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 1.0625rem;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  font-weight: 600;
}

.brand img {
  border-radius: var(--app-radius-chip);
}

.sign-in {
  display: inline-flex;
  align-items: center;
  min-height: var(--app-touch-target);
  color: inherit;
  font-weight: 500;
  text-decoration: none;
}

.sign-in:hover,
.links a:hover {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.hero :focus-visible,
.end :focus-visible {
  outline-color: var(--app-text-inverse);
}

h1 {
  margin: auto 0 0;
  padding-top: 2.5rem;
  font-size: clamp(2.625rem, 6.1vw, 5.625rem);
  line-height: 1.02;
}

h1 span {
  display: block;
}

.lede {
  max-width: 25em;
  margin: 1.625rem 0 1.875rem;
  color: var(--landing-on-ink);
  font-size: 1.375rem;
  line-height: 1.45;
}

.pay {
  margin-top: auto;
  padding-top: 2rem;
  color: var(--landing-on-ink);
  font-size: 1.0625rem;
}

.pay strong {
  margin-left: 0.25rem;
  color: var(--app-text-inverse);
  font-weight: 600;
}

.buckets {
  position: relative;
  display: grid;
  height: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bucket {
  padding: 1rem 0 0 1.25rem;
  font-size: 1.0625rem;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
}

.bucket span {
  display: block;
  font-weight: 500;
}

.bucket-big,
.bucket-big span {
  font-size: 1.625rem;
  font-weight: 700;
}

/* Big enough that white on this blue can be read. */
.bucket-fixed {
  padding-left: max(4rem, calc((100vw - 88rem) / 2 + 4rem));
  color: var(--app-text-inverse);
}

/* What each band ends in, placed where the drawing puts it. */
.ends {
  margin: 0;
  padding: 0;
  list-style: none;
}

.ends li {
  position: absolute;
  margin-top: 0.75rem;
  font-size: 1.0625rem;
  font-weight: 600;
  line-height: 1.35;
  white-space: nowrap;
  transition: opacity 400ms ease;
}

.ends li.is-out {
  opacity: 0;
}

.ends span {
  display: block;
  color: var(--app-text-secondary);
  font-weight: 400;
}

.ends-room {
  height: 8rem;
}

.bills {
  padding-top: 30rem;
}

.ask {
  display: flex;
  align-items: center;
  gap: 1rem;
  min-height: 5.25rem;
  margin-top: 2rem;
  padding: 1rem 1.25rem;
  font-size: 1.0625rem;
}

.ask-icon {
  display: grid;
  flex: none;
  width: 2.75rem;
  height: 2.75rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: 50%;
}

.ask-icon svg {
  width: 1.25rem;
  height: 1.25rem;
}

.ask-text {
  flex: 1;
  line-height: 1.35;
}

.ask-text strong {
  display: block;
  font-weight: 500;
}

.ask-text span {
  color: var(--app-text-secondary);
  font-size: 0.9375rem;
}

.ask-actions {
  display: flex;
  gap: 0.5rem;
}

.ask-text > *,
.ask-actions {
  animation: answer-in 320ms ease;
}

@keyframes answer-in {
  from {
    opacity: 0;
  }
}

.ask button {
  min-width: 3.5rem;
  min-height: var(--app-touch-target);
  padding: 0 1rem;
  font-weight: 500;
  background: var(--app-surface);
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-control);
  cursor: pointer;
}

.ask button:hover {
  background: var(--app-inset);
}

.ask .solid {
  color: var(--app-text-inverse);
  background: var(--app-text);
  border-color: var(--app-text);
}

.ask .solid:hover {
  background: var(--landing-ink-hover);
}

.savings {
  padding-top: 21rem;
}

/* Its bands end beside the text. */
.savings .ends-room {
  height: 0;
}

.savings .text {
  margin-top: -5.5rem;
  max-width: 31rem;
}

.sorting {
  padding: 16rem 0 15rem;
}

.sorting .wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 31rem;
  align-items: center;
  gap: 4rem;
}

.sorting .text {
  max-width: 32rem;
}

.list {
  position: relative;
}

.left {
  position: relative;
  padding: 5rem 0 8rem;
  background: var(--landing-guilt-free);
}

.left h2 {
  font-size: clamp(1.5rem, 2.4vw, 2.25rem);
  letter-spacing: -0.01em;
}

.figure {
  margin-top: 0.5rem;
  font-size: clamp(5rem, 14vw, 13rem);
  font-weight: 600;
  line-height: 1;
}

.left .body {
  color: var(--app-text);
}

.faq {
  padding: 8rem 0;
}

.faq .wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
  gap: 4rem;
}

.questions details {
  border-bottom: 1px solid var(--app-divider);
}

.questions details:first-child {
  border-top: 1px solid var(--app-divider);
}

summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.375rem 0;
  font-size: 1.25rem;
  font-weight: 500;
  line-height: 1.35;
  list-style: none;
  cursor: pointer;
}

summary::-webkit-details-marker {
  display: none;
}

.sign {
  width: 1.25rem;
  height: 1.25rem;
  color: var(--app-text-secondary);
  transition: transform 200ms ease;
}

details[open] .sign {
  transform: rotate(45deg);
}

details p {
  max-width: 36em;
  padding: 0 2.5rem 1.5rem 0;
  color: var(--landing-ink-soft);
  font-size: 1.125rem;
  line-height: 1.55;
}

.end {
  padding: 8rem 0 2rem;
  color: var(--app-text-inverse);
  background: var(--app-text);
}

.end h2 {
  margin-bottom: 2rem;
  font-size: clamp(2.5rem, 5.2vw, 5rem);
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1.75rem;
  margin-top: 7rem;
}

.links a {
  display: inline-flex;
  align-items: center;
  min-height: var(--app-touch-target);
  color: var(--landing-on-ink-quiet);
  text-decoration: none;
}

/* Under 1200px (COMPACT in pour.ts) the text goes below the bands instead of beside them. */
@media (max-width: 1199.98px) {
  .hero .wrap {
    min-height: 0;
  }

  h1 {
    padding-top: 4.5rem;
  }

  .lede {
    max-width: 32em;
  }

  /* Room for the falling transactions under the form. */
  .pay {
    padding-top: 8rem;
  }

  .bills {
    padding-top: 26rem;
  }

  /* Too narrow for a name across. */
  .bucket:not(.bucket-big) {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding-left: 0;
    writing-mode: vertical-rl;
  }

  .savings {
    padding-top: 15rem;
  }

  .savings .ends-room {
    height: 8rem;
  }

  .savings .text {
    margin-top: 0;
  }

  /* Clear of the bands running down the right. */
  .bills .text,
  .savings .text,
  .sorting .text {
    max-width: min(35rem, 60%);
  }

  .sorting {
    padding: 9rem 0 11rem;
  }

  .sorting .wrap,
  .faq .wrap {
    grid-template-columns: minmax(0, 1fr);
    gap: 2.5rem;
  }

  .sorting .wrap {
    gap: 4.5rem;
  }

  .list {
    width: min(100%, 36rem);
    margin-left: auto;
  }
}

@media (max-width: 749.98px) {
  /* Two lines, so bills have room to drop past. */
  .pay strong {
    display: block;
    margin-left: 0;
  }
}

/* PHONE in pour.ts */
@media (max-width: 599.98px) {
  .landing {
    --landing-h2: 2.125rem;
    --landing-body: 1.125rem;
  }

  .wrap {
    padding: 0 1.25rem;
  }

  .hero .wrap {
    padding-top: 0.75rem;
    padding-bottom: 0.875rem;
  }

  .lede {
    margin: 1.125rem 0 1.375rem;
    font-size: 1.125rem;
  }

  h1 {
    padding-top: 3rem;
  }

  .pay {
    padding-top: 7rem;
  }

  .bucket {
    padding-top: 0.75rem;
    font-size: 0.875rem;
  }

  .bucket-big {
    padding: 0.625rem 0 0 0.75rem;
  }

  .bucket-big,
  .bucket-big span {
    font-size: 1.1875rem;
  }

  .bucket-fixed {
    padding-left: 1.25rem;
  }

  .ends li {
    font-size: 0.9375rem;
  }

  .ends-room,
  .savings .ends-room {
    height: 6.5rem;
  }

  .bills {
    padding-top: 21rem;
  }

  .bills .text,
  .savings .text,
  .sorting .text {
    max-width: min(100% - 4rem, 76vw);
  }

  /* The card covers the bands instead of squeezing in beside them. */
  .ask {
    flex-wrap: wrap;
    width: calc(100% + 4rem);
  }

  .ask-actions {
    width: 100%;
  }

  .ask button {
    flex: 1;
  }

  .savings {
    padding-top: 13rem;
  }

  .sorting {
    padding: 7rem 0 9rem;
  }

  .left {
    padding: 3rem 0 5rem;
  }

  .faq,
  .end {
    padding-top: 5rem;
  }

  .faq {
    padding-bottom: 5rem;
  }

  .links {
    margin-top: 4rem;
  }
}

@media (max-width: 374.98px) {
  .bucket-big:last-child,
  .bucket-big:last-child span {
    font-size: 1rem;
  }

  h1 {
    font-size: 2.25rem;
  }

  .ends li {
    font-size: 0.8125rem;
  }
}
</style>
