<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import { t } from '../i18n';

/** Shown under a list the API sends in pages: which rows these are, of how many, and the way to the others. */
const props = defineProps<{ offset: number; count: number; total: number; pageSize: number; disabled?: boolean }>();
const emit = defineEmits<{ go: [offset: number] }>();

const hasPages = computed(() => props.offset > 0 || props.offset + props.count < props.total);
</script>

<template>
  <div class="flex flex-wrap align-items-center gap-2" data-testid="list-pager">
    <span class="text-sm">{{ t('{from}–{to} of {total}', { from: offset + 1, to: offset + count, total }) }}</span>
    <template v-if="hasPages">
      <Button type="button" size="small" severity="secondary" :label="t('Previous')" :disabled="disabled || offset === 0" @click="emit('go', Math.max(0, offset - pageSize))" />
      <Button type="button" size="small" severity="secondary" :label="t('Next')" :disabled="disabled || offset + count >= total" @click="emit('go', offset + pageSize)" />
    </template>
  </div>
</template>
