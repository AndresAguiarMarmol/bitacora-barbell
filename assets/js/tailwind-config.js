/**
 * Configuración externa de Tailwind CDN + inicialización temprana de tema (sin inline script).
 */
(function () {
  'use strict';

  // Aplicar tema guardado antes del primer pintado para evitar FOUC
  try {
    const saved = localStorage.getItem('theme');
    const prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const resolved = saved === 'light' || saved === 'dark' ? saved : (prefersDark ? 'dark' : 'dark');
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) {
      metaScheme.content = saved === 'light' || saved === 'dark' ? saved : 'light dark';
    }
  } catch (_e) {
    document.documentElement.classList.add('dark');
  }

  if (typeof window.tailwind !== 'undefined') {
    window.tailwind.config = {
      darkMode: 'class',
      theme: {
        extend: {
          fontFamily: {
            sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
            mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
          },
        },
      },
    };
  }
})();
