const copyStatus = document.getElementById('copy-status');
const scene = document.getElementById('feature-scene');
const scenePoster = document.getElementById('scene-poster');
const sceneStatus = document.getElementById('scene-status');
const interactionOrigin = location.protocol === 'file:' ? 'null' : location.origin;
let sceneMessage = 'previewLoading';

const language = installLanguageMenu(translations, {
  copied: 'Prompt copied',
  selected: 'Prompt selected. Copy it manually.',
  previewLoading: 'Loading interactive world…',
  previewUnavailable: 'Open the full world to explore.',
}, (code, words) => {
  copyStatus.textContent = '';
  sceneStatus.textContent = words[sceneMessage];
  syncSceneLanguage();
});

function syncSceneLanguage() {
  scene.contentWindow?.postMessage({ type: 'v1beworld-language', locale: language.code }, interactionOrigin === 'null' ? '*' : interactionOrigin);
}

sceneStatus.hidden = false;
sceneStatus.textContent = language.words[sceneMessage];
const previewTimeout = setTimeout(() => {
  sceneMessage = 'previewUnavailable';
  sceneStatus.textContent = language.words[sceneMessage];
}, 18000);
window.addEventListener('message', (event) => {
  if (event.source !== scene.contentWindow || event.origin !== interactionOrigin || event.data?.type !== 'v1beworld-preview-ready') return;
  clearTimeout(previewTimeout);
  scenePoster.hidden = true;
  scene.inert = false;
  syncSceneLanguage();
});
// Keep the iframe laid out while it renders, and keep its controls out of the tab order until then.
scene.inert = true;
scene.src = scene.dataset.src;
scene.hidden = false;

const filters = document.getElementById('filters');
const cards = document.querySelectorAll('.world');
filters.hidden = false;
filters.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-filter]');
  if (!button) return;
  for (const option of filters.querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
  for (const card of cards) {
    card.hidden = button.dataset.filter !== 'all' && button.dataset.filter !== card.dataset.kind;
  }
});

const copy = document.getElementById('copy');
const prompt = document.getElementById('prompt-text');
copy.hidden = false;
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent.trim());
    copyStatus.textContent = language.words.copied;
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(prompt);
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand('copy')) {
      selection.removeAllRanges();
      copyStatus.textContent = language.words.copied;
    } else {
      copyStatus.textContent = language.words.selected;
    }
  }
});
