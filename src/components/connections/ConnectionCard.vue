<script setup lang="ts">
import { plural } from "../../helpers/stringHelpers"
import Button from "../Button.vue"
import type { Connection } from "../../types"

defineProps<{
  connection: Connection
  isDefault: boolean
  color: string
  openTabs: number
}>()

defineEmits<{
  select: []
  open: []
  menu: [event: MouseEvent]
}>()
</script>

<template>
  <div
    role="button"
    tabindex="0"
    p="[14px]"
    rounded="[10px]"
    border
    cursor-pointer
    outline-none
    transition-colors
    focus-visible:border-pf-accent
    :title="
      isDefault
        ? 'Default connection for new console tabs'
        : 'Make this the default connection for new console tabs. Open tabs keep their own connection.'
    "
    :class="
      isDefault
        ? 'border-pf-accent-bright/40 bg-pf-accent-bright/4'
        : 'border-pf-line bg-pf-surface hover:border-pf-edge'
    "
    @click="$emit('select')"
    @keydown.enter.self="$emit('select')"
    @contextmenu.prevent="$emit('menu', $event)"
  >
    <div flex items-start gap="[12px]">
      <span
        w="[36px]"
        h="[36px]"
        shrink-0
        grid
        place-items-center
        rounded="[8px]"
        :style="{ color, background: color + '1f' }"
      >
        <span i-lucide-server w="[17px]" h="[17px]"></span>
      </span>
      <div flex-1 min-w-0>
        <div flex items-center gap="[8px]" min-w-0>
          <span text-pf-title font-semibold truncate>{{ connection.name }}</span>
          <span
            v-if="isDefault"
            shrink-0
            px="[6px]"
            rounded="[4px]"
            class="bg-pf-accent-bright/12"
            text="[rgb(var(--pf-accent-soft))] caption"
            >default</span
          >
        </div>
        <div
          mt="[4px]"
          text-pf-muted
          text="compact"
          truncate
          :title="`${connection.host}:${connection.port}/${connection.database}`"
        >
          {{ connection.host }}:{{ connection.port }}/{{ connection.database }}
        </div>
      </div>
      <Button
        variant="ghost"
        size="26"
        icon="i-lucide-ellipsis"
        aria-label="More actions"
        title="More actions"
        @click.stop="$emit('menu', $event)"
      />
    </div>

    <div flex items-center gap="[8px]" mt="[14px]" pt="[12px]" border-t border-pf-line text="small">
      <span
        v-if="connection.ssl"
        shrink-0
        px="[6px]"
        py="[1px]"
        rounded="[4px]"
        class="bg-pf-accent-bright/10"
        text="[rgb(var(--pf-accent-soft))]"
        title="Fails instead of connecting without TLS (certificate not verified)"
        >TLS required</span
      >
      <span
        v-else
        shrink-0
        px="[6px]"
        py="[1px]"
        rounded="[4px]"
        bg-pf-hover
        text-pf-muted
        title="Uses TLS when the server offers it, plain text otherwise"
        >TLS preferred</span
      >
      <span v-if="connection.username" text-pf-label truncate>{{ connection.username }}</span>
      <div flex-1></div>
      <span v-if="openTabs" shrink-0 text-pf-muted>{{ plural(openTabs, "tab") }} open</span>
      <Button
        class="text-small"
        variant="outline"
        size="24"
        icon="i-lucide-terminal"
        title="Open a console tab on this connection"
        @click.stop="$emit('open')"
      >
        Open
      </Button>
    </div>
  </div>
</template>
