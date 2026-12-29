<script setup lang="ts">
import { computed } from "vue"
import type { ExplainQuery, PlanNode } from "../../../sql/explain/plan"
import { formatMs, formatPercent, formatRows, timeSeverity } from "../../../sql/explain/format"
import {
  branchGlyph,
  formatDuration,
  formatShare,
  misestimateFlag,
  splitTitle,
  summaryLine,
} from "../../../sql/explain/view"

const props = defineProps<{
  node: PlanNode
  query: ExplainQuery
  columns: string
  selected: boolean
  hot: boolean
  collapsed: boolean
  hiddenCount: number
  showDetails: boolean
}>()

const emit = defineEmits<{
  select: []
  toggle: []
}>()

const title = computed(() => splitTitle(props.node.title))
const flag = computed(() => misestimateFlag(props.node))
const flagClass = computed(() =>
  (props.node.misestimate?.factor ?? 0) >= 100 ? "bg-red-400/12 text-[#FCA5A5]" : "bg-amber-400/12 text-[#FCD34D]",
)

const BAR_COLOR = { none: "rgb(var(--pf-accent-bright))", low: "#FBBF24", medium: "#F87171", high: "#F87171" }
const bar = computed(() => ({
  width: `${Math.max((props.node.share ?? 0) * 100, 1.5)}%`,
  background: props.hot ? "#F87171" : BAR_COLOR[timeSeverity(props.node.share)],
}))

const timeTitle = computed(() => {
  const { exclusiveTime, inclusiveTime, share } = props.node
  if (exclusiveTime === null) return undefined
  const lines = [`Self: ${formatMs(exclusiveTime)}`]
  if (inclusiveTime !== null) lines.push(`With children: ${formatMs(inclusiveTime)}`)
  if (share !== null) lines.push(`${formatPercent(share)} of the execution time`)
  return lines.join("\n")
})

const rowsTitle = computed(() => {
  const { actual, estimate, totalRows } = props.node
  const planned = `Planned ${formatRows(estimate.rows)} per loop`
  if (!actual) return planned
  return `${formatRows(totalRows ?? 0)} rows over ${actual.loops} loops · ${planned}`
})
</script>

<template>
  <div
    role="button"
    tabindex="0"
    :aria-pressed="selected"
    grid
    gap-3
    items-center
    px-4
    py-2.25
    cursor-pointer
    outline-none
    border-b
    border-pf-raised
    :class="[
      selected
        ? 'bg-emerald-400/6 shadow-[inset_2px_0_0_rgb(var(--pf-accent-bright))]'
        : 'hover:bg-pf-hover/60 focus-visible:bg-pf-hover/60',
      node.neverExecuted ? 'opacity-50' : '',
    ]"
    :style="{ gridTemplateColumns: columns }"
    @click="emit('select')"
    @keydown.enter.prevent="emit('select')"
    @keydown.space.prevent="emit('select')"
  >
    <div min-w-0 flex items-start gap-2 :style="{ paddingLeft: `${node.depth * 18}px` }">
      <span text-pf-dim shrink-0 w-2>{{ branchGlyph(node) }}</span>
      <div min-w-0 flex-1>
        <div flex items-center gap-1.5 min-w-0>
          <span v-if="node.subplanName" shrink-0 px-1.25 rounded bg-pf-line text="[10.5px] pf-soft">{{
            node.subplanName
          }}</span>
          <span text-pf-title font-medium truncate :title="node.title">
            {{ title.name }}<span v-if="title.target" text-blue-300 font-normal>{{ ` ${title.target}` }}</span>
          </span>
          <span v-if="node.neverExecuted" shrink-0 text="pf-faint [11px]" italic>never executed</span>
          <button
            v-if="node.children.length"
            type="button"
            class="shrink-0 grid place-items-center w-4 h-4 rounded text-pf-faint hover:text-pf-strong hover:bg-pf-line cursor-pointer"
            :aria-label="collapsed ? 'Expand node' : 'Collapse node'"
            :aria-expanded="!collapsed"
            :title="collapsed ? 'Expand' : 'Collapse'"
            @click.stop="emit('toggle')"
          >
            <div text="[11px]" :class="collapsed ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'"></div>
          </button>
          <span v-if="collapsed" shrink-0 text="pf-faint [11px]">{{ hiddenCount }} hidden</span>
        </div>
        <div v-if="showDetails" mt-0.5 text="[11px] pf-muted" break-words>
          <div v-for="detail in node.details" :key="detail.label">
            <span text-pf-faint>{{ detail.label }}:</span> {{ detail.value }}
          </div>
          <div v-if="!node.details.length">{{ summaryLine(node) }}</div>
        </div>
        <div v-else mt-0.5 text="[11px] pf-muted" truncate :title="summaryLine(node)">{{ summaryLine(node) }}</div>
      </div>
    </div>

    <template v-if="query.analyzed">
      <div v-if="query.timed" :title="timeTitle">
        <template v-if="node.exclusiveTime !== null && !node.neverExecuted">
          <div flex justify-between text="[11.5px]">
            <span text-pf-strong>{{ formatDuration(node.exclusiveTime) }}</span>
            <span text-pf-muted>{{ node.share === null ? "" : formatShare(node.share) }}</span>
          </div>
          <div mt-1.25 h-1 rounded-sm bg-pf-line>
            <div h-1 rounded-sm :style="bar"></div>
          </div>
        </template>
      </div>

      <div text="[11.5px]" :title="rowsTitle">
        <template v-if="node.neverExecuted">
          <span text-pf-faint>– / {{ formatRows(node.estimate.rows) }}</span>
        </template>
        <template v-else-if="node.actual">
          <span text-pf-strong>{{ formatRows(node.actual.rows) }}</span
          ><span text-pf-faint> / {{ formatRows(node.estimate.rows) }}</span>
          <div v-if="flag">
            <span inline-block mt-0.75 px-1.25 rounded text="[10.5px]" :class="flagClass">{{ flag }}</span>
          </div>
        </template>
      </div>

      <span text="right pf-muted [11.5px]">{{ node.actual?.loops ?? "" }}</span>
    </template>

    <template v-else>
      <div text="[11.5px]" title="Estimated startup and total cost">
        <span text-pf-faint>{{ node.estimate.startupCost.toFixed(2) }}..</span
        ><span text-pf-strong>{{ node.estimate.totalCost.toFixed(2) }}</span>
      </div>
      <span text="pf-strong [11.5px]">{{ formatRows(node.estimate.rows) }}</span>
      <span text="right pf-muted [11.5px]">{{ node.estimate.width }}</span>
    </template>
  </div>
</template>
