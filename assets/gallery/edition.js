const editions = JSON.parse(document.getElementById('editions').textContent);
const languageTrigger = document.getElementById('languageSelect');
const languageOptions = document.getElementById('languageOptions');
const languageItems = Array.from(languageOptions.querySelectorAll('[data-locale]'));
let edition = 'en';
function L() { return editions[edition]; }

const archiveIntro = document.getElementById('archiveIntro');
function sizeArchiveIntro() {
  if (!archiveIntro) return;
  if (archiveIntro.scrollWidth > archiveIntro.clientWidth + 1) {
    archiveIntro.tabIndex = 0;
    archiveIntro.setAttribute('role', 'region');
    archiveIntro.setAttribute('aria-labelledby', 'archiveTitle');
  } else {
    for (const name of ['tabindex', 'role', 'aria-labelledby']) archiveIntro.removeAttribute(name);
  }
}
if (archiveIntro) new ResizeObserver(sizeArchiveIntro).observe(archiveIntro);

const playbackLayout = matchMedia('(min-width: 761px)');
const playbackControls = document.querySelector('.console-buttons');
const playbackAnchor = document.getElementById('playbackAnchor');
const playbackSlot = document.getElementById('playbackSlot');

function positionPlaybackControls() {
  const parent = playbackLayout.matches ? playbackSlot : playbackAnchor.parentElement;
  if (playbackControls.parentElement === parent) return;
  const focused = document.activeElement;
  const restoreFocus = playbackControls.contains(focused);
  if (playbackLayout.matches) playbackSlot.append(playbackControls);
  else playbackAnchor.after(playbackControls);
  if (restoreFocus) focused.focus({preventScroll: true});
}

positionPlaybackControls();
playbackLayout.addEventListener('change', positionPlaybackControls);

function showReferences(notes) {
  const list = document.createDocumentFragment();
  for (const note of notes || []) {
    const term = document.createElement('dt');
    term.textContent = note.title;
    const text = document.createElement('dd');
    text.textContent = note.text;
    for (const [index, source] of (note.links || []).entries()) {
      text.append(index ? ' · ' : ' ');
      const link = document.createElement('a');
      link.href = source.url;
      link.rel = 'noopener';
      link.target = '_blank';
      link.textContent = source.label;
      text.append(link);
    }
    list.append(term, text);
  }
  const references = document.getElementById('referenceNotes');
  references.replaceChildren(list);
  references.closest('details').hidden = !references.childElementCount;
}

function showEdition(code) {
  // The parent owns the address while this player is embedded. Initial
  // selection already matches the URL and must not create a history entry.
  if (edition !== code && window.parent === window) {
    const url = new URL(location.href);
    if (url.searchParams.get('lang') !== code) {
      url.searchParams.set('lang', code);
      try { history.replaceState(history.state, '', url); } catch { /* Restricted file URL. */ }
    }
  }
  edition = code;
  const copy = L();
  document.documentElement.lang = code;
  document.title = 'VibeWorld · ' + copy.name;
  document.querySelector('meta[name=description]').content = copy.description;
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = copy[node.dataset.i18n]; });
  document.querySelectorAll('[data-aria]').forEach(node => { node.setAttribute('aria-label', copy[node.dataset.aria]); });
  document.querySelector('.geography').hidden = !copy.region;
  if (archiveIntro) archiveIntro.scrollLeft = 0;
  sizeArchiveIntro();
  for (const option of languageItems) option.setAttribute('aria-checked', String(option.dataset.locale === code));
  const name = languageItems.find(option => option.dataset.locale === code).textContent;
  const current = document.getElementById('languageCurrent');
  current.lang = code;
  current.textContent = name;
  languageTrigger.setAttribute('aria-label', copy.language + ' · ' + name);
  showReferences(copy.notes);
  const elevation = document.getElementById('elevationCredit');
  elevation.hidden = !elevation.firstElementChild.getAttribute('href');
  const credits = document.getElementById('sceneCredits');
  credits.replaceChildren();
  for (const credit of copy.credits || CITY.credits || []) {
    if (!credit.url || !credit.label || credit.url === elevation.firstElementChild.href) continue;
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = credit.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = credit.label;
    row.append(link);
    credits.append(row);
  }
  credits.hidden = !credits.childElementCount;
  syncLiveLanguage();
}

function focusLanguage(item) {
  for (const option of languageItems) option.tabIndex = option === item ? 0 : -1;
  item.focus({preventScroll: true});
}

function openLanguageMenu() {
  languageOptions.hidden = false;
  languageTrigger.setAttribute('aria-expanded', 'true');
  focusLanguage(languageItems.find(option => option.dataset.locale === edition));
}

function closeLanguageMenu(restoreFocus = false) {
  languageTrigger.setAttribute('aria-expanded', 'false');
  languageOptions.hidden = true;
  if (restoreFocus) languageTrigger.focus({preventScroll: true});
}

languageTrigger.addEventListener('click', () => {
  if (languageOptions.hidden) openLanguageMenu();
  else closeLanguageMenu(true);
});
languageOptions.addEventListener('click', event => {
  const item = event.target.closest('[data-locale]');
  if (!item) return;
  if (item.dataset.locale !== edition) showEdition(item.dataset.locale);
  closeLanguageMenu(true);
});
// The walker also captures arrow keys and Escape. Give the focused menu priority.
window.addEventListener('keydown', event => {
  if (event.target === languageTrigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    openLanguageMenu();
    return;
  }
  if (languageOptions.hidden || !languageOptions.contains(event.target)) return;
  event.stopImmediatePropagation();
  if (event.key === 'Tab') {
    closeLanguageMenu(true);
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    closeLanguageMenu(true);
    return;
  }
  const count = languageItems.length;
  const index = languageItems.indexOf(document.activeElement);
  let next;
  switch (event.key) {
    case 'ArrowDown': next = (index + 1) % count; break;
    case 'ArrowUp': next = (index - 1 + count) % count; break;
    case 'Home': next = 0; break;
    case 'End': next = count - 1; break;
    default: return;
  }
  event.preventDefault();
  focusLanguage(languageItems[next]);
}, true);

function dismissOutsideLanguageMenu(event) {
  if (!languageOptions.hidden && !languageTrigger.parentElement.contains(event.target)) closeLanguageMenu();
}
document.addEventListener('pointerdown', dismissOutsideLanguageMenu);
document.addEventListener('click', dismissOutsideLanguageMenu);
document.addEventListener('focusin', dismissOutsideLanguageMenu);
