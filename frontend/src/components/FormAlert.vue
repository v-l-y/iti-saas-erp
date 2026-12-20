<script setup lang="ts">
import { computed } from 'vue';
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
  <div v-if="described" class="alert alert-error" role="alert" data-testid="form-error">
    <p class="alert-message">{{ message }}</p>
    <p v-if="described.technical" class="alert-technical">{{ described.technical }}</p>
  </div>
</template>
