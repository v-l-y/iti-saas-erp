<script setup lang="ts">
import FormAlert from './FormAlert.vue';
import { t } from '../i18n';
import type { MasterField } from '../views/masterFields';

defineProps<{ title: string; fields: MasterField[]; saving: boolean; error: unknown }>();
const values = defineModel<Record<string, string>>({ required: true });
const emit = defineEmits<{ submit: []; cancel: [] }>();

function setCheck(key: string, event: Event): void {
  values.value = { ...values.value, [key]: (event.target as HTMLInputElement).checked ? '1' : '0' };
}
</script>

<template>
  <div class="card" data-testid="master-form">
    <h2>{{ t(title) }}</h2>
    <FormAlert :error="error" />
    <form class="form-grid" novalidate @submit.prevent="emit('submit')">
      <div v-for="field in fields" :key="field.key" class="field">
        <label :for="`mf-${field.key}`">
          {{ t(field.label) }}<span v-if="field.required"> *</span>
        </label>
        <select
          v-if="field.type === 'select'"
          :id="`mf-${field.key}`"
          v-model="values[field.key]"
          :required="field.required"
          :data-testid="`mf-${field.key}`"
        >
          <option value="">—</option>
          <option v-for="option in field.options" :key="option.value" :value="option.value">
            {{ t(option.label) }}
          </option>
        </select>
        <input
          v-else-if="field.type === 'checkbox'"
          :id="`mf-${field.key}`"
          type="checkbox"
          :checked="values[field.key] === '1'"
          :data-testid="`mf-${field.key}`"
          @change="setCheck(field.key, $event)"
        />
        <input
          v-else
          :id="`mf-${field.key}`"
          v-model="values[field.key]"
          :type="field.type"
          :required="field.required"
          :step="field.step"
          :min="field.min"
          :max="field.max"
          :maxlength="field.maxlength"
          :data-testid="`mf-${field.key}`"
        />
        <p v-if="field.hint" class="hint">{{ t(field.hint) }}</p>
      </div>
      <div class="form-actions field-wide">
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? t('Saving…') : t('Save') }}
        </button>
        <button type="button" class="btn btn-secondary" @click="emit('cancel')">
          {{ t('Cancel') }}
        </button>
      </div>
    </form>
  </div>
</template>
