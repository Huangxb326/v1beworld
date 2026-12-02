const localeNodes = document.querySelectorAll('[data-i18n], [data-aria], [data-title]');
const description = document.querySelector('meta[name="description"]');
const english = {
  title: document.title.replace('VibeWorld · ', ''),
  description: description.content,
  copied: 'Prompt copied',
  selected: 'Prompt selected. Copy it manually.',
  previewLoading: 'Loading interactive world…',
  previewUnavailable: 'Open the full world to explore.',
};

for (const node of localeNodes) {
  const { i18n, aria, title } = node.dataset;
  if (i18n) english[i18n] = node.textContent;
  if (aria) english[aria] = node.getAttribute('aria-label');
  if (title) english[title] = node.title;
}

const editions = { en: english, ...translations };
let edition = 'en';
const languageTrigger = document.getElementById('languageSelect');
const languageOptions = document.getElementById('languageOptions');
const languageItems = Array.from(languageOptions.querySelectorAll('[data-locale]'));
const languageCurrent = document.getElementById('languageCurrent');
const copyStatus = document.getElementById('copy-status');
const scene = document.getElementById('feature-scene');
const scenePoster = document.getElementById('scene-poster');
const sceneStatus = document.getElementById('scene-status');
const interactionOrigin = location.protocol === 'file:' ? 'null' : location.origin;
let sceneMessage = 'previewLoading';

function showEdition(code) {
  edition = code;
  const words = editions[code];
  document.documentElement.lang = code;
  document.title = 'VibeWorld · ' + words.title;
  description.content = words.description;
  for (const node of localeNodes) {
    const { i18n, aria, title } = node.dataset;
    if (i18n) node.textContent = words[i18n];
    if (aria) node.setAttribute('aria-label', words[aria]);
    if (title) node.title = words[title];
  }
  for (const option of languageItems) option.setAttribute('aria-checked', String(option.dataset.locale === code));
  const name = languageItems.find(option => option.dataset.locale === code).textContent;
  languageCurrent.lang = code;
  languageCurrent.textContent = name;
  languageTrigger.setAttribute('aria-label', words.language + ' · ' + name);
  copyStatus.textContent = '';
  sceneStatus.textContent = words[sceneMessage];
  syncSceneLanguage();
}

function focusLanguage(item) {
  for (const option of languageItems) option.tabIndex = option === item ? 0 : -1;
  item.focus({ preventScroll: true });
}

function openLanguageMenu() {
  languageOptions.hidden = false;
  languageTrigger.setAttribute('aria-expanded', 'true');
  focusLanguage(languageItems.find(option => option.dataset.locale === edition));
}

function closeLanguageMenu(restoreFocus = false) {
  languageOptions.hidden = true;
  languageTrigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) languageTrigger.focus({ preventScroll: true });
}

languageTrigger.parentElement.hidden = false;
languageTrigger.addEventListener('click', () => {
  if (languageOptions.hidden) openLanguageMenu();
  else closeLanguageMenu(true);
});
languageOptions.addEventListener('click', (event) => {
  const item = event.target.closest('[data-locale]');
  if (!item) return;
  if (item.dataset.locale !== edition) showEdition(item.dataset.locale);
  closeLanguageMenu(true);
});
languageTrigger.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openLanguageMenu();
});
languageOptions.addEventListener('keydown', (event) => {
  const last = languageItems.length - 1;
  const index = languageItems.indexOf(document.activeElement);
  const targets = { ArrowDown: (index + 1) % languageItems.length, ArrowUp: (index + last) % languageItems.length, Home: 0, End: last };
  if (event.key === 'Tab') {
    closeLanguageMenu(true);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeLanguageMenu(true);
  } else if (Object.hasOwn(targets, event.key)) {
    event.preventDefault();
    focusLanguage(languageItems[targets[event.key]]);
  }
});
for (const event of ['pointerdown', 'focusin']) {
  document.addEventListener(event, ({ target }) => {
    if (!languageOptions.hidden && !languageTrigger.parentElement.contains(target)) closeLanguageMenu();
  });
}

function syncSceneLanguage() {
  scene.contentWindow?.postMessage({ type: 'v1beworld-language', locale: edition }, interactionOrigin === 'null' ? '*' : interactionOrigin);
}

sceneStatus.hidden = false;
sceneStatus.textContent = english[sceneMessage];
const previewTimeout = setTimeout(() => {
  sceneMessage = 'previewUnavailable';
  sceneStatus.textContent = editions[edition][sceneMessage];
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
    copyStatus.textContent = editions[edition].copied;
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(prompt);
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand('copy')) {
      selection.removeAllRanges();
      copyStatus.textContent = editions[edition].copied;
    } else {
      copyStatus.textContent = editions[edition].selected;
    }
  }
});

// GitHub Pages project URLs expose the owner and repository without a local guess.
const pagesOwner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1];
const project = location.pathname.split('/')[1];
if (pagesOwner && project?.toLowerCase() === 'v1beworld') {
  const github = document.getElementById('github');
  github.href = 'https://github.com/' + pagesOwner + '/' + project;
  github.hidden = false;
  document.getElementById('github-pending').hidden = true;
}
