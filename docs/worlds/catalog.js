const catalogTranslations = {
  'zh-Hans': {
    title: '场景目录',
    description: '按地点、地区和场景类型浏览 100 个可互动的微缩世界。',
    skip: '跳到主要内容',
    navigation: '主页导航',
    worldsNav: '场景',
    useNav: '使用 Skill',
    contactNav: '联系',
    language: '语言',
    catalogHeading: '场景目录',
    catalogIntro: '探索 100 个微缩世界，从坡地街巷和港口到梯田与冰川。',
    catalogSearch: '查找场景',
    searchLabel: '搜索场景',
    searchPlaceholder: '试试布达佩斯或 044',
    regionLabel: '地区',
    regionAll: '所有地区',
    regionAsiaPacific: '亚太地区',
    regionEurope: '欧洲',
    regionAfrica: '非洲',
    regionWestCentralAsia: '西亚与中亚',
    regionAmericas: '美洲',
    typeLabel: '场景类型',
    typeAll: '所有类型',
    typeStreet: '街区',
    typeLandscape: '自然景观',
    reset: '重置筛选',
    empty: '没有符合条件的场景。试试其他地点，或重置筛选。',
    catalogList: '场景列表',
    count: '显示 {count} / {total} 个场景',
    metre: '米',
    email: '邮箱',
    github: 'GitHub 项目仓库',
    references: '参考来源',
    mapData: '地图数据',
  },
  'zh-Hant': {
    title: '場景目錄',
    description: '按地點、地區和場景類型瀏覽 100 個可互動的微縮世界。',
    skip: '跳至主要內容',
    navigation: '首頁導覽',
    worldsNav: '場景',
    useNav: '使用 Skill',
    contactNav: '聯絡',
    language: '語言',
    catalogHeading: '場景目錄',
    catalogIntro: '探索 100 個微縮世界，從坡地街巷和港口到梯田與冰川。',
    catalogSearch: '尋找場景',
    searchLabel: '搜尋場景',
    searchPlaceholder: '試試布達佩斯或 044',
    regionLabel: '地區',
    regionAll: '所有地區',
    regionAsiaPacific: '亞太地區',
    regionEurope: '歐洲',
    regionAfrica: '非洲',
    regionWestCentralAsia: '西亞與中亞',
    regionAmericas: '美洲',
    typeLabel: '場景類型',
    typeAll: '所有類型',
    typeStreet: '街區',
    typeLandscape: '自然景觀',
    reset: '重設篩選',
    empty: '沒有符合條件的場景。試試其他地點，或重設篩選。',
    catalogList: '場景清單',
    count: '顯示 {count} / {total} 個場景',
    metre: '公尺',
    email: '電子郵件',
    github: 'GitHub 專案儲存庫',
    references: '參考來源',
    mapData: '地圖資料',
  },
};

const defaultCatalogStrings = {
  count: 'Showing {count} of {total} worlds',
  metre: 'm',
};

const worldList = document.getElementById('catalog-worlds');
const catalogFilters = document.getElementById('catalog-filters');
const searchInput = document.getElementById('catalog-search');
const regionFilter = document.getElementById('catalog-region');
const typeFilter = document.getElementById('catalog-type');
const catalogCount = document.getElementById('catalog-count');
const catalogEmpty = document.getElementById('catalog-empty');

function searchKey(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const entries = CATALOG_WORLDS.map((world) => {
  const row = document.createElement('li');
  row.className = 'catalog-world';

  const link = document.createElement('a');
  link.className = 'catalog-entry';
  link.setAttribute('aria-labelledby', 'world-title-' + world.id);

  const image = document.createElement('img');
  image.className = 'catalog-thumbnail';
  image.width = 640;
  image.height = 400;
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = '../media/worlds/' + world.id + '.webp';

  const record = document.createElement('div');
  record.className = 'catalog-record';
  const metadata = document.createElement('p');
  metadata.className = 'catalog-meta';
  const title = document.createElement('h2');
  title.id = 'world-title-' + world.id;
  const description = document.createElement('p');
  description.className = 'catalog-description';
  record.append(metadata, title, description);
  link.append(image, record);
  row.append(link);

  const names = [world.id, ...['en', 'zh-Hans', 'zh-Hant'].flatMap((code) => {
    const { name, place } = world[code];
    return [name, place];
  })];
  return { world, row, link, metadata, title, description, search: searchKey(names.join(' ')) };
});

worldList.append(...entries.map((entry) => entry.row));

function updateResults(words) {
  const query = searchKey(searchInput.value);
  const terms = query ? query.split(' ') : [];
  const isId = /^\d{1,3}$/.test(query);
  const region = regionFilter.value;
  const type = typeFilter.value;
  let count = 0;
  for (const { world, row, search } of entries) {
    const matchesSearch = isId ? Number(query) === Number(world.id) : terms.every((term) => search.includes(term));
    row.hidden = !matchesSearch || (region !== '' && region !== world.region) || (type !== '' && type !== world.kind);
    if (!row.hidden) count++;
  }
  catalogCount.textContent = words.count.replace('{count}', count).replace('{total}', entries.length);
  catalogEmpty.hidden = count !== 0;
}

function applyCatalogLanguage(code, words) {
  for (const { world, link, metadata, title, description } of entries) {
    link.href = world.file + '?lang=' + code;
    const localized = world[code];
    metadata.textContent = world.id + ' · ' + localized.place + ' · ' + world.size + ' × ' + world.size + ' ' + words.metre;
    title.textContent = localized.name;
    description.textContent = localized.description;
  }
  updateResults(words);
}

const catalogLanguage = installLanguageMenu(catalogTranslations, defaultCatalogStrings, applyCatalogLanguage);
applyCatalogLanguage(catalogLanguage.code, catalogLanguage.words);
catalogFilters.hidden = false;

catalogFilters.addEventListener('submit', (event) => event.preventDefault());
catalogFilters.addEventListener('input', () => updateResults(catalogLanguage.words));
catalogFilters.addEventListener('reset', () => requestAnimationFrame(() => updateResults(catalogLanguage.words)));
