<script setup lang="ts">
import { computed, inject, ref } from "vue"
import { RESULT_EDITS_KEY } from "../../composables/useResultEdits"
import PgErrorMessage from "./PgErrorMessage.vue"
import { plural, pluralWord } from "../../helpers/stringHelpers"
import { toAppError } from "../../helpers/errorHelpers"
import SqlHighlighter from "../SqlHighlighter.vue"
import Button from "../Button.vue"
import Modal from "../Modal.vue"

const { pending, rowUpdates, isApplying, applyError, apply, discardAll, previewSql } = inject(RESULT_EDITS_KEY)!

const showConfirm = ref(false)
const showPreview = ref(false)
const preview = ref<string | null>(null)
const previewError = ref<string | null>(null)

defineProps<{
  // The tab's session has an open transaction, which the edits then join
  inTransaction: boolean
}>()

const label = computed(() => plural(pending.value.size, "pending edit"))

const rowCount = computed(() => rowUpdates.value.updates.length)

const tableNames = computed(() => [...new Set(rowUpdates.value.updates.map((u) => `${u.schema}.${u.table}`))])

// Mirrors apply_cell_edits: every UPDATE runs inside one transaction
const toScript = (statements: string[]) => ["BEGIN;", ...statements.map((s) => `${s};`), "COMMIT;"].join("\n\n")

function openConfirm() {
  showPreview.value = false
  preview.value = null
  previewError.value = null
  showConfirm.value = true
}

async function togglePreview() {
  showPreview.value = !showPreview.value
  if (!showPreview.value || preview.value !== null) return

  try {
    preview.value = toScript(await previewSql())
  } catch (e) {
    previewError.value = toAppError(e).detail
  }
}

function openPreview() {
  openConfirm()
  void togglePreview()
}

function confirmApply() {
  showConfirm.value = false
  apply()
}
</script>

<template>
  <div
    v-if="pending.size > 0"
    flex
    flex-wrap
    items-center
    gap-2.5
    px-4
    py-2
    border-b
    border-pf-line
    shrink-0
    class="bg-warn-400/6 text-compact"
  >
    <span class="text-medium" i-lucide-pencil-line text-warn-400 shrink-0 />
    <span text-warn-300 shrink-0>{{ label }}</span>
    <span text-pf-muted truncate>{{
      inTransaction ? "Applies inside the open transaction, through a savepoint" : "Applies in a single transaction"
    }}</span>
    <div flex-1 />
    <Button
      variant="secondary"
      size="24"
      title="Review the UPDATE statements before applying them"
      :disabled="isApplying"
      @click="openPreview"
    >
      Preview SQL
    </Button>
    <Button variant="secondary" size="24" title="Discard changes" :disabled="isApplying" @click="discardAll">
      Discard
    </Button>
    <Button
      variant="solid"
      size="24"
      :icon="isApplying ? 'i-lucide-loader-circle animate-spin' : undefined"
      title="Apply changes"
      :disabled="isApplying"
      @click="openConfirm"
    >
      Apply {{ pluralWord(pending.size, "edit") }}
    </Button>
  </div>

  <Modal :open="showConfirm" :wide="showPreview" title="Apply changes" @close="showConfirm = false">
    <div flex flex-col gap-4 text-sm text-pf-muted>
      <p>
        This will update
        <span text-warn-400 font-semibold>{{ plural(rowCount, "row") }}</span>
        ({{ plural(pending.size, "cell") }}) in <span font-mono text-pf-text>{{ tableNames.join(", ") }}</span
        >.
      </p>
      <p text-xs text-pf-faint>
        All updates run in a single transaction. If any row no longer matches, nothing is written.
      </p>

      <div v-if="showPreview" bg-pf-bg border border-pf-edge rounded-lg p-4 max-h-80 overflow-y-auto>
        <span v-if="previewError" text-danger-400 text-xs>{{ previewError }}</span>
        <SqlHighlighter v-else-if="preview" font-mono text-xs leading-5 whitespace-pre-wrap break-all :sql="preview" />
        <div v-else flex items-center gap-2 text-xs text-pf-faint>
          <div i-lucide-loader-2 class="animate-spin"></div>
          Building preview...
        </div>
      </div>
    </div>

    <template #footer>
      <Button variant="ghost" :icon="showPreview ? 'i-lucide-eye-off' : 'i-lucide-eye'" @click="togglePreview">
        {{ showPreview ? "Hide SQL" : "Preview SQL" }}
      </Button>
      <div flex-1></div>
      <Button variant="ghost" @click="showConfirm = false">Cancel</Button>
      <Button variant="solid" icon="i-lucide-check" @click="confirmApply">
        Update {{ plural(rowCount, "row") }}
      </Button>
    </template>
  </Modal>

  <Modal :open="applyError !== null" title="Failed to apply changes" @close="applyError = null">
    <div v-if="applyError" flex flex-col>
      <PgErrorMessage :error="applyError" />
      <span text-xs text-pf-faint mt-2> Nothing was written. Your changes are still pending. </span>
    </div>

    <template #footer>
      <Button variant="ghost" @click="applyError = null">Close</Button>
    </template>
  </Modal>
</template>
