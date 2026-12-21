import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const page = (name) => fileURLToPath(new URL(`./${name}.html`, import.meta.url));

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        index: page('index'),
        'html-play': page('html-play'),
        'css-play': page('css-play'),
        forms: page('forms'),
        javascript: page('javascript'),
        'js-popups': page('js-popups'),
        'js-events': page('js-events'),
        'js-dom': page('js-dom'),
        'js-core': page('js-core'),
        'js-browser': page('js-browser'),
        reference: page('reference'),
        'auth-callback': page('auth-callback'),
        'faculty-index': page('faculty/index'),
        'faculty-students': page('faculty/students'),
        'faculty-tasks': page('faculty/tasks'),
        'faculty-reports': page('faculty/reports'),
        'faculty-roster': page('faculty/roster'),
        'faculty-settings': page('faculty/settings')
      }
    }
  },
  test: { environment: 'jsdom' }
});
