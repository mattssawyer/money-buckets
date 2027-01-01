<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { ChevronLeft } from '@lucide/vue'
import UserMenu from './UserMenu.vue'

/**
 * A page's title and its actions. On phones the title is large, and once it scrolls away a slim
 * bar at the top keeps the page's name in view.
 */
const { title, name } = defineProps<{
  title: string
  /** The id of the heading, which labels the page. */
  headingId?: string
  /** What the slim bar says when the title is a greeting rather than the page's name. */
  name?: string
  /** The page has no tab of its own on phones, so it offers a way back. */
  back?: boolean
}>()

const router = useRouter()
const heading = useTemplateRef<HTMLElement>('heading')
const passed = ref(false)
let observer: IntersectionObserver | undefined

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !heading.value) return
  observer = new IntersectionObserver(([entry]) => {
    // While another page shows, this one has no size and hasn't been scrolled past.
    if (entry?.boundingClientRect.height) passed.value = !entry.isIntersecting
  })
  observer.observe(heading.value)
})
onBeforeUnmount(() => observer?.disconnect())

/** Back to the page they came from, or Home when Settings was opened directly. */
function goBack() {
  if (window.history.state?.back) router.back()
  else void router.push('/')
}
</script>

<template>
  <div class="title-bar" :class="{ 'title-bar-shown': passed }" aria-hidden="true">
    {{ name ?? title }}
  </div>
  <header class="page-header">
    <button v-if="back" type="button" class="back-button" aria-label="Back" @click="goBack">
      <ChevronLeft :size="24" :stroke-width="1.75" aria-hidden="true" />
    </button>
    <div class="title-group">
      <h1 :id="headingId" ref="heading" :class="{ greeting: name }">{{ title }}</h1>
      <slot name="beside" />
    </div>
    <div class="page-actions">
      <slot />
      <UserMenu />
    </div>
  </header>
</template>

<style scoped>
.page-header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  /* As tall on every page, so the title doesn't move between them. */
  min-height: var(--app-control-height);
}

.title-group {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.25rem;
}

.page-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.title-bar,
.back-button {
  display: none;
}

@media (max-width: 900px) {
  h1 {
    font-size: var(--text-3xl);
    white-space: nowrap;
    letter-spacing: -0.025em;
  }

  /* A greeting is longer than a page's name. */
  h1.greeting {
    font-size: 1.375rem;
    white-space: normal;
  }

  .title-bar {
    position: fixed;
    inset: 0 0 auto;
    z-index: 9;
    display: block;
    padding: calc(env(safe-area-inset-top) + 0.75rem) 1rem 0.75rem;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 1.25;
    text-align: center;
    pointer-events: none;
    background: color-mix(in srgb, var(--app-canvas) 86%, transparent);
    border-bottom: 1px solid var(--app-divider);
    opacity: 0;
    transition: opacity 160ms ease;
    /* Prefixed first: the build keeps only the prefixed one when it comes last. */
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    backdrop-filter: saturate(180%) blur(20px);
  }

  .title-bar-shown {
    opacity: 1;
  }

  .back-button {
    display: grid;
    flex: none;
    width: var(--app-touch-target);
    height: var(--app-touch-target);
    /* The chevron lines up with the page's edge. */
    margin: 0 -0.5rem 0 -0.75rem;
    padding: 0;
    color: var(--app-text);
    place-items: center;
    cursor: pointer;
    background: none;
    border: 0;
    border-radius: var(--app-radius-control);
  }
}

@media (max-width: 640px) {
  .page-actions {
    gap: 0.5rem;
  }

  /* An action shrinks to its icon beside the avatar. Its label stays for screen readers. */
  .page-actions :deep(.p-button) {
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
  }

  .page-actions :deep(.p-button-label) {
    display: none;
  }
}
</style>
