import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => JSON.parse(readFileSync(new URL('../' + file + '.json', import.meta.url), 'utf8'));
const site = read('site-config');
const origin = site.site.seo.canonicalOrigin;
const pages = site.routes.filter(route => route.pageId !== site.notFoundPageId);

test('All routes inherit URL-only language selection without a page override', () => {
  const shared = read('variables');
  assert.equal(shared.pageId, 'allPages');
  assert.equal(shared.variables.urlLanguageOnly, true);
  assert.equal(site.site.i18n.defaultLanguage, 'es');
  assert.deepEqual(site.site.i18n.supportedLanguages.map(({code}) => code), ['es', 'en', 'zh']);
  for (const {pageId, path} of site.routes) {
    const page = read(pageId + '/variables');
    assert.equal(Object.hasOwn(page.variables, 'urlLanguageOnly'), false, path);
  }
});

test('Shared and fixed routes map each supported locale to a unique canonical URL', () => {
  const urls = new Set();
  const shared = pages.filter(route => !route.language);
  const fixed = pages.filter(route => route.language);
  assert.equal(shared.length, 18);
  assert.equal(fixed.length, 13);
  for (const {path, pageId, language} of pages) {
    const {canonical} = read(pageId + '/page-config').seo;
    for (const code of language ? [language] : ['es', 'en', 'zh']) {
      const expected = origin + path + (language || code === 'es' ? '' : '?lang=' + code);
      assert.equal(canonical[code], expected, path + ' ' + code);
      assert.ok(!urls.has(expected), expected);
      urls.add(expected);
    }
  }
  assert.equal(urls.size, shared.length * 3 + fixed.length);
});

test('The sitemap extends the 31 public routes with all 36 English and Chinese variants', () => {
  const routeUrls = [];
  const variants = [];
  for (const {pageId, language} of pages) {
    const {canonical} = read(pageId + '/page-config').seo;
    routeUrls.push(canonical[language ?? 'es']);
    if (!language) variants.push(canonical.en, canonical.zh);
  }
  assert.equal(routeUrls.length, 31);
  assert.equal(site.sitemap.urls.length, 36);
  assert.deepEqual(new Set(site.sitemap.urls), new Set(variants));
  const published = new Set([...routeUrls, ...site.sitemap.urls]);
  assert.equal(published.size, 67);
  assert.deepEqual(published, new Set([...routeUrls, ...variants]));
  for (const url of published) {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://grupoastralegal.com');
    assert.notEqual(parsed.pathname, '/404');
  }
});

test('Menu links to the fixed English campaign do not inherit language parameters', () => {
  const menus = read('variables').variables.navMenus;
  for (const name of ['servicesMenu', 'mobileMenu', 'footerServices']) {
    const entry = menus[name].find(item => item.href === '/soft-landing-china/eng#astra-china-main');
    assert.equal(entry?.preserveLanguageQueryParam, false, name);
  }
});

test('Language switcher name starts with the visible language code', () => {
  for (const lang of ['es', 'en', 'zh']) {
    assert.ok(read('i18n/' + lang).dictionary.ui.selectLanguage.startsWith(lang + ' '));
  }
});

test('Every landing has unique search and social metadata and a clean canonical', () => {
  assert.equal(site.site.seo.keywords, undefined);
  const titles = new Set();
  const descriptions = new Set();
  for (const {pageId, path, language} of pages) {
    const {seo} = read(pageId + '/page-config');
    for (const lang of language ? [language] : ['es', 'en', 'zh']) {
      const title = seo.title[lang];
      const description = seo.description[lang];
      assert.ok(title.length >= 50 && title.length <= 60, title);
      assert.ok(description.length >= 140 && description.length <= 160, description);
      assert.ok(!titles.has(title) && !descriptions.has(description), path + ' ' + lang);
      titles.add(title);
      descriptions.add(description);
    }
    assert.equal(seo.keywords, undefined);
    assert.equal(seo.canonical[language ?? 'es'], origin + path);
    assert.deepEqual(seo.openGraph.url, seo.canonical);
    for (const preview of [seo.openGraph, seo.twitter]) {
      assert.deepEqual(preview.title, seo.title);
      assert.deepEqual(preview.description, seo.description);
    }
  }
});

test('Search graphs preserve the firm, language, and breadcrumb destination', () => {
  for (const route of pages) {
    const config = read(route.pageId + '/page-config');
    for (const lang of route.language ? [route.language] : ['es', 'en', 'zh']) {
      const graph = (config.structuredData.entriesByLanguage?.[lang] ?? config.structuredData.entries)[0]['@graph'];
      assert.equal(graph.filter(o => o['@type'] === 'LegalService').length, 1);
      assert.equal(new Set(graph.map(o => o['@id'])).size, graph.length);
      if (route.path !== '/') {
        const trail = graph.find(o => o['@type'] === 'BreadcrumbList');
        assert.equal(trail.itemListElement.at(-1).item, config.seo.canonical[lang]);
      }
      if (!route.language && lang !== 'es') assert.equal(config.seo.canonical[lang], origin + route.path + '?lang=' + lang);
    }
  }
});

test('The questions in the search graph match reader-facing answers in every locale', () => {
  for (const {pageId, language} of pages) {
    const cfg = read(pageId + '/page-config');
    for (const lang of language ? [language] : ['es', 'en', 'zh']) {
      const page = read(pageId + '/i18n/' + lang).dictionary.page;
      const graph = (cfg.structuredData.entriesByLanguage?.[lang] ?? cfg.structuredData.entries)[0]['@graph'];
      const faq = graph.find(o => o['@type'] === 'FAQPage');
      if (pageId === 'consultoria-legal-gobiernos') {
        assert.equal(faq, undefined);
        assert.ok(page.answers.length >= 5);
        continue;
      }
      const items = page.answers ?? page.faq?.items?.map(i => ({q: i.title, a: i.content}))
        ?? (pageId === 'preguntas-frecuentes' ? page.cards.map(i => ({q:i.title, a:i.description})) : null);
      if (!items) {
        assert.ok(!graph.find(o => o['@type'] === 'Service'), pageId);
        continue;
      }
      assert.ok(items.length >= 5 && items.length <= 10, pageId);
      assert.deepEqual(faq.mainEntity.map(i => ({q: i.name, a: i.acceptedAnswer.text})), items);
      if (page.answers) {
        const components = read(pageId + '/components').components;
        items.forEach((_, i) => {
          for (const field of ['q', 'a']) {
            assert.ok(components.some(c => c.valueInstructions === 'set:config.text,i18n,page.answers.' + i + '.' + field));
          }
        });
      }
    }
  }
});

test('Every public path allows discovery and only the error page stays excluded', () => {
  const error = site.routes.find(r => r.pageId === site.notFoundPageId);
  assert.deepEqual(site.sitemap.excludePaths, [error.path]);
  assert.match(read(error.pageId + '/page-config').seo.robots, /\bnoindex\b/);
  for (const {path, pageId} of pages) {
    const robots = read(pageId + '/page-config').seo.robots ?? site.site.seo.robots;
    assert.equal(robots, 'index,follow,max-image-preview:large', path);
  }
});

test('Internal links override the default nofollow relationship', () => {
  const publicPaths = new Set(pages.map(route => route.path));
  for (const prefix of ['', ...pages.map(route => route.pageId + '/')]) {
    for (const {id, type, config} of read(prefix + 'components').components) {
      if (type !== 'link' || !publicPaths.has(config?.href?.split('#')[0])) continue;
      assert.equal(config.rel, 'noopener noreferrer', prefix + id);
    }
  }
});

test('The five Spanish guides and six articles are linked from established pages', () => {
  const spanish = pages.filter(route => route.language === 'es');
  assert.equal(spanish.length, 11);
  let articles = 0;
  const rootLinks = new Set();
  const allPaths = new Set(site.routes.map(route => route.path));
  const visit = id => {
    if (rootLinks.has(id)) return;
    rootLinks.add(id);
    const components = read(id + '/components').components;
    for (const {config:{href} = {}} of components) {
      if (!href?.startsWith('/')) continue;
      const [path, fragment] = href.split('#');
      assert.ok(allPaths.has(path), id + ' -> ' + href);
      const target = site.routes.find(r => r.path === path).pageId;
      if (fragment) {
        assert.ok(read(target + '/components').components.some(c => c.config?.id === fragment), href);
      }
      visit(target);
    }
  };
  for (const route of pages.filter(r => !r.language)) visit(route.pageId);
  for (const {path, pageId} of spanish) {
    const cfg = read(pageId + '/page-config');
    const article = cfg.structuredData.entries[0]['@graph'].find(node => node['@type'] === 'Article');
    if (article) {
      articles++;
      assert.equal(article.datePublished, '2026-12-27', path);
      assert.ok(article.dateModified >= article.datePublished, path);
    }
    assert.ok(rootLinks.has(pageId), path);
    const header = read(pageId + '/components').components.find(v => v.id === 'headerActions');
    assert.equal(header.config.components.includes('languageMenu'), false, path);
    const copy = read(pageId + '/i18n/es').dictionary.page;
    assert.ok(copy.notice && copy.byline && copy.direct);
    assert.doesNotMatch(JSON.stringify(copy), /\[COMPLETAR|\bTODO\b/);
  }
  assert.equal(articles, 6);
  assert.equal(site.runtime.analytics.enabled, false);
});
