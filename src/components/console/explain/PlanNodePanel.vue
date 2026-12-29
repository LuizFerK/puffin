<script setup lang="ts">
import { computed } from "vue"
import type { PlanNode } from "../../../sql/explain/plan"
import { formatBuffers, formatMs, formatRows, timeSeverity } from "../../../sql/explain/format"
import {
  conditions,
  formatDuration,
  formatShare,
  misestimateWarning,
  otherDetails,
  removedRows,
  splitTitle,
} from "../../../sql/explain/view"

const props = defineProps<{ node: PlanNode; hot: boolean }>()

interface Card {
  label: string
  value: string
  title?: string
  tone?: string
}

const title = computed(() => splitTitle(props.node.title))

const TIME_TONE = { none: "text-pf-title", low: "text-[#FCD34D]", medium: "text-[#FCA5A5]", high: "text-[#FCA5A5]" }

function timeCards(node: PlanNode, hot: boolean): Card[] {
  if (node.exclusiveTime === null || node.neverExecuted) return []
  const self = {
    label: "Self time",
    value: formatDuration(node.exclusiveTime),
    title: formatMs(node.exclusiveTime),
    tone: hot ? TIME_TONE.high : TIME_TONE[timeSeverity(node.share)],
  }
  const share = node.share === null ? [] : [{ label: "Share of total", value: formatShare(node.share) }]
  return [self, ...share]
}

function bufferCards(node: PlanNode): Card[] {
  const own = node.exclusiveBuffers
  if (!own) return []
  const read = own.sharedRead ? ` · ${formatRows(own.sharedRead)} read` : ""
  const value = `${formatRows(own.sharedHit)} hit${read}`
  return [
    { label: "Buffers", value, title: `Own: ${formatBuffers(own)}\nWith children: ${formatBuffers(node.buffers!)}` },
  ]
}

function fillerCards(node: PlanNode): Card[] {
  const inclusive =
    node.inclusiveTime === null || node.neverExecuted
      ? []
      : [{ label: "With children", value: formatDuration(node.inclusiveTime), title: formatMs(node.inclusiveTime) }]
  const rows =
    node.actual && !node.neverExecuted
      ? [
          {
            label: "Rows · actual / est.",
            value: `${formatRows(node.actual.rows)} / ${formatRows(node.estimate.rows)}`,
          },
        ]
      : [{ label: "Est. rows", value: formatRows(node.estimate.rows) }]
  const loops = node.actual && !node.neverExecuted ? [{ label: "Loops", value: formatRows(node.actual.loops) }] : []
  const cost = [
    {
      label: "Est. cost",
      value: node.estimate.totalCost.toFixed(2),
      title: `Startup ${node.estimate.startupCost.toFixed(2)}`,
    },
  ]
  return [...inclusive, ...rows, ...loops, ...cost]
}

// The mockup's four: time, share, rows removed and buffers, topped up with what the plan has when it lacks those
const cards = computed<Card[]>(() =>
  [
    ...timeCards(props.node, props.hot),
    ...removedRows(props.node)
      .filter(({ rows }) => rows > 0)
      .map(({ label, rows }) => ({ label, value: formatRows(rows) })),
    ...bufferCards(props.node),
    ...fillerCards(props.node),
  ].slice(0, 4),
)

const warning = computed(() => misestimateWarning(props.node))
</script>

<template>
  <div p-4 sticky top-0>
    <div text="[10.5px] pf-label" tracking="[0.06em]">SELECTED NODE</div>
    <div mt-1.5 text="[14px] pf-title" font-semibold break-words>
      <span v-if="node.subplanName" text="pf-soft [11px]" font-normal mr-1.5>{{ node.subplanName }}</span>
      {{ title.name }}<span v-if="title.target" text-blue-300 font-normal>{{ ` ${title.target}` }}</span>
    </div>

    <div v-if="node.neverExecuted" mt-3.5 p-2.5 rounded-md bg-pf-well text="pf-soft [11.5px]" leading-relaxed>
      This node never ran, so it has no actual rows or time.
    </div>

    <div mt-3.5 grid grid-cols-2 gap-2.5>
      <div v-for="card in cards" :key="card.label" p-2.5 border border-pf-line rounded-md min-w-0 :title="card.title">
        <div text="[10.5px] pf-label" break-words>{{ card.label }}</div>
        <div mt-0.75 font-semibold break-words :class="card.tone ?? 'text-pf-title'">{{ card.value }}</div>
      </div>
    </div>

    <template v-for="condition in conditions(node)" :key="condition.label">
      <div mt-3.5 text="[10.5px] pf-label" tracking="[0.06em]" uppercase>{{ condition.label }}</div>
      <div mt-1.5 p-2.5 rounded-md bg-pf-well text="pf-text [11.5px]" leading="[1.6]" break-words>
        {{ condition.value }}
      </div>
    </template>

    <div
      v-if="warning"
      mt-3.5
      flex
      gap-2
      p-2.5
      rounded-md
      border
      text="[#FCD34D] [11.5px]"
      leading="[1.55]"
      class="bg-amber-400/6 border-amber-400/20"
    >
      <div i-lucide-triangle-alert shrink-0 mt-0.5 text-sm></div>
      <span>{{ warning }}</span>
    </div>

    <template v-if="otherDetails(node).length">
      <div mt-3.5 text="[10.5px] pf-label" tracking="[0.06em]">DETAILS</div>
      <dl mt-1.5 mb-0 text="[11px]" leading="[1.6]">
        <div v-for="detail in otherDetails(node)" :key="detail.label" flex gap-2 min-w-0>
          <dt text-pf-faint shrink-0>{{ detail.label }}</dt>
          <dd m-0 text-pf-soft min-w-0 break-words>{{ detail.value }}</dd>
        </div>
      </dl>
    </template>
  </div>
</template>
