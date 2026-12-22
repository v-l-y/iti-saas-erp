<script setup lang="ts">
import Button from 'primevue/button';
import { locale, t, toggleLocale } from '../i18n';

function onToggle(): void {
  toggleLocale();
}
</script>

<template>
  <Button
    size="small"
    severity="secondary"
    data-testid="language-toggle"
    :aria-label="locale === 'en' ? t('Switch to Hindi') : t('Switch to English')"
    :label="locale === 'en' ? 'हिंदी' : 'English'"
    @click="onToggle"
  />
</template>
