<script setup lang="ts">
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
    border-l-solid
    border-pf-line
    bg-pf-surface
    p="[24px]"
    flex
    flex-col
    gap="[16px]"
  >
    <div flex items-center>
      <div flex-1>
        <div text-pf-title text="[15px]" font-semibold>New connection</div>
        <div mt="[4px]" text-pf-muted text="[11.5px]">Passwords are stored encrypted on this machine.</div>
      </div>
      <button
        type="button"
        aria-label="Close"
        title="Close"
        w="[28px]"
        h="[28px]"
        grid
        place-items-center
        border-none
        rounded="[6px]"
        bg-transparent
        text-pf-muted
        cursor-pointer
        hover:bg-pf-hover
        hover:text-pf-text
        @click="$emit('close')"
      >
        <span i-lucide-x w="[15px]" h="[15px]"></span>
      </button>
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

      <div p="[12px]" border border-solid border-pf-line rounded="[8px]" bg-pf-bg>
        <label flex items-center gap="[10px]" text-pf-strong cursor-pointer>
          <Switch v-model="formData.ssl" />
          Require TLS
        </label>
        <div mt="[6px]" pl="[46px]" text-pf-muted text="[11px]" leading="[1.5]">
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
        text="[11.5px]"
        :class="
          status.kind === 'ok'
            ? 'bg-pf-accent-bright/8 text-pf-accent-soft'
            : 'bg-[rgba(248,113,113,0.08)] text-[#FCA5A5]'
        "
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
        <button
          type="button"
          flex-1
          flex
          items-center
          justify-center
          gap="[7px]"
          h="[36px]"
          border
          border-solid
          border-pf-edge
          rounded="[7px]"
          bg-transparent
          text-pf-text
          text="[12.5px]"
          cursor-pointer
          hover:bg-pf-hover
          disabled:opacity-50
          disabled:cursor-default
          :disabled="status.kind === 'testing'"
          @click="$emit('test')"
        >
          <span v-if="status.kind === 'testing'" i-lucide-loader-circle animate-spin w="[14px]" h="[14px]"></span>
          Test connection
        </button>
        <button
          type="submit"
          flex-1
          h="[36px]"
          border-none
          rounded="[7px]"
          bg="emerald-500/10 hover:emerald-500/20"
          text-emerald-400
          text="[12.5px]"
          font-medium
          cursor-pointer
        >
          Save
        </button>
      </div>
    </form>
  </aside>
</template>
