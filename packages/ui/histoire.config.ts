import { HstVue } from '@histoire/plugin-vue';
import { defineConfig } from 'histoire';

// Visual review of packages/ui (ADR-0015): every story in light/dark and EN/FR.
export default defineConfig({
  plugins: [HstVue()],
  setupFile: 'histoire.setup.ts',
  storyMatch: ['src/**/*.story.vue'],
  outDir: 'dist-stories',
  theme: { title: 'AREA UI' },
  backgroundPresets: [
    {
      label: 'Surface',
      color: 'var(--md-sys-color-surface)',
      contrastColor: 'var(--md-sys-color-on-surface)',
    },
  ],
  autoApplyContrastColor: true,
});
