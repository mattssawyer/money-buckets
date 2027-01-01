<script setup lang="ts">
import { Pause, Play } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { BUCKET_ICONS } from '../components/bucketIcons'
import { PLAN_COLORS, PLAN_TITLES } from '../spendingPlan/plan'
import type { PlanPart } from '../spendingPlan/progress'
import { BILLS, COMPACT, INVESTMENTS, SAVINGS, TAKE_HOME, total } from './pour'
import { FALLING, formatSignedAmount } from './samples'

/**
 * Made-up transactions that appear in the black top one after another, get their bucket, and drop
 * into that bucket's color below. Fills the black top, whose bottom edge is where the colors start.
 * It loops, so there's a button to pause it, and it stops by itself once scrolled past.
 */

// When each part of one transaction's fall happens, in milliseconds from when it appears.
const APPEARED = 675
const SORTED = 1350
const LET_GO = 3500
const LANDED = 4275
const SETTLED = 4875

const root = useTemplateRef('root')
const ready = ref(false)
const moves = ref(false)
const paused = ref(false)

const bucketName = (bucket: PlanPart) => PLAN_TITLES[bucket].replace(' spending', '')

let running: Animation[] = []
let inView = true
let resizes: ResizeObserver | undefined
let views: IntersectionObserver | undefined

/** Where a bucket's color is ready to catch something, clear of the words and the button. */
function catchAt(bucket: PlanPart, width: number): number {
  const fixed = (total(BILLS) / TAKE_HOME) * width
  const invested = (total(INVESTMENTS) / TAKE_HOME) * width
  const saved = (total(SAVINGS) / TAKE_HOME) * width
  if (bucket === 'fixedCosts') return fixed - Math.min(width * 0.05, 40)
  if (bucket === 'investments') return fixed + invested / 2
  if (bucket === 'savings') return fixed + invested + saved / 2
  return fixed + invested + saved + Math.min(width * 0.08, 110)
}

function place() {
  const frame = root.value
  if (!frame) return
  const { width, height } = frame.getBoundingClientRect()
  if (!width) return
  const time = running[0]?.currentTime ?? 0
  running.forEach((animation) => animation.cancel())
  running = []

  const chips = [...frame.querySelectorAll<HTMLElement>('.chip')]
  const compact = width < COMPACT
  // On a computer they hang in four places beside the headline, and on a phone in two below it.
  const places = compact ? 2 : 4
  const step = (SETTLED + 150) / places
  const loop = step * chips.length
  // Starts partway in, so the page never opens on an empty space.
  const head = compact ? SORTED : 2.4 * step

  chips.forEach((chip, index) => {
    const tile = chip.querySelector<HTMLElement>('.tile')!
    const drift = chip.querySelector<HTMLElement>('.drift')!
    const plate = chip.querySelector<HTMLElement>('.plate')!
    const name = chip.querySelector<HTMLElement>('.bucket')!
    const payee = chip.querySelector<HTMLElement>('.payee')!
    const splash = frame.querySelectorAll<HTMLElement>('.splash')[index]!
    const target = catchAt(FALLING[index]!.bucket, width)
    splash.style.left = `${target}px`
    if (!moves.value) return

    const from = frame.getBoundingClientRect()
    const box = tile.parentElement!.getBoundingClientRect()
    const x = target - (box.left - from.left + box.width / 2)
    const y = height - (box.top - from.top)
    const play = (element: HTMLElement, frames: [number, Keyframe][]) => {
      const last = frames[frames.length - 1]![1]
      running.push(
        element.animate(
          [
            ...frames.map(([ms, keyframe]) => ({ ...keyframe, offset: ms / loop })),
            { ...last, offset: 1 },
          ],
          { duration: loop, delay: index * step - head, iterations: Infinity, fill: 'backwards' },
        ),
      )
    }

    play(chip, [
      [
        0,
        { transform: 'translateY(-2.5rem)', zIndex: 0, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
      ],
      [APPEARED, { transform: 'none', zIndex: 0 }],
      [LET_GO, { transform: 'none', zIndex: 0 }],
      // Over the other cards while it drops past them.
      [LET_GO + 1, { transform: 'none', zIndex: 1 }],
    ])
    play(plate, [
      [0, { opacity: 0, transform: 'none' }],
      [APPEARED * 0.6, { opacity: 1, transform: 'none' }],
      [LET_GO - 50, { opacity: 1, transform: 'none', easing: 'ease-in' }],
      [LET_GO + 250, { opacity: 0, transform: 'scale(0.94)' }],
    ])
    play(name, [
      [0, { opacity: 0 }],
      [SORTED + 50, { opacity: 0 }],
      [SORTED + 300, { opacity: 1 }],
    ])
    // Sits in the middle until there's a bucket to show under it.
    const lift = `translateY(${name.offsetHeight / 2}px)`
    play(payee, [
      [0, { transform: lift }],
      [SORTED, { transform: lift, easing: 'ease-out' }],
      [SORTED + 250, { transform: 'none' }],
    ])
    play(drift, [
      [0, { transform: 'none' }],
      [LET_GO, { transform: 'none', easing: 'cubic-bezier(0.55, 0, 0.75, 1)' }],
      [LANDED, { transform: `translateX(${x}px)` }],
    ])
    play(tile, [
      [0, { opacity: 0, transform: 'scale(0.4)' }],
      [SORTED, { opacity: 0, transform: 'scale(0.4)', easing: 'cubic-bezier(0.3, 1.6, 0.5, 1)' }],
      [SORTED + 380, { opacity: 1, transform: 'none' }],
      [LET_GO, { opacity: 1, transform: 'none', easing: 'cubic-bezier(0.5, -0.25, 0.9, 0.6)' }],
      [LANDED, { opacity: 1, transform: `translateY(${y}px)` }],
      [LANDED + 10, { opacity: 0, transform: `translateY(${y}px)` }],
    ])
    play(splash, [
      [0, { transform: 'scale(0.5, 0)' }],
      [LANDED - 60, { transform: 'scale(0.5, 0)', easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' }],
      [LANDED + 130, { transform: 'scale(0.85, 1)', easing: 'ease-in-out' }],
      [SETTLED, { transform: 'scale(1.3, 0)' }],
    ])
  })
  running.forEach((animation) => (animation.currentTime = time))
  run()
}

function run() {
  const go = inView && !paused.value
  running.forEach((animation) => (go ? animation.play() : animation.pause()))
}

function toggle() {
  paused.value = !paused.value
  run()
}

onMounted(async () => {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true
  moves.value = !still && typeof root.value?.animate === 'function'
  ready.value = true
  await nextTick()
  place()
  if (!moves.value) return
  resizes = new ResizeObserver(place)
  resizes.observe(root.value!)
  views = new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true
    run()
  })
  views.observe(root.value!)
})
onBeforeUnmount(() => {
  running.forEach((animation) => animation.cancel())
  resizes?.disconnect()
  views?.disconnect()
})
</script>

<template>
  <div ref="root" class="falling" :class="{ 'is-ready': ready, 'is-still': !moves }">
    <div class="sky" aria-hidden="true">
      <span
        v-for="item in FALLING"
        :key="item.payee"
        class="splash"
        :style="{ '--bucket': PLAN_COLORS[item.bucket] }"
      />
      <div class="room">
        <div v-for="item in FALLING" :key="item.payee" class="chip">
          <div class="plate">
            <span class="waiting" />
            <span class="what">
              <span class="payee">{{ item.payee }}</span>
              <span class="bucket">{{ bucketName(item.bucket) }}</span>
            </span>
            <span class="amount">{{ formatSignedAmount(item.amount) }}</span>
          </div>
          <span class="drift">
            <span class="tile" :style="{ '--tile': PLAN_COLORS[item.bucket] }">
              <component :is="BUCKET_ICONS[item.bucket]" />
            </span>
          </span>
        </div>
      </div>
    </div>
    <button
      v-if="moves"
      type="button"
      class="toggle"
      :aria-label="paused ? 'Play the animation' : 'Pause the animation'"
      @click="toggle"
    >
      <Play v-if="paused" aria-hidden="true" />
      <Pause v-else aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.falling {
  --edge: max(4rem, calc((100% - 88rem) / 2 + 4rem));

  position: absolute;
  inset: 0;
  pointer-events: none;
  visibility: hidden;
}

.falling.is-ready {
  visibility: visible;
}

/* What drops past the bottom goes out of sight, as if the color below took it in. */
.sky {
  animation: sky-in 500ms ease both;
  position: absolute;
  inset: 0;
  overflow: hidden;
}

@keyframes sky-in {
  from {
    opacity: 0;
  }
}

/* The space beside the headline. */
.room {
  position: absolute;
  top: 6rem;
  right: var(--edge);
  bottom: 9.5rem;
  width: clamp(26rem, 40vw, 39rem);
}

.chip {
  position: absolute;
  width: 19rem;
}

.chip:nth-child(4n + 1) {
  top: 0;
  right: 0;
}

.chip:nth-child(4n + 2) {
  top: 25%;
  left: 0;
}

.chip:nth-child(4n + 3) {
  top: 50%;
  right: 0;
}

.chip:nth-child(4n) {
  top: 75%;
  left: 0;
}

.plate {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  height: 4.75rem;
  padding: 0 1.25rem 0 1rem;
  color: var(--app-text);
  font-size: 1.1875rem;
  background: var(--app-surface);
  border-radius: 1rem;
}

.waiting,
.drift {
  flex: none;
  width: 2.75rem;
  height: 2.75rem;
}

.waiting {
  background: var(--app-inset);
  border-radius: 0.625rem;
}

.drift {
  position: absolute;
  top: 1rem;
  left: 1rem;
}

.tile {
  width: 100%;
  height: 100%;
  border-radius: 0.625rem;
}

.tile :deep(svg) {
  width: 1.5rem;
  height: 1.5rem;
}

.what {
  display: grid;
  line-height: 1.3;
  white-space: nowrap;
}

.payee {
  display: block;
  font-weight: 600;
}

.bucket {
  color: var(--app-text-secondary);
  font-size: 1rem;
}

.amount {
  margin-left: auto;
  font-weight: 550;
}

/* The color rising to meet what lands in it. */
.splash {
  position: absolute;
  bottom: -1px;
  width: 7rem;
  height: 1.375rem;
  margin-left: -3.5rem;
  background: var(--bucket);
  border-radius: 50% 50% 0 0 / 100% 100% 0 0;
  transform: scaleY(0);
  transform-origin: bottom;
}

.toggle {
  position: absolute;
  right: calc(var(--edge) - 0.75rem);
  bottom: 0.375rem;
  display: grid;
  width: var(--app-touch-target);
  height: var(--app-touch-target);
  padding: 0;
  place-items: center;
  color: #b8b8b8;
  background: none;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  pointer-events: auto;
}

.toggle:hover {
  color: var(--app-text-inverse);
}

.toggle svg {
  fill: currentColor;
  width: 1.125rem;
  height: 1.125rem;
}

/* Without motion, one of each place sits there already sorted. */
.is-still .chip:nth-child(n + 5) {
  display: none;
}

@media (max-width: 1199.98px) {
  .falling {
    --edge: 4rem;
  }

  .room {
    top: auto;
    right: var(--edge);
    bottom: 5.25rem;
    left: var(--edge);
    width: auto;
    height: 3.5rem;
  }

  .chip:nth-child(n) {
    top: 0;
    right: auto;
    left: 0;
    width: calc(50% - 0.375rem);
    max-width: 19rem;
  }

  .chip:nth-child(2n) {
    right: 0;
    left: auto;
  }

  .plate {
    height: 3.5rem;
    font-size: 1rem;
  }

  .waiting,
  .drift {
    width: 2.25rem;
    height: 2.25rem;
  }

  .drift {
    top: 0.625rem;
  }

  .bucket {
    font-size: 0.875rem;
  }

  .is-still .chip:nth-child(n + 3) {
    display: none;
  }
}

@media (max-width: 599.98px) {
  .falling {
    --edge: 1.25rem;
  }

  .splash {
    width: 3.5rem;
    height: 0.875rem;
    margin-left: -1.75rem;
  }
}

/* Too narrow for a whole row in half the page. */
@media (max-width: 749.98px) {
  .plate {
    gap: 0.5rem;
    padding: 0 0.625rem 0 0.5rem;
    font-size: 0.9375rem;
  }

  .waiting,
  .drift {
    width: 2.25rem;
    height: 2.25rem;
  }

  .drift {
    left: 0.5rem;
  }

  /* No room for the bucket's name as well; its color and icon say it. */
  .bucket {
    display: none;
  }

  .plate {
    position: relative;
  }

  .what {
    margin-bottom: 1.125rem;
  }

  .amount {
    position: absolute;
    bottom: 0.5rem;
    left: 3.25rem;
    color: var(--app-text-secondary);
    font-size: 0.875rem;
  }
}
</style>
