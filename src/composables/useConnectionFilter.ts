import { computed, ref, type Ref } from "vue"
import type { FilterChip } from "../components/FilterChips.vue"
import { connectionByLabel, shortName, usedConnectionLabels } from "../helpers/historyHelpers"
import { useConnectionStore } from "../stores/connectionStore"

/**
 * Narrows entries saved with a connection label down to one connection and a search term,
 * offering a chip per connection the entries use.
 */
export function useConnectionFilter<T extends { connectionName: string }>(
  entries: Ref<T[]>,
  allLabel: string,
  searchText: (entry: T) => string,
) {
  const { connections, colorOf } = useConnectionStore()

  const connectionOf = (label: string) => connectionByLabel(connections.value, label)

  const labelColor = (label: string) => colorOf(connectionOf(label))

  const connectionFilter = ref<string | null>(null)
  const search = ref("")

  const filterOptions = computed<FilterChip[]>(() => [
    { value: null, label: allLabel },
    ...usedConnectionLabels(entries.value, connections.value).map((label) => {
      const conn = connectionOf(label)
      return { value: label, label: conn ? shortName(connections.value, conn) : label, color: colorOf(conn) }
    }),
  ])

  // A filter whose entries are all gone (deleted, cleared, pruned) stops applying instead of hiding everything
  const activeFilter = computed(() =>
    filterOptions.value.some((o) => o.value === connectionFilter.value) ? connectionFilter.value : null,
  )

  const visibleEntries = computed(() => {
    const term = search.value.trim().toLowerCase()
    return entries.value
      .filter((entry) => activeFilter.value === null || entry.connectionName === activeFilter.value)
      .filter((entry) => !term || searchText(entry).toLowerCase().includes(term))
  })

  return { connectionFilter, activeFilter, filterOptions, search, visibleEntries, labelColor }
}
