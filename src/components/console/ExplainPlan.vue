<script setup lang="ts">
import { computed, ref, watch } from "vue"
import type { ExplainQuery, PlanNode } from "../../sql/explain/plan"
import {
  formatBlocks,
  formatBuffers,
  formatFactor,
  formatMisestimate,
  formatMs,
  formatPercent,
  formatRows,
  misestimateSeverity,
  timeSeverity,
  type Severity,
} from "../../sql/explain/format"
import Button from "../Button.vue"
import Tabs from "../Tabs.vue"

const props = defineProps<{
  queries: ExplainQuery[]
  // The result cell the plans came from, for the JSON view
  raw: unknown
}>()

const emit = defineEmits<{
  copy: [e: MouseEvent, text: string]
}>()

type PlanView = "plan" | "json"

const view = ref<PlanView>("plan")
const viewItems: { id: PlanView }[] = [{ id: "plan" }, { id: "json" }]
const showDetails = ref(true)

// Collapsed nodes by query index and node id; a new plan starts fully expanded
const collapsed = ref(new Set<string>())
watch(() => props.queries, () => { collapsed.value = new Set() })

const collapseKey = (queryIndex: number, node: PlanNode) => `${queryIndex}:${node.id}`

function toggle(queryIndex: number, node: PlanNode) {
  const key = collapseKey(queryIndex, node)
  const next = new Set(collapsed.value)
  if (!next.delete(key)) next.add(key)
  collapsed.value = next
}

function isHidden(queryIndex: number, node: PlanNode) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (collapsed.value.has(collapseKey(queryIndex, parent))) return true
  }
  return false
}

const visibleNodes = (queryIndex: number, query: ExplainQuery) => query.nodes.filter((node) => !isHidden(queryIndex, node))

// Nodes are depth-first, so a node's subtree is the run of deeper nodes right after it
function descendantCount(query: ExplainQuery, node: PlanNode) {
  let index = node.id
  while (index < query.nodes.length && query.nodes[index].depth > node.depth) index++
  return index - node.id
}

const json = computed(() => JSON.stringify(props.raw, null, 2))

// Estimates only, so there's no time or actual rows to show anywhere
const analyzed = computed(() => props.queries.some((query) => query.analyzed))

const SEVERITY_CLASS: Record<Severity, string> = {
  none: "",
  low: "bg-amber-500/10 text-amber-300",
  medium: "bg-orange-500/20 text-orange-300",
  high: "bg-red-500/25 text-red-300",
}

function rowsTitle(node: PlanNode) {
  const planned = `Planned ${formatRows(node.estimate.rows)} per loop`
  if (!node.actual) return planned
  return `${formatRows(node.totalRows ?? 0)} rows over ${node.actual.loops} loops · ${planned}`
}

function misestimateTitle(node: PlanNode) {
  if (!node.misestimate?.direction) return "The planner estimated the rows exactly"
  const way = node.misestimate.direction === "under" ? "more" : "fewer"
  return `${formatFactor(node.misestimate.factor)} times ${way} rows than the planner estimated`
}

function buffersTitle(node: PlanNode) {
  if (!node.buffers || !node.exclusiveBuffers) return ""
  return `Own: ${formatBuffers(node.exclusiveBuffers)}\nWith children: ${formatBuffers(node.buffers)}`
}

function jitSummary(jit: Record<string, unknown>) {
  const functions = typeof jit.Functions === "number" ? `${jit.Functions} functions` : null
  const timing = jit.Timing as Record<string, unknown> | undefined
  const total = typeof timing?.Total === "number" ? formatMs(timing.Total) : null
  return [functions, total].filter(Boolean).join(" · ")
}
</script>

<template>
  <div flex-1 flex flex-col min-h-0>
    <div h-8 border-b border-gray="800/60" flex items-center px-4 gap-5 text-xs text-gray-400 shrink-0>
      <Tabs class="-ml-2" size="sm" label="Plan views" :items="viewItems" :active="view" @select="(id) => (view = id)">
        <template #tab="{ item }">{{ item.id === "plan" ? "Plan" : "JSON" }}</template>
      </Tabs>

      <template v-if="queries.length === 1">
        <div v-if="queries[0].planningTime !== null" flex shrink-0 items-center gap-1.5 title="Planning time">
          <div i-lucide-compass text-xs></div>
          {{ formatMs(queries[0].planningTime) }}
        </div>
        <div v-if="queries[0].executionTime !== null" flex shrink-0 items-center gap-1.5 title="Execution time">
          <div i-lucide-timer text-xs></div>
          {{ formatMs(queries[0].executionTime) }}
        </div>
      </template>
      <div
        v-if="!analyzed" flex shrink-0 items-center gap-1.5 text-amber-400
        title="Without ANALYZE the plan only has the planner's estimates. ANALYZE runs the statement to measure it."
      >
        <div i-lucide-info text-xs></div>
        Estimates only
      </div>

      <div flex-1></div>

      <Button
        v-if="view === 'plan'" size="sm" :icon="showDetails ? 'i-lucide-eye-off' : 'i-lucide-eye'"
        title="Each node's conditions, keys and counters" @click="showDetails = !showDetails"
      >
        {{ showDetails ? "Hide details" : "Show details" }}
      </Button>
      <Button v-else size="sm" icon="i-lucide-copy" title="Copy the plan as JSON" @click="(e: MouseEvent) => emit('copy', e, json)">
        Copy
      </Button>
    </div>

    <pre v-if="view === 'json'" flex-1 overflow-auto m-0 p-4 text-xs font-mono text-gray-300>{{ json }}</pre>

    <div v-else flex-1 overflow-auto>
      <section v-for="(query, q) in queries" :key="q" mb-4>
        <div v-if="queries.length > 1" px-4 pt-3 pb-1 text-xs text-gray-500 font-medium>
          Query {{ q + 1 }}
          <span v-if="query.executionTime !== null" font-normal> · {{ formatMs(query.executionTime) }}</span>
        </div>

        <table text-left text-xs font-mono border-collapse w-full>
          <thead>
            <tr text-gray-500 border-b border-gray="800/60" whitespace-nowrap>
              <th font-medium uppercase py-3 px-4 w-12>#</th>
              <template v-if="query.timed">
                <th font-medium py-3 px-4 text-right title="Time spent in the node itself, without its children">exclusive</th>
                <th font-medium py-3 px-4 text-right title="Time spent in the node and everything below it">inclusive</th>
              </template>
              <template v-if="query.analyzed">
                <th font-medium py-3 px-4 text-right title="How many times the row estimate was off: ↑ more rows than estimated, ↓ fewer">rows×</th>
                <th font-medium py-3 px-4 text-right title="Rows per loop">rows</th>
                <th font-medium py-3 px-4 text-right>loops</th>
                <th v-if="query.root.buffers" font-medium py-3 px-4 text-right title="Shared blocks the node read itself: hit in shared buffers, read from outside">buffers</th>
              </template>
              <template v-else>
                <th font-medium py-3 px-4 text-right title="Estimated total cost">cost</th>
                <th font-medium py-3 px-4 text-right title="Estimated rows per loop">rows</th>
              </template>
              <th font-medium py-3 px-4 w-full>node</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="node in visibleNodes(q, query)"
              :key="node.id"
              border-b border-gray="800/40" hover:bg-gray="800/20" transition-colors align-top
              :class="node.neverExecuted ? 'opacity-50' : ''"
            >
              <td py-2 px-4 text-gray-500>{{ node.id }}</td>

              <template v-if="query.timed">
                <td
                  py-2 px-4 text-right whitespace-nowrap
                  :class="SEVERITY_CLASS[timeSeverity(node.share)] || 'text-gray-300'"
                  :title="node.share === null ? undefined : `${formatPercent(node.share)} of the execution time`"
                >
                  {{ node.exclusiveTime === null ? "" : formatMs(node.exclusiveTime) }}
                </td>
                <td py-2 px-4 text-right whitespace-nowrap text-gray-400>
                  {{ node.inclusiveTime === null ? "" : formatMs(node.inclusiveTime) }}
                </td>
              </template>

              <template v-if="query.analyzed">
                <td
                  py-2 px-4 text-right whitespace-nowrap
                  :class="SEVERITY_CLASS[misestimateSeverity(node.misestimate)] || 'text-gray-400'"
                  :title="node.misestimate ? misestimateTitle(node) : undefined"
                >
                  {{ node.misestimate ? formatMisestimate(node.misestimate) : "" }}
                </td>
                <td py-2 px-4 text-right whitespace-nowrap text-gray-300 :title="rowsTitle(node)">
                  {{ node.actual ? formatRows(node.actual.rows) : "" }}
                </td>
                <td py-2 px-4 text-right whitespace-nowrap text-gray-400>{{ node.actual?.loops ?? "" }}</td>
                <td v-if="query.root.buffers" py-2 px-4 text-right whitespace-nowrap text-gray-400 :title="buffersTitle(node)">
                  <template v-if="node.exclusiveBuffers && (node.exclusiveBuffers.sharedHit || node.exclusiveBuffers.sharedRead)">
                    {{ formatBlocks(node.exclusiveBuffers.sharedHit) }}
                    <span v-if="node.exclusiveBuffers.sharedRead" text-amber-300> · {{ formatBlocks(node.exclusiveBuffers.sharedRead) }}</span>
                  </template>
                </td>
              </template>
              <template v-else>
                <td py-2 px-4 text-right whitespace-nowrap text-gray-400>{{ node.estimate.totalCost.toFixed(2) }}</td>
                <td py-2 px-4 text-right whitespace-nowrap text-gray-300>{{ formatRows(node.estimate.rows) }}</td>
              </template>

              <td py-2 pr-4>
                <div flex items-start gap-1 :style="{ paddingLeft: `${node.depth * 16}px` }">
                  <button
                    v-if="node.children.length"
                    type="button" class="shrink-0 mt-px p-0.5 rounded text-gray-500 hover:text-gray-200 hover:bg-white/10 cursor-pointer"
                    :aria-label="collapsed.has(collapseKey(q, node)) ? 'Expand node' : 'Collapse node'"
                    :aria-expanded="!collapsed.has(collapseKey(q, node))"
                    @click="toggle(q, node)"
                  >
                    <div block text="[10px]" :class="collapsed.has(collapseKey(q, node)) ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'"></div>
                  </button>
                  <div v-else shrink-0 w-3.5></div>

                  <div min-w-0>
                    <div>
                      <span v-if="node.subplanName" text-gray-500 mr-2>{{ node.subplanName }}</span>
                      <span text-gray-200>{{ node.title }}</span>
                      <span v-if="node.neverExecuted" text-gray-500 italic> (never executed)</span>
                      <span
                        v-if="collapsed.has(collapseKey(q, node))" text-gray-600 ml-2
                      >{{ descendantCount(query, node) }} hidden</span>
                    </div>
                    <div v-if="showDetails && node.details.length" mt-0.5 text-gray-500 break-words>
                      <div v-for="detail in node.details" :key="detail.label">
                        <span text-gray-600>{{ detail.label }}:</span> {{ detail.value }}
                      </div>
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <div
          v-if="query.triggers.length || Object.keys(query.settings).length || query.jit || query.planningBuffers"
          px-4 pt-3 text-xs text-gray-500 flex flex-col gap-1
        >
          <div v-if="query.planningBuffers">
            <span text-gray-600>Planning buffers:</span> {{ formatBuffers(query.planningBuffers) }}
          </div>
          <div v-for="(trigger, index) in query.triggers" :key="index">
            <span text-gray-600>Trigger:</span> {{ trigger.name }}<template v-if="trigger.relation"> on {{ trigger.relation }}</template>
            <template v-if="trigger.time !== null"> · {{ formatMs(trigger.time) }}</template>
            <template v-if="trigger.calls !== null"> · {{ trigger.calls }} calls</template>
          </div>
          <div v-if="Object.keys(query.settings).length">
            <span text-gray-600>Settings:</span>
            {{ Object.entries(query.settings).map(([name, value]) => `${name} = ${value}`).join(", ") }}
          </div>
          <div v-if="query.jit">
            <span text-gray-600>JIT:</span> {{ jitSummary(query.jit) }}
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
