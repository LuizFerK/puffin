<script setup lang="ts">
const model = defineModel<boolean>({ required: true })
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="model"
    class="switch"
    :class="{ 'switch-on': model }"
    @click="model = !model"
  >
    <span class="switch-thumb"></span>
  </button>
</template>

<style scoped>
.switch {
  width: 36px;
  height: 20px;
  border: none;
  border-radius: 10px;
  background: rgb(var(--pf-edge));
  cursor: pointer;
  position: relative;
  transition: background 0.15s ease;
  flex-shrink: 0;
  padding: 0;
}

.switch:hover {
  background: rgb(var(--pf-edge));
}

.switch:focus-visible {
  outline: 2px solid rgb(var(--pf-accent-bright) / 0.6);
  outline-offset: 2px;
}

.switch-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: rgb(var(--pf-muted));
  transition:
    left 0.15s ease,
    background 0.15s ease;
}

.switch-on,
.switch-on:hover {
  background: rgb(var(--pf-accent));
}

.switch-on .switch-thumb {
  left: 19px;
  background: rgb(var(--pf-ink));
}
</style>
