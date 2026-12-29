<script setup lang="ts">
import Button from "../Button.vue"
import FormInput from "../FormInput.vue"
import Switch from "../Switch.vue"
import type { Connection } from "../../types"

export type FormStatus =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; message: string }
  | { kind: "error"; message: string }

const formData = defineModel<Omit<Connection, "id">>({ required: true })

defineProps<{ status: FormStatus }>()

defineEmits<{
  submit: []
  test: []
  close: []
}>()
</script>

<template>
  <aside
    aria-label="New connection"
    w="[340px]"
    shrink-0
    h-full
    overflow-y-auto
    border-l
    border-pf-line
    bg-pf-surface
    p="[24px]"
    flex
    flex-col
    gap="[16px]"
  >
    <div flex items-center>
      <div flex-1>
        <div text-pf-title text="subtitle" font-semibold>New connection</div>
        <div mt="[4px]" text-pf-muted text="compact">Passwords are stored encrypted on this machine.</div>
      </div>
      <Button variant="ghost" size="28" icon="i-lucide-x" aria-label="Close" title="Close" @click="$emit('close')" />
    </div>

    <form contents @submit.prevent="$emit('submit')">
      <div grid grid-cols-2 gap="[12px]">
        <FormInput v-model="formData.name" label="Name" placeholder="Production" />
        <FormInput v-model="formData.group" label="Group" placeholder="Optional" />
      </div>
      <div grid class="grid-cols-[minmax(0,3fr)_minmax(0,1fr)]" gap="[12px]">
        <FormInput v-model="formData.host" label="Host" placeholder="localhost" />
        <FormInput v-model="formData.port" label="Port" type="number" placeholder="5432" />
      </div>
      <FormInput v-model="formData.database" label="Database" placeholder="postgres" />
      <div grid grid-cols-2 gap="[12px]">
        <FormInput v-model="formData.username" label="Username" placeholder="postgres" />
        <FormInput v-model="formData.password" label="Password" type="password" />
      </div>

      <div p="[12px]" border border-pf-line rounded="[8px]" bg-pf-bg>
        <label flex items-center gap="[10px]" text-pf-strong cursor-pointer>
          <Switch v-model="formData.ssl" />
          Require TLS
        </label>
        <div mt="[6px]" pl="[46px]" text-pf-muted text="small" leading="[1.5]">
          Fails instead of falling back to plain text. Without it, TLS is still preferred when the server offers it.
        </div>
      </div>

      <div flex-1></div>

      <div
        v-if="status.kind === 'ok' || status.kind === 'error'"
        role="status"
        flex
        items-start
        gap="[8px]"
        px="[12px]"
        py="[10px]"
        rounded="[7px]"
        text="compact"
        :class="status.kind === 'ok' ? 'bg-pf-accent-bright/8 text-pf-accent-soft' : 'bg-danger-400/8 text-danger-300'"
      >
        <span
          :class="status.kind === 'ok' ? 'i-lucide-check' : 'i-lucide-circle-alert'"
          w="[14px]"
          h="[14px]"
          shrink-0
          mt="[1px]"
        ></span>
        <span min-w-0 break-words>{{ status.message }}</span>
      </div>

      <div flex gap="[8px]">
        <Button
          class="text-body"
          variant="outline"
          :icon="status.kind === 'testing' ? 'i-lucide-loader-circle animate-spin' : undefined"
          flex-1
          justify-center
          :disabled="status.kind === 'testing'"
          @click="$emit('test')"
        >
          Test connection
        </Button>
        <Button class="text-body" variant="solid" type="submit" flex-1 justify-center>Save</Button>
      </div>
    </form>
  </aside>
</template>
