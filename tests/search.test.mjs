import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => JSON.parse(readFileSync(new URL('../' + file + '.json', import.meta.url), 'utf8'));
const site = read('site-config');
const origin = site.site.seo.canonicalOrigin;
const pages = site.routes.filter(route => route.pageId !== site.notFoundPageId);

test('Every landing has unique search and social metadata and a clean canonical', () => {
  assert.equal(site.site.seo.keywords, undefined);
  const titles = new Set();
  const descriptions = new Set();
  for (const {pageId, path, language = 'es'} of pages) {
    const {seo} = read(pageId + '/page-config');
    const title = seo.title[language];
    const description = seo.description[language];
    assert.ok(title.length >= 50 && title.length <= 60, title);
    assert.ok(description.length >= 140 && description.length <= 160, description);
    assert.ok(!titles.has(title) && !descriptions.has(description), path);
    titles.add(title);
    descriptions.add(description);
    assert.equal(seo.keywords, undefined);
    assert.equal(seo.canonical[language], origin + path);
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
