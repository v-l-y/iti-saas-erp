<script setup lang="ts">
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import FormAlert from './FormAlert.vue';
import { t } from '../i18n';
import type { MasterField } from '../views/masterFields';

defineProps<{ title: string; fields: MasterField[]; saving: boolean; error: unknown }>();
const values = defineModel<Record<string, string>>({ required: true });
const emit = defineEmits<{ submit: []; cancel: []; file: [key: string, file: File | null] }>();

function setCheck(key: string, on: boolean): void {
  values.value = { ...values.value, [key]: on ? '1' : '0' };
}
</script>

<template>
  <Card data-testid="master-form">
    <template #title>{{ t(title) }}</template>
    <template #content>
      <div class="flex flex-column gap-3">
        <FormAlert :error="error" />
        <form class="grid formgrid" novalidate @submit.prevent="emit('submit')">
          <div v-for="field in fields" :key="field.key" class="field col-12 md:col-6">
            <label :for="`mf-${field.key}`">
              {{ t(field.label) }}<span v-if="field.required"> *</span>
            </label>
            <Select
              v-if="field.type === 'select'"
              v-model="values[field.key]"
              :input-id="`mf-${field.key}`"
              :data-testid="`mf-${field.key}`"
              :options="field.options"
              option-label="label"
              option-value="value"
              :placeholder="'—'"
            />
            <Checkbox
              v-else-if="field.type === 'checkbox'"
              :input-id="`mf-${field.key}`"
              :data-testid="`mf-${field.key}`"
              :model-value="values[field.key] === '1'"
              binary
              @update:model-value="setCheck(field.key, $event === true)"
            />
            <input
              v-else-if="field.type === 'file'"
              :id="`mf-${field.key}`"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              class="block"
              @change="emit('file', field.key, ($event.target as HTMLInputElement).files?.[0] ?? null)"
            />
            <InputText
              v-else
              :id="`mf-${field.key}`"
              v-model="values[field.key]"
              :type="field.type"
              :step="field.step"
              :min="field.min"
              :max="field.max"
              :maxlength="field.maxlength"
              :data-testid="`mf-${field.key}`"
              fluid
            />
            <small v-if="field.hint">{{ t(field.hint) }}</small>
          </div>
          <div class="col-12 flex flex-wrap gap-2">
            <Button type="submit" :label="saving ? t('Saving…') : t('Save')" :disabled="saving" />
            <Button
              type="button"
              severity="secondary"
              :label="t('Cancel')"
              @click="emit('cancel')"
            />
          </div>
        </form>
      </div>
    </template>
  </Card>
</template>
