<script setup lang="ts">
import { computed } from "vue"
import { useConsoleStore, type Tab } from "../../stores/consoleStore"
import { plural } from "../../helpers/stringHelpers"
import Button from "../Button.vue"

const { tab, uncommittedCount } = defineProps<{
  tab: Tab
  // Changes made inside the open transaction, as the output logged them
  uncommittedCount: number
}>()

const { beginTransaction, endTransaction, hasOpenTransaction } = useConsoleStore()

// How the toolbar shows the open transaction: still usable, or failed and waiting for a rollback
const TRANSACTION_TONES = {
  active: {
    box: "border-warn-400/28 bg-warn-400/6",
    dot: "bg-warn-400",
    text: "text-warn-400",
    count: "text-[#B4A77A]",
    label: "IN TRANSACTION",
    lost: "uncommitted",
    title: "Statements run inside a transaction until you commit or roll it back",
  },
  failed: {
    box: "border-danger-400/28 bg-danger-400/6",
    dot: "bg-danger-400",
    text: "text-danger-400",
    count: "text-[#C09090]",
    label: "TRANSACTION FAILED",
    lost: "lost on rollback",
    title: "A statement failed inside the transaction; only a rollback is possible",
  },
}
const tone = computed(() => TRANSACTION_TONES[tab.transaction.value === "active" ? "active" : "failed"])
</script>

<template>
  <Button
    v-if="!hasOpenTransaction(tab)"
    variant="outline"
    size="32"
    icon="i-lucide-git-branch-plus"
    title="Begin a transaction: statements stay uncommitted until you commit or roll back"
    :disabled="tab.isBusy.value"
    @click="beginTransaction(tab)"
  >
    Begin
  </Button>
  <div
    class="rounded-[7px]"
    v-else
    flex
    items-center
    gap-2
    h-8
    pl-2.5
    pr-1
    shrink-0
    border
    :class="tone.box"
    :title="tone.title"
  >
    <span w-1.5 h-1.5 rounded-full shrink-0 :class="tone.dot" />
    <span class="text-small tracking-[0.04em]" font-semibold whitespace-nowrap :class="tone.text">{{
      tone.label
    }}</span>
    <span
      class="text-small"
      v-if="uncommittedCount"
      whitespace-nowrap
      :class="tone.count"
      :title="`${plural(uncommittedCount, 'statement')} changed data inside this transaction`"
      >{{ uncommittedCount }} {{ tone.lost }}</span
    >
    <Button
      class="text-compact"
      v-if="tab.transaction.value === 'active'"
      variant="solid"
      size="24"
      icon="i-lucide-check"
      ml-1
      :disabled="tab.isBusy.value"
      @click="endTransaction(tab, true)"
    >
      Commit
    </Button>
    <Button
      class="text-compact"
      :class="tab.transaction.value === 'active' ? '' : 'ml-1'"
      variant="solid"
      danger
      size="24"
      icon="i-lucide-undo-2"
      :disabled="tab.isBusy.value"
      @click="endTransaction(tab, false)"
    >
      Rollback
    </Button>
  </div>
</template>
