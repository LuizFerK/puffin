<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from "vue"
import Button from "../Button.vue"
import Modal from "../Modal.vue"
import FormInput from "../FormInput.vue"
import ConnectionPicker from "./ConnectionPicker.vue"
import SelectableCard from "./SelectableCard.vue"
import { formatDateTime } from "../../helpers/dateHelpers"
import { connectionLabel } from "../../helpers/connectionHelpers"
import type { Connection, Backup, RestoreMode } from "../../types"

const props = defineProps<{
  open: boolean
  backup: Backup | null
  connections: Connection[]
}>()

const emit = defineEmits<{
  close: []
  confirm: [target: Connection, mode: RestoreMode]
}>()

const MODES = [
  {
    value: "replace",
    label: "Replace objects",
    description: "Drops and recreates every object in the backup. Objects that are not in the backup stay untouched.",
    icon: "i-lucide-replace",
  },
  {
    value: "recreate",
    label: "Recreate database",
    description: "Drops the whole database, disconnecting every open session, and restores into a fresh one.",
    icon: "i-lucide-database-zap",
  },
] satisfies { value: RestoreMode; label: string; description: string; icon: string }[]

type Mode = (typeof MODES)[number]

const STEPS = ["Target", "Mode", "Confirm"]

// The parent remounts this modal on every open, so this is always a fresh start.
// Nothing is preselected: the target of a destructive restore must be a deliberate choice.
const step = ref(0)
const targetId = ref<string | null>(null)
const mode = shallowRef<Mode>(MODES[0])
const confirmText = ref("")
const confirmInput = ref<InstanceType<typeof FormInput> | null>(null)

const target = computed(() => props.connections.find((c) => c.id === targetId.value) ?? null)
// The database name alone can mislead (a local db named *_dev), so the connection is typed instead
const targetLabel = computed(() => (target.value ? connectionLabel(target.value) : ""))
const isSource = computed(() => target.value?.id === props.backup?.connectionId)
const isLastStep = computed(() => step.value === STEPS.length - 1)
const canAdvance = computed(() => step.value !== 0 || target.value !== null)
const canRestore = computed(() => target.value !== null && confirmText.value === targetLabel.value)

// Reaching the last step always starts from an empty confirmation
watch(isLastStep, async (last) => {
  if (!last) return
  confirmText.value = ""
  await nextTick()
  confirmInput.value?.focus()
})

function next() {
  if (canAdvance.value) step.value++
}

function back() {
  if (step.value === 0) emit("close")
  else step.value--
}

function confirm() {
  if (target.value && canRestore.value) emit("confirm", target.value, mode.value.value)
}

function stepClass(i: number) {
  if (i < step.value) return "bg-pf-accent/15 border-pf-accent/40 text-pf-accent-bright"
  if (i === step.value) return "border-pf-accent/60 text-pf-accent-bright"
  return "border-pf-line text-pf-dim"
}
</script>

<template>
  <Modal :open="open" title="Restore backup" @close="emit('close')">
    <div v-if="backup" flex flex-col gap-5 text-sm>
      <!-- Step indicator -->
      <div flex items-center gap-2 text-xs>
        <template v-for="(label, i) in STEPS" :key="label">
          <div v-if="i > 0" flex-1 h-px :class="i <= step ? 'bg-pf-accent/40' : 'bg-pf-line'"></div>
          <div flex items-center gap-1.5 :class="i <= step ? 'text-pf-strong' : 'text-pf-dim'">
            <span
              w-5
              h-5
              rounded-full
              flex
              items-center
              justify-center
              text="tiny"
              font-semibold
              border
              :class="stepClass(i)"
            >
              <div v-if="i < step" i-lucide-check></div>
              <template v-else>{{ i + 1 }}</template>
            </span>
            {{ label }}
          </div>
        </template>
      </div>

      <!-- Step 1: target -->
      <div v-if="step === 0" flex flex-col gap-3>
        <p text-pf-muted>
          Where should the backup of
          <span text-pf-strong font-medium>{{ backup.connectionName }}</span>
          from {{ formatDateTime(backup.createdAt) }} be restored?
        </p>
        <ConnectionPicker v-model="targetId" :connections="connections" :source-id="backup.connectionId" />
        <p v-if="isSource" text-xs text-warn-400>
          This is the connection the backup was taken from. Anything changed since then will be lost.
        </p>
      </div>

      <!-- Step 2: mode -->
      <div v-else-if="step === 1" flex flex-col gap-2>
        <p text-pf-muted mb-1>How should the target database be overwritten?</p>
        <SelectableCard v-for="m in MODES" :key="m.value" :selected="mode === m" @click="mode = m">
          <div :class="[m.icon, mode === m ? 'text-pf-accent-bright' : 'text-pf-dim']" mt-0.5 shrink-0></div>
          <div flex flex-col gap-0.5>
            <span text-pf-strong>{{ m.label }}</span>
            <span text-xs text-pf-faint>{{ m.description }}</span>
          </div>
        </SelectableCard>
      </div>

      <!-- Step 3: confirm -->
      <div v-else-if="target" flex flex-col gap-4>
        <dl grid gap-x-4 gap-y-2 m-0 text-xs style="grid-template-columns: auto 1fr">
          <dt text-pf-faint>Backup</dt>
          <dd m-0 text-pf-text truncate>
            {{ backup.connectionName }}
            <span text-pf-faint>· {{ formatDateTime(backup.createdAt) }}</span>
          </dd>
          <dt text-pf-faint>Target</dt>
          <dd m-0 text-pf-text truncate>
            {{ targetLabel }}
            <span text-pf-faint font-mono>· {{ target.host }}:{{ target.port }}/{{ target.database }}</span>
          </dd>
          <dt text-pf-faint>Mode</dt>
          <dd m-0 text-pf-text>{{ mode.label }}</dd>
        </dl>

        <div flex flex-col gap-3 p-3 rounded-lg bg-danger-500="/5" border border-danger-500="/30">
          <div flex gap-2 text-danger-400>
            <div i-lucide-triangle-alert mt-0.5 shrink-0></div>
            <span text-xs leading-5>
              This overwrites data in
              <span font-mono font-semibold>{{ target.database }}</span>
              on <span font-semibold>{{ targetLabel }}</span>
              and cannot be undone.
            </span>
          </div>
          <FormInput
            ref="confirmInput"
            v-model="confirmText"
            tone="danger"
            mono
            spellcheck="false"
            autocomplete="off"
            @keydown.enter="confirm"
          >
            <template #label>
              <span text-xs font-normal>
                Type <span font-mono font-semibold text-pf-strong>{{ targetLabel }}</span> to confirm
              </span>
            </template>
          </FormInput>
        </div>
      </div>
    </div>

    <template #footer>
      <Button variant="ghost" @click="back">{{ step === 0 ? "Cancel" : "Back" }}</Button>
      <Button v-if="!isLastStep" variant="solid" :disabled="!canAdvance" @click="next">
        Next
        <div i-lucide-chevron-right></div>
      </Button>
      <Button v-else variant="solid" danger icon="i-lucide-archive-restore" :disabled="!canRestore" @click="confirm">
        Restore
      </Button>
    </template>
  </Modal>
</template>
