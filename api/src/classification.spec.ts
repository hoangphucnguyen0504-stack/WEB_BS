import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePlate, extractSeries } from './classification';

test('normalizes Vietnamese plates and extracts authentic series', () => {
  const car = analyzePlate('51k-888.88');
  assert.equal(car.normalized, '51K88888');
  assert.equal(car.series, 'K');
  assert.equal(car.digitKnots, 6);
  assert.ok(car.tags.some((t) => t.slug === 'ngu-quy'));
  assert.ok(car.tags.some((t) => t.slug === 'nhieu-so-8'));

  const moto = analyzePlate('59T1-797.79');
  assert.equal(moto.series, 'T1');
  assert.ok(moto.tags.some((t) => t.slug === 'than-tai'));

  assert.equal(extractSeries('29MD1-123.45'), 'MD1');
  assert.equal(extractSeries('59X1-1234'), 'X1');
  assert.equal(extractSeries('30A99999'), 'A');
  assert.equal(extractSeries('29MD112345'), 'MD1');
});

test('recognizes all major Vietnamese plate patterns', () => {
  assert.ok(analyzePlate('30K-123.45').tags.some((t) => t.slug === 'sanh-tien'));
  assert.ok(analyzePlate('30K-543.21').tags.some((t) => t.slug === 'sanh-lui'));
  assert.ok(analyzePlate('51K-123.68').tags.some((t) => t.slug === 'loc-phat'));
  assert.ok(analyzePlate('51K-123.86').tags.some((t) => t.slug === 'phat-loc'));
  assert.ok(analyzePlate('51K-123.79').tags.some((t) => t.slug === 'than-tai'));
  assert.ok(analyzePlate('51K-123.78').tags.some((t) => t.slug === 'ong-dia'));
  assert.ok(analyzePlate('61A-123.21').tags.some((t) => t.slug === 'so-doi-xung'));
  assert.ok(analyzePlate('51H-119.98').tags.some((t) => t.slug === 'nam-sinh'));
  assert.ok(analyzePlate('51H-668.88').tags.some((t) => t.slug === 'tam-hoa'));
  assert.ok(analyzePlate('51H-168.68').tags.some((t) => t.slug === 'so-lap'));
  assert.ok(analyzePlate('51H-188.99').tags.some((t) => t.slug === 'lap-kep'));
  assert.ok(analyzePlate('51H-120.00').tags.some((t) => t.slug === 'so-tron'));
});

test('does not classify an ordinary sequence as premium', () => {
  const result = analyzePlate('30A-147.25');
  assert.equal(result.tags.length, 0);
});
