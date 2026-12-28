import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const page = 'recuperacion-impuestos-inmobiliarios';
const read = (file) => JSON.parse(readFileSync(new URL(`../${page}/${file}`, import.meta.url), 'utf8'));
const payload = read('components.json');
const component = (id) => payload.components.find((item) => item.id === id);
const combos = read('angora-combos.json').combos;

const scope = component('calculatorScope').config;
const reaches = (id, childId) => id === childId || component(id)?.config.components?.some(child => reaches(child, childId));

test('QA-025 opens on the price and keeps one year selection for Mexico City', () => {
  assert.equal(component('calculatorScope').type, 'interaction-scope');
  assert.equal(scope.tag, 'form');
  assert.equal(scope.noValidate, true, 'the localized validation messages own the form');
  assert.equal(scope.autoSubmit, undefined);
  assert.equal(scope.initialValues.step, 1);
  assert.equal(scope.initialValues.propertyValue, 5000000);
  assert.equal(scope.initialValues.propertyValueSlider, 5000000);
  assert.equal(scope.initialValues.purchaseYear, 2024);
  const inputs = payload.components.filter(item => item.type === 'input');
  assert.deepEqual(inputs.map(item => item.config.fieldId).sort(), ['propertyValue', 'propertyValueSlider', 'purchaseYear']);
  const year = component('calculatorPurchaseYear').config;
  assert.equal(year.fieldId, 'purchaseYear');
  assert.equal(year.controlType, 'select');
  assert.equal(year.value, 2024);
  assert.equal(year.required, true);
  assert.match(component('calculatorPurchaseYear').valueInstructions, /set:config\.ariaLabel,i18n,page\.calculator\.yearLabel/);
  assert.deepEqual(year.options, { source: 'i18n', path: 'page.calculator.yearOptions' });
  for (const locale of ['es', 'en', 'zh']) {
    const copy = read('i18n/' + locale + '.json').dictionary.page.calculator;
    assert.deepEqual(copy.yearOptions, [2024, 2023, 2022, 2021].map(value => ({ value, label: String(value) })), locale);
    assert.equal(copy.cityOptions, undefined);
    assert.ok(copy.yearLabel && copy.step1 && copy.step2 && copy.back && copy.next && copy.action && copy.reset, locale);
  }
});

test('QA-025 limits manual and slider input to the same range without rounding manual entries to the slider step', () => {
  for (const [id, type, fieldId, otherField, step] of [
    ['calculatorPropertyValue', 'number', 'propertyValue', 'propertyValueSlider', 1],
    ['calculatorPropertySlider', 'range', 'propertyValueSlider', 'propertyValue', 100000],
  ]) {
    const input = component(id);
    const config = input.config;
    assert.equal(input.type, 'input');
    assert.equal(config.controlType, type);
    assert.equal(config.fieldId, fieldId);
    assert.equal(config.value, scope.initialValues[fieldId]);
    assert.equal(config.min, 1000000);
    assert.equal(config.max, 20000000);
    assert.equal(config.step, step);
    assert.ok(input.eventInstructions.split(';').includes('setScopeValue:' + otherField + ',event.eventData.value,event.eventName,valueChanged'), id);
  }
  assert.doesNotMatch(JSON.stringify(scope.computations), /propertyValueSlider|cityRateCode/);
  const price = component('calculatorPropertyValue');
  assert.match(price.valueInstructions, /set:config\.validation,i18n,page\.calculator\.propertyValidation/);
  assert.match(price.valueInstructions, /set:config\.ariaLabel,i18n,page\.calculator\.propertyLabel/);
  assert.match(component('calculatorPropertySlider').valueInstructions, /set:config\.ariaLabel,i18n,page\.calculator\.sliderLabel/);
  for (const locale of ['es', 'en', 'zh']) {
    const copy = read('i18n/' + locale + '.json').dictionary.page.calculator;
    assert.ok(copy.sliderLabel && copy.propertyLabel, locale);
    assert.deepEqual(copy.propertyValidation.map(({type, value}) => [type, value]),
      [['required', undefined], ['min', 1000000], ['max', 20000000]], locale);
    assert.ok(copy.propertyValidation.every(rule => rule.message?.trim()), locale);
  }
});

test('QA-025 submits one valid step at a time and offers back and reset actions', () => {
  const instructions = scope.submitEventInstructions.split(';');
  const transitions = instructions.filter(command => command.startsWith('setScopeValue:step,'));
  assert.deepEqual(transitions, [
    'setScopeValue:step,2,event.eventData.valid,true,event.eventData.values.step,1',
    'setScopeValue:step,3,event.eventData.valid,true,event.eventData.values.step,2',
  ]);
  assert.ok(instructions.includes('focusElementById:propertyValue,event.eventData.valid,false'));
  assert.ok(instructions.includes('focusElementById:isai-year-step,event.eventData.valid,true,event.eventData.values.step,1'));
  assert.equal(component('calculatorYearQuestion').config.id, 'isai-year-step');
  assert.equal(component('calculatorYearQuestion').config.tabindex, -1);
  for (const [id, label] of [['calculatorNext', 'next'], ['calculatorSubmit', 'action']]) {
    assert.equal(component(id).config.type, 'submit');
    assert.ok(component(id).valueInstructions.includes('page.calculator.' + label));
  }
  const back = component('calculatorBack');
  assert.equal(back.config.type, 'button');
  assert.equal(back.eventInstructions, 'setScopeValue:step,1;focusElementById:propertyValue');
  const reset = component('calculatorReset');
  assert.equal(reset.config.type, 'button');
  assert.equal(reset.eventInstructions, 'resetScope;focusElementById:propertyValue');
  const result = component('calculatorResult');
  assert.match(result.condition, /all:scopeEq,values\.step,3/);
  assert.equal(result.config.id, 'isai-calculator-result');
  assert.equal(result.config.role, 'status');
  assert.equal(result.config.ariaLive, 'polite');
  assert.equal(result.config.tabindex, -1);
  assert.ok(instructions.includes('focusElementById:isai-calculator-result,event.eventData.valid,true,event.eventData.values.step,2'));
});

test('QA-025 keeps each action inside its own form step', () => {
  const controls = ['calculatorPropertyValue', 'calculatorPropertySlider', 'calculatorNext',
    'calculatorPurchaseYear', 'calculatorBack', 'calculatorSubmit', 'calculatorContactLink', 'calculatorReset'];
  for (const [step, expected] of [[1, controls.slice(0, 3)], [2, controls.slice(3, 6)], [3, controls.slice(6)]]) {
    const panels = payload.components.filter(item => item.condition?.includes('all:scopeEq,values.step,' + step)
      && reaches('calculatorScope', item.id));
    assert.deepEqual(controls.filter(id => panels.some(panel => reaches(panel.id, id))), expected, 'step ' + step);
  }
});

test('QA-025 and QA-026 connect the calculator, FAQ and legal route to the rendered landing', () => {
  const anchor = component('calculatorSection').config.id;
  assert.equal(anchor, 'calculadora');
  for (const id of ['isaiNavButton', 'isaiHeroLink', 'finalAction']) {
    assert.equal(component(id).config.href, '#' + anchor, id);
  }
  assert.ok(reaches('contentPage', 'calculatorScope'));
  assert.ok(reaches('contentPage', 'isaiFaq'));
  assert.deepEqual(component('isaiFaq').config.itemsSource, {source: 'i18n', path: 'page.faq.items'});
  for (const [id, index] of [['calcFact0Label', 0], ['calcFact0Value', 1]]) {
    assert.ok(reaches('calculatorResult', id));
    assert.equal(component(id).valueInstructions, 'set:config.text,i18n,page.calculator.facts.0.' + index);
  }
});

test('QA-025 preserves the reference card, accessible controls and currency labels', () => {
  assert.match(combos.calculatorCard.join(' '), /ank-maxWidth-720px/);
  assert.match(combos.calculatorCard.join(' '), /ank-borderRadius-10px/);
  assert.deepEqual(component('calculatorPriceRow').config.components,
    ['calculatorCurrencySymbol', 'calculatorPropertyValue', 'calculatorCurrencyCode']);
  assert.equal(component('calculatorCurrencySymbol').config.text, '$');
  assert.equal(component('calculatorCurrencyCode').config.text, 'MXN');
  assert.match(combos.calculatorSlider.join(' '), /ank-minHeight-44px/);
  for (const name of ['calculatorNumberInput', 'calculatorSlider', 'calculatorYearInput',
    'calculatorPrimaryAction', 'calculatorSecondaryAction', 'isaiButton']) {
    assert.match(combos[name].join(' '), /ank-outlineFocus-/, name);
  }
  const fonts = read('page-config.json').googleFontsStylesheet;
  assert.match(fonts.es, /family=Playfair\+Display/);
  assert.match(fonts.zh, /family=Noto\+Serif\+SC/);
});
