'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { routeRequest } = require('../router');
const { recordRequest, recordError, markAvailable, getProviderStatus, getAllStatuses, resetAll, isProviderAvailable } = require('../monitor');
const { trackRequest, getAnalytics, getCostSavings, resetAnalytics } = require('../analytics');
const { loadConfig, loadProviders, validateConfig } = require('../config');

beforeEach(() => {
  resetAll();
  resetAnalytics();
});

describe('Integration: config loading', () => {
  it('loads providers.json successfully', () => {
    const providers = loadProviders();
    assert.ok(providers.providers);
    assert.ok(providers.providers.openai);
    assert.ok(providers.providers.anthropic);
    assert.ok(providers.providers.google);
    assert.ok(providers.providers.cohere);
    assert.ok(providers.providers.mistral);
    assert.ok(providers.providers.local);
  });

  it('loads default config when no file provided', () => {
    const config = loadConfig();
    assert.equal(config.strategy, 'balanced');
    assert.ok(Array.isArray(config.preferredProviders));
  });

  it('validates correct config', () => {
    const config = loadConfig();
    const result = validateConfig(config);
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
  });

  it('rejects invalid strategy', () => {
    const result = validateConfig({ strategy: 'invalid', maxCostPerRequest: 0.1, timeoutMs: 3000, preferredProviders: ['openai'] });
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  });
});

describe('Integration: monitor tracks usage', () => {
  it('records requests and updates status', () => {
    recordRequest('openai', 100);
    const status = getProviderStatus('openai');
    assert.equal(status.provider, 'openai');
    assert.ok(status.usagePercent > 0);
    assert.ok(status.available);
  });

  it('marks provider unavailable after errors', () => {
    recordError('openai');
    recordError('openai');
    recordError('openai');
    const status = getProviderStatus('openai');
    assert.equal(status.available, false);
  });

  it('can manually toggle availability', () => {
    markAvailable('openai', false);
    assert.equal(getProviderStatus('openai').available, false);
    markAvailable('openai', true);
    assert.equal(getProviderStatus('openai').available, true);
  });

  it('gets all statuses', () => {
    const statuses = getAllStatuses();
    assert.ok(statuses.openai);
    assert.ok(statuses.anthropic);
    assert.ok(statuses.local);
  });
});

describe('Integration: fallback routing', () => {
  it('falls back when primary provider is unavailable', async () => {
    markAvailable('openai', false);

    const result = await routeRequest({
      prompt: 'Hello',
      config: {
        strategy: 'balanced',
        preferredProviders: ['openai', 'anthropic'],
        fallbackProviders: ['google'],
      },
    });

    assert.ok(result.provider);
    assert.notEqual(result.provider, 'openai');
  });

  it('uses fallback providers when all preferred are down', async () => {
    markAvailable('openai', false);
    markAvailable('anthropic', false);

    const result = await routeRequest({
      prompt: 'Hello',
      config: {
        strategy: 'balanced',
        preferredProviders: ['openai', 'anthropic'],
        fallbackProviders: ['google', 'local'],
      },
    });

    assert.ok(result.provider);
    assert.ok(['google', 'local'].includes(result.provider));
  });
});

describe('Integration: analytics tracking', () => {
  it('tracks requests through the full pipeline', async () => {
    await routeRequest({ prompt: 'Test 1', config: { strategy: 'cost' } });
    await routeRequest({ prompt: 'Test 2', config: { strategy: 'speed' } });
    await routeRequest({ prompt: 'Test 3', config: { strategy: 'quality' } });

    const analytics = getAnalytics();
    assert.equal(analytics.totalRequests, 3);
    assert.ok(analytics.totalTokens > 0);
  });

  it('calculates cost savings', async () => {
    await routeRequest({ prompt: 'Cheap query', config: { strategy: 'cost' } });

    const savings = getCostSavings();
    assert.ok(typeof savings.baselineCost === 'number');
    assert.ok(typeof savings.actualCost === 'number');
    assert.ok(typeof savings.savingsPercent === 'number');
  });
});

describe('Integration: end-to-end routing', () => {
  it('routes complex prompts to high-quality models', async () => {
    const result = await routeRequest({
      prompt: 'A'.repeat(5000),
      config: { strategy: 'quality' },
    });

    assert.ok(result.provider);
    assert.equal(result.complexity, 'complex');
  });

  it('routes simple prompts to cheap models', async () => {
    const result = await routeRequest({
      prompt: 'Hi',
      config: { strategy: 'cost' },
    });

    assert.ok(result.provider);
    assert.equal(result.complexity, 'simple');
    assert.ok(result.costEstimate <= 0.01);
  });
});
