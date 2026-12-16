import { defineConfig } from 'vitepress';
import { withMermaid } from 'vitepress-plugin-mermaid';
import { readAdrs } from './adr.ts';

const base = '/area/';

export default withMermaid(
  defineConfig({
    title: 'AREA Developer Docs',
    description: 'Architecture decisions and technical documentation for the AREA project.',
    lang: 'en',
    base,
    srcDir: 'src',
    cleanUrls: true,
    lastUpdated: true,
    // Dead internal links fail the build (VitePress default); never opt out.
    ignoreDeadLinks: false,
    head: [['link', { rel: 'icon', href: `${base}favicon.svg` }]],
    themeConfig: {
      logo: '/favicon.svg',
      search: { provider: 'local' },
      nav: [
        { text: 'Requirements', link: '/requirements' },
        { text: 'MVP scope', link: '/mvp' },
        { text: 'Deployment', link: '/deployment' },
        { text: 'API errors', link: '/api-errors' },
        { text: 'Project management', link: '/project-management/' },
        { text: 'ADRs', link: '/adr/' },
      ],
      sidebar: [
        { text: 'Requirements', link: '/requirements' },
        { text: 'MVP scope', link: '/mvp' },
        { text: 'Deployment', link: '/deployment' },
        { text: 'Android Google sign-in', link: '/mobile-google-signin' },
        { text: 'API errors', link: '/api-errors' },
        { text: 'Workflow Builder', link: '/builder' },
        { text: 'Run history and re-run', link: '/run-history' },
        { text: 'Accessibility report', link: '/accessibility' },
        {
          text: 'Connectors',
          items: [
            { text: 'Discord', link: '/connectors/discord' },
            { text: 'GitHub', link: '/connectors/github' },
            { text: 'Gmail', link: '/connectors/gmail' },
          ],
        },
        {
          text: 'Reference',
          items: [{ text: 'about.json and manifests', link: '/reference/about-json' }],
        },
        {
          text: 'Project management',
          link: '/project-management/',
          items: [
            { text: 'Issues and board', link: '/project-management/issues' },
            { text: 'Milestones', link: '/project-management/milestones' },
            { text: 'Commits', link: '/project-management/commits' },
            { text: 'Pull requests', link: '/project-management/pull-requests' },
            { text: 'Repository rules', link: '/project-management/repository-rules' },
            { text: 'Continuous integration', link: '/project-management/ci' },
            { text: 'Rituals', link: '/project-management/rituals' },
          ],
        },
        {
          text: 'Architecture decisions',
          link: '/adr/',
          items: readAdrs().map((a) => ({ text: `${a.number} ${a.title}`, link: a.url })),
        },
      ],
      socialLinks: [{ icon: 'github', link: 'https://github.com/Matt4401/area' }],
      editLink: {
        pattern: 'https://github.com/Matt4401/area/edit/main/apps/docs/src/:path',
      },
    },
    markdown: {
      // Docs talk about `{{ key }}` templating: never let Vue interpolate inline code.
      config(md) {
        const fallback = md.renderer.rules.code_inline!;
        md.renderer.rules.code_inline = (tokens, idx, opts, env, self) =>
          fallback(tokens, idx, opts, env, self).replace(/^<code/, '<code v-pre');
      },
    },
    // pnpm + mermaid: dev-mode pre-bundling needs elkjs (CJS) listed explicitly.
    vite: { optimizeDeps: { include: ['elkjs/lib/elk.bundled.js'] } },
    mermaid: {},
  }),
);
