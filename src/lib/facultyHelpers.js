export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function applyTheme() {
  if (typeof document === 'undefined') return 'dark';
  let theme = 'dark';
  try {
    theme = localStorage.getItem('webtcinema.theme') === 'light' ? 'light' : 'dark';
  } catch {
    theme = 'dark';
  }
  document.documentElement.setAttribute('data-theme', theme);
  return theme;
}

export function toggleThemeSafe() {
  const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const next = cur === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('webtcinema.theme', next);
    localStorage.setItem('webtcinema.themeDirty', '1');
  } catch {
    // Ignore
  }
  return next;
}
