<script setup lang="ts">
import { locale, toggleLocale } from '../i18n';

function onToggle(): void {
  toggleLocale();
}
</script>

<template>
  <button
    type="button"
    class="btn btn-secondary btn-small lang-toggle"
    data-testid="language-toggle"
    :aria-label="locale === 'en' ? 'Switch to Hindi' : 'Switch to English'"
    @click="onToggle"
  >
    {{ locale === 'en' ? 'हिंदी' : 'English' }}
  </button>
</template>
