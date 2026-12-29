<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import PgErrorMessage from "../console/PgErrorMessage.vue"
import { formatDuration } from "../../helpers/backupHelpers"
import type { BackupJob } from "../../types"

const props = defineProps<{
  job: BackupJob
}>()

defineEmits<{
  dismiss: []
}>()

const logRef = ref<HTMLElement | null>(null)

const STATUS = {
  running: "i-lucide-loader-circle animate-spin text-emerald-400",
  success: "i-lucide-circle-check text-emerald-400",
  error: "i-lucide-circle-x text-red-400",
}

// Ticks once a second while the job runs, so the elapsed time stays current
const now = ref(Date.now())
let timer = 0
watch(
  () => props.job.status,
  (status) => {
    clearInterval(timer)
    if (status === "running") timer = window.setInterval(() => (now.value = Date.now()), 1000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(timer))

const elapsed = computed(() => formatDuration(Math.max(0, (props.job.finishedAt ?? now.value) - props.job.startedAt)))

// Puffin's own lines read as commands; pg_dump and pg_restore prefix warnings and errors
function lineTone(line: string) {
  if (line.startsWith("puffin:")) return "text-pf-text"
  if (/\bwarning:/i.test(line)) return "text-amber-300"
  if (/\b(error|fatal):/i.test(line)) return "text-red-300"
  return ""
}

// Follow the tail only while the user hasn't scrolled up to read something.
// The log is replaced once per batch, so this runs per batch, not per line.
watch(
  () => props.job.log,
  async () => {
    const el = logRef.value
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    await nextTick()
    if (atBottom) el.scrollTop = el.scrollHeight
  },
)
</script>

<template>
  <div flex-1 min-h-65 flex flex-col overflow-hidden rounded-10px border border-pf-line bg-pf-bg>
    <div shrink-0 flex flex-wrap items-center gap-2.5 px-3.5 py-3 border-b border-pf-line>
      <span :class="STATUS[job.status]" class="text-[15px]"></span>
      <span min-w-0 truncate text-pf-title font-medium>{{ job.title }}</span>
      <div flex-1></div>
      <span text-pf-muted class="text-[11.5px]">{{ elapsed }}</span>
      <button
        v-if="job.status !== 'running'"
        type="button"
        h-6.5
        px-2.5
        rounded-md
        border
        border-solid
        border-pf-edge
        text-pf-soft
        cursor-pointer
        transition-colors
        hover:bg-pf-hover
        hover:text-pf-title
        class="text-[11.5px]"
        @click="$emit('dismiss')"
      >
        Dismiss
      </button>
    </div>

    <!-- pg_dump reports no total, so the bar only says that work is going on -->
    <div v-if="job.status === 'running'" h-0.75 shrink-0 overflow-hidden bg-pf-hover>
      <div h-full w="1/3" bg-emerald-400 class="job-progress"></div>
    </div>

    <div
      v-if="job.error"
      shrink-0
      flex
      flex-col
      px-3.5
      py-3
      border-b
      border-pf-line
      class="bg-[rgba(248,113,113,0.05)]"
    >
      <PgErrorMessage :error="job.error" />
    </div>

    <div ref="logRef" flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 leading-5 text-pf-muted class="text-[11.5px]">
      <div v-for="(line, i) in job.log" :key="i" whitespace-pre-wrap break-all :class="lineTone(line)">{{ line }}</div>
      <div v-if="job.log.length === 0 && job.status === 'running'" text-pf-faint>Waiting for output…</div>
      <div v-if="job.status === 'success' && job.successMessage" text-emerald-300>{{ job.successMessage }}</div>
    </div>
  </div>
</template>

<style scoped>
.job-progress {
  animation: job-progress 1.4s ease-in-out infinite;
}

@keyframes job-progress {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .job-progress {
    animation: none;
    width: 100%;
    opacity: 0.4;
  }
}
</style>
