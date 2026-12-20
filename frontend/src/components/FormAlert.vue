<script setup lang="ts">
import { computed } from 'vue';
import { describeError } from '../api/errors';

const props = defineProps<{ error: unknown }>();
const described = computed(() => (props.error ? describeError(props.error) : null));
</script>

<template>
  <div v-if="described" class="alert alert-error" role="alert" data-testid="form-error">
    <p class="alert-message">{{ described.message }}</p>
    <p v-if="described.technical" class="alert-technical">{{ described.technical }}</p>
  </div>
</template>
