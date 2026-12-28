import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => JSON.parse(readFileSync(new URL('../' + file + '.json', import.meta.url), 'utf8'));
const site = read('site-config');

test('Only the consent-based GA4 module is configured, with a public notice and booking target', () => {
  const { analytics, consentMeasurement } = site.runtime;
  assert.deepEqual(analytics, { enabled: false });
  assert.match(consentMeasurement.measurementId, /^G-[A-Z0-9]{10}$/);
  assert.equal(consentMeasurement.privacyPath, '/privacidad');
  assert.ok(site.routes.some(p => p.path === consentMeasurement.privacyPath && p.pageId !== site.notFoundPageId));
  assert.equal(new URL(read('variables').variables.ctaTargets.calendlyUrl).origin, 'https://calendly.com');
  assert.doesNotMatch(JSON.stringify(site), /"googleTag"|"gtmId"|"adsIds"/);
  for (const lang of ['es', 'en', 'zh']) {
    const copy = JSON.stringify(read('privacidad/i18n/' + lang).dictionary.page);
    for (const term of ['Google Analytics', 'Cookie', 'Calendly', 'WhatsApp']) {
      assert.ok(copy.includes(term), lang + ' privacy notice must include ' + term);
    }
  }
});
