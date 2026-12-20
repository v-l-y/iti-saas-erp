import { config } from '@vue/test-utils';
import { t } from '../src/i18n';

// Components call the global t() in templates, as in the real app (main.ts).
config.global.mocks = { ...config.global.mocks, t };
