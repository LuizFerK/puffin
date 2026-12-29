<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue"
import type { ExplainQuery, PlanNode } from "../../sql/explain/plan"
import { formatBuffers, formatMs } from "../../sql/explain/format"
import { defaultNode, slowestNode, statCells } from "../../sql/explain/view"
import PlanNodePanel from "./explain/PlanNodePanel.vue"
import PlanNodeRow from "./explain/PlanNodeRow.vue"
import PlanStats from "./explain/PlanStats.vue"
import type { PlanView } from "./explain/PlanControls.vue"

// The view toggle, details switch and copy button live in the results tab row, which owns their state
const props = defineProps<{
  queries: ExplainQuery[]
  // The result cell the plans came from, for the JSON view
  raw: unknown
  view: PlanView
  showDetails: boolean
}>()

// The side panel wraps under the tree when both don't fit (520px + 300px, as their flex bases say)
const body = ref<HTMLElement | null>(null)
const stacked = ref(false)
const observer = new ResizeObserver(([entry]) => {
  stacked.value = entry.contentRect.width < 820
})
watch(body, (element, previous) => {
  if (previous) observer.unobserve(previous)
  if (element) observer.observe(element)
})
onBeforeUnmount(() => observer.disconnect())

// A statement that rules rewrite into several has one plan each; one shows at a time
const queryIndex = ref(0)
const query = computed(() => props.queries[Math.min(queryIndex.value, props.queries.length - 1)])

// Collapsed node ids and the selected one, per plan; a new result starts expanded, on its slowest node
const collapsed = ref(new Set<number>())
const selectedId = ref<number | null>(null)

function reset() {
  collapsed.value = new Set()
  selectedId.value = null
}
watch(
  () => props.queries,
  () => {
    queryIndex.value = 0
    reset()
  },
)
watch(queryIndex, reset)

const selected = computed<PlanNode>(
  () => query.value.nodes.find((node) => node.id === selectedId.value) ?? defaultNode(query.value),
)

function toggle(node: PlanNode) {
  const next = new Set(collapsed.value)
  if (!next.delete(node.id)) next.add(node.id)
  collapsed.value = next
}

function isHidden(node: PlanNode) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (collapsed.value.has(parent.id)) return true
  }
  return false
}

const visibleNodes = computed(() => query.value.nodes.filter((node) => !isHidden(node)))

// Nodes are depth-first, so a node's subtree is the run of deeper nodes right after it
function descendantCount(node: PlanNode) {
  const { nodes } = query.value
  let index = node.id
  while (index < nodes.length && nodes[index].depth > node.depth) index++
  return index - node.id
}

const stats = computed(() => statCells(query.value))
// Drawn red like the mockup's hot node, unless no node stands out at all
const slowest = computed(() => {
  const node = slowestNode(query.value)
  return node && (node.share ?? 0) > 0.1 ? node : null
})

const columns = computed(() => {
  if (!query.value.analyzed) return "minmax(0, 1fr) 150px 100px 56px"
  return query.value.timed ? "minmax(0, 1fr) 190px 150px 56px" : "minmax(0, 1fr) 150px 56px"
})

const headers = computed(() => {
  if (!query.value.analyzed) return ["NODE", "COST · START..TOTAL", "ROWS · EST.", "WIDTH"]
  const time = query.value.timed ? ["SELF TIME"] : []
  return ["NODE", ...time, "ROWS · ACTUAL / EST.", "LOOPS"]
})

const HEADER_TITLES: Record<string, string> = {
  "SELF TIME": "Time spent in the node itself, without its children, and its share of the execution time",
  "ROWS · ACTUAL / EST.": "Rows per loop the node produced, against the planner's estimate",
  "COST · START..TOTAL": "The planner's estimated cost to the first row and to the last",
  WIDTH: "Estimated average row width in bytes",
}

const json = computed(() => JSON.stringify(props.raw, null, 2))

const hasExtras = computed(() => {
  const q = query.value
  return q.triggers.length > 0 || Object.keys(q.settings).length > 0 || q.jit !== null || q.planningBuffers !== null
})

function jitSummary(jit: Record<string, unknown>) {
  const functions = typeof jit.Functions === "number" ? `${jit.Functions} functions` : null
  const timing = jit.Timing as Record<string, unknown> | undefined
  const total = typeof timing?.Total === "number" ? formatMs(timing.Total) : null
  return [functions, total].filter(Boolean).join(" · ")
}

const segmentClass = (active: boolean) =>
  active ? "bg-pf-line text-pf-strong" : "bg-transparent text-pf-muted hover:text-pf-strong"
</script>

<template>
  <div flex-1 flex flex-col min-h-0 bg-pf-surface text="pf-text [12.5px]">
    <div
      v-if="queries.length > 1 || !query.analyzed || !query.timed"
      h-10
      shrink-0
      flex
      items-center
      gap-2.5
      px-4
      border-b
      border-pf-line
    >
      <div
        v-if="queries.length > 1"
        flex
        h-6.5
        p-0.5
        border
        border-pf-edge
        rounded-md
        text="[11.5px]"
        role="tablist"
        aria-label="Plans"
      >
        <button
          v-for="(_, index) in queries"
          :key="index"
          type="button"
          role="tab"
          :aria-selected="index === queryIndex"
          px-2.5
          rounded
          border-none
          cursor-pointer
          :class="segmentClass(index === queryIndex)"
          @click="queryIndex = index"
        >
          Query {{ index + 1 }}
        </button>
      </div>

      <span
        v-if="!query.analyzed"
        flex
        items-center
        gap-1.5
        h-5.5
        px-1.5
        rounded
        text="[10.5px] [#FCD34D]"
        class="bg-amber-400/12"
        title="Without ANALYZE the plan only has the planner's estimates. ANALYZE runs the statement to measure it."
      >
        <div i-lucide-info text-xs></div>
        Estimates only
      </span>
      <span
        v-else-if="!query.timed"
        flex
        items-center
        gap-1.5
        h-5.5
        px-1.5
        rounded
        bg-pf-line
        text="[10.5px] pf-soft"
        title="ANALYZE ran with TIMING OFF: rows and loops were counted, time was not"
      >
        <div i-lucide-timer-off text-xs></div>
        Timing off
      </span>
    </div>

    <pre v-if="view === 'json'" flex-1 overflow-auto m-0 p-4 text="[11.5px] pf-text" leading="[1.6]" font-mono>{{
      json
    }}</pre>

    <template v-else>
      <PlanStats :cells="stats" />

      <div ref="body" flex-1 min-h-0 overflow-auto flex flex-wrap>
        <div min-w-0 :style="{ flex: '999 1 520px' }">
          <div
            grid
            gap-3
            px-4
            py-2
            sticky
            top-0
            z-1
            bg-pf-surface
            border-b
            border-pf-line
            text="[10.5px] pf-faint"
            tracking="[0.06em]"
            :style="{ gridTemplateColumns: columns }"
          >
            <span
              v-for="(header, index) in headers"
              :key="header"
              :class="index === headers.length - 1 ? 'text-right' : ''"
              :title="HEADER_TITLES[header]"
              >{{ header }}</span
            >
          </div>

          <PlanNodeRow
            v-for="node in visibleNodes"
            :key="node.id"
            :node="node"
            :query="query"
            :columns="columns"
            :selected="node.id === selected.id"
            :hot="node === slowest"
            :collapsed="collapsed.has(node.id)"
            :hidden-count="collapsed.has(node.id) ? descendantCount(node) : 0"
            :show-details="showDetails"
            @select="selectedId = node.id"
            @toggle="toggle(node)"
          />

          <div v-if="hasExtras" px-4 py-3 flex flex-col gap-1 text="[11px] pf-muted" leading="[1.6]">
            <div v-if="query.planningBuffers">
              <span text-pf-faint>Planning buffers:</span> {{ formatBuffers(query.planningBuffers) }}
            </div>
            <div v-for="(trigger, index) in query.triggers" :key="index">
              <span text-pf-faint>Trigger:</span> {{ trigger.name
              }}<template v-if="trigger.relation"> on {{ trigger.relation }}</template>
              <template v-if="trigger.time !== null"> · {{ formatMs(trigger.time) }}</template>
              <template v-if="trigger.calls !== null"> · {{ trigger.calls }} calls</template>
            </div>
            <div v-if="Object.keys(query.settings).length">
              <span text-pf-faint>Settings:</span>
              {{
                Object.entries(query.settings)
                  .map(([name, value]) => `${name} = ${value}`)
                  .join(", ")
              }}
            </div>
            <div v-if="query.jit"><span text-pf-faint>JIT:</span> {{ jitSummary(query.jit) }}</div>
          </div>
        </div>

        <aside
          :style="{ flex: '1 1 300px' }"
          min-w-0
          border-pf-line
          bg-pf-bg
          aria-label="Selected node"
          :class="stacked ? 'border-t' : 'border-l'"
        >
          <PlanNodePanel :node="selected" :hot="selected === slowest" />
        </aside>
      </div>
    </template>
  </div>
</template>
