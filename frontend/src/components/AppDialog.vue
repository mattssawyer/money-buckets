<script setup lang="ts">
import { onBeforeUnmount, onDeactivated, ref, useTemplateRef, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { dragToClose, stayAboveKeyboard } from '../sheetDrag'
import { openSheetStep } from '../sheetHistory'

/**
 * Every dialog in the app. With class "bottom-sheet" or "app-sheet" it's a sheet on phones: it
 * follows a finger, closes with a flick or a swipe back, and stays above the keyboard.
 */
defineOptions({ inheritAttrs: false })
const visible = defineModel<boolean>('visible', { required: true })
const { unsaved } = defineProps<{
  /** There are changes that closing would lose, so it asks first. */
  unsaved?: boolean
}>()

const grabber = useTemplateRef<HTMLElement>('grabber')
const asking = ref(false)
let closeStep = () => {}
let cleanUp = () => {}

/** Closes the dialog unless that would lose changes. Returns whether it closed. */
function requestClose(): boolean {
  if (unsaved) {
    asking.value = true
    return false
  }
  visible.value = false
  return true
}

function discard() {
  asking.value = false
  visible.value = false
}

watch(
  visible,
  (open) => {
    if (open) closeStep = openSheetStep(requestClose)
    else closeStep()
  },
  { immediate: true },
)

function onShow() {
  cleanUp()
  const dialog = grabber.value?.closest<HTMLElement>('.p-dialog')
  if (!dialog?.matches('.bottom-sheet, .app-sheet')) return
  const undoDrag = dragToClose(dialog, requestClose)
  const undoKeyboard = stayAboveKeyboard(dialog)
  cleanUp = () => {
    undoDrag()
    undoKeyboard()
  }
}

// The page is kept while another one shows, but what it had open isn't.
onDeactivated(discard)
onBeforeUnmount(() => {
  cleanUp()
  closeStep()
})
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    dismissable-mask
    block-scroll
    :draggable="false"
    v-bind="$attrs"
    @update:visible="requestClose"
    @show="onShow"
  >
    <template #header>
      <span ref="grabber" class="sheet-grabber" aria-hidden="true" />
      <slot name="header" />
    </template>
    <slot />
  </Dialog>

  <Dialog
    v-model:visible="asking"
    modal
    dismissable-mask
    :draggable="false"
    :closable="false"
    class="bottom-sheet discard-dialog"
    aria-labelledby="discard-title"
    :style="{ width: 'min(22rem, calc(100vw - 2rem))' }"
  >
    <template #header>
      <h2 id="discard-title" class="p-dialog-title" tabindex="-1" autofocus>
        Discard your changes?
      </h2>
    </template>
    <div class="discard-actions">
      <Button label="Discard changes" severity="secondary" @click="discard" />
      <Button label="Keep editing" @click="asking = false" />
    </div>
  </Dialog>
</template>

<style scoped>
.p-dialog-title {
  margin: 0;
}

.p-dialog-title:focus {
  outline: none;
}

.discard-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
</style>
