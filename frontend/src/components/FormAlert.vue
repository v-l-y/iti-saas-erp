<script setup lang="ts">
import { computed } from 'vue';
import Message from 'primevue/message';
import { CODE_MESSAGES, describeError } from '../api/errors';
import { locale, t } from '../i18n';
import { hi } from '../locales/hi';

const props = defineProps<{ error: unknown }>();
const described = computed(() => (props.error ? describeError(props.error) : null));

/**
 * Show the message in the chosen language. Server messages are English; in Hindi, a message
 * without a translation falls back to the translated generic text for its error code.
 */
const message = computed(() => {
  const d = described.value;
  if (!d) return '';
  if (locale.value !== 'hi' || d.message in hi) return t(d.message);
  const generic = d.code ? CODE_MESSAGES[d.code] : undefined;
  return generic && generic in hi ? `${t(generic)} (${d.message})` : d.message;
});
</script>

<template>
  <Message v-if="described" severity="error" :closable="false" role="alert" data-testid="form-error">
    <span class="font-semibold">{{ message }}</span>
    <div v-if="described.technical" class="text-sm mt-1">{{ described.technical }}</div>
  </Message>
</template>
