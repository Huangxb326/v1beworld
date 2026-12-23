function installLanguageMenu(translations, defaultStrings, onChange) {
  const localeNodes = document.querySelectorAll('[data-i18n], [data-aria], [data-title], [data-placeholder]');
  const description = document.querySelector('meta[name="description"]');
  const english = {
    title: document.title.replace('VibeWorld · ', ''),
    description: description.content,
    ...defaultStrings,
  };
  for (const node of localeNodes) {
    const { i18n, aria, title, placeholder } = node.dataset;
    if (i18n) english[i18n] = node.textContent;
    if (aria) english[aria] = node.getAttribute('aria-label');
    if (title) english[title] = node.title;
    if (placeholder) english[placeholder] = node.placeholder;
  }

  const editions = { en: english, ...translations };
  const trigger = document.getElementById('languageSelect');
  const options = document.getElementById('languageOptions');
  const items = Array.from(options.querySelectorAll('[data-locale]'));
  const current = document.getElementById('languageCurrent');
  const storageKey = 'vibeworld-language';
  let edition = 'en';

  function showEdition(code) {
    edition = code;
    const words = editions[code];
    document.documentElement.lang = code;
    document.title = 'VibeWorld · ' + words.title;
    description.content = words.description;
    for (const node of localeNodes) {
      const { i18n, aria, title, placeholder } = node.dataset;
      if (i18n) node.textContent = words[i18n];
      if (aria) node.setAttribute('aria-label', words[aria]);
      if (title) node.title = words[title];
      if (placeholder) node.placeholder = words[placeholder];
    }
    for (const option of items) option.setAttribute('aria-checked', String(option.dataset.locale === code));
    const name = items.find(option => option.dataset.locale === code).textContent;
    current.lang = code;
    current.textContent = name;
    trigger.setAttribute('aria-label', words.language + ' · ' + name);
  }

  function updateLanguageUrl() {
    const url = new URL(location.href);
    if (url.searchParams.get('lang') === edition) return;
    url.searchParams.set('lang', edition);
    try { history.replaceState(history.state, '', url); } catch { /* Restricted file URL. */ }
  }

  function select(code) {
    if (!Object.hasOwn(editions, code)) return;
    const changed = code !== edition;
    if (changed) showEdition(code);
    try { sessionStorage.setItem(storageKey, code); } catch { /* Storage can be disabled. */ }
    updateLanguageUrl();
    if (changed) onChange(code, editions[code]);
  }

  function focusLanguage(item) {
    for (const option of items) option.tabIndex = option === item ? 0 : -1;
    item.focus({ preventScroll: true });
  }

  function openLanguageMenu() {
    options.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    focusLanguage(items.find(option => option.dataset.locale === edition));
  }

  function closeLanguageMenu(restoreFocus = false) {
    trigger.setAttribute('aria-expanded', 'false');
    options.hidden = true;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function restoreLanguage() {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (Object.hasOwn(editions, saved)) {
        if (saved === edition) return true;
        showEdition(saved);
        return true;
      }
    } catch {
      // File URLs can deny storage access.
    }
    return false;
  }

  const requested = new URLSearchParams(location.search).get('lang');
  if (Object.hasOwn(editions, requested)) showEdition(requested);
  else restoreLanguage();
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && restoreLanguage()) {
      updateLanguageUrl();
      onChange(edition, editions[edition]);
    }
  });

  trigger.parentElement.hidden = false;
  trigger.addEventListener('click', () => {
    if (options.hidden) openLanguageMenu();
    else closeLanguageMenu(true);
  });
  options.addEventListener('click', (event) => {
    const item = event.target.closest('[data-locale]');
    if (!item) return;
    select(item.dataset.locale);
    closeLanguageMenu(true);
  });
  trigger.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    openLanguageMenu();
  });
  options.addEventListener('keydown', (event) => {
    const last = items.length - 1;
    const index = items.indexOf(document.activeElement);
    const targets = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + last) % items.length, Home: 0, End: last };
    if (event.key === 'Tab') {
      closeLanguageMenu(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeLanguageMenu(true);
    } else if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      focusLanguage(items[targets[event.key]]);
    }
  });
  for (const event of ['pointerdown', 'focusin']) {
    document.addEventListener(event, ({ target }) => {
      if (!options.hidden && !trigger.parentElement.contains(target)) closeLanguageMenu();
    });
  }

  return {
    get code() { return edition; },
    get words() { return editions[edition]; },
    select,
  };
}

// Match repository links to the current project when it is hosted on a GitHub Pages fork.
const pagesOwner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1];
const project = location.pathname.split('/')[1];
if (pagesOwner && project?.toLowerCase() === 'v1beworld') {
  const url = 'https://github.com/' + pagesOwner + '/' + project;
  for (const link of document.querySelectorAll('[data-github-repository]')) link.href = url;
}
