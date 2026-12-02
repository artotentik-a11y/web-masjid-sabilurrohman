import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: 'https://masjidsabilurrohman.or.id',
  output: 'server',
  adapter: vercel(),
});
