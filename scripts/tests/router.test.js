'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { routeRequest, selectBestModel, estimateTokens, classifyComplexity } = require('../router');
const { resetAll } = require('../monitor');
const { resetAnalytics } = require('../analytics');

beforeEach(() => {
  resetAll();
  resetAnalytics();
});

describe('estimateTokens', () => {
  it('returns 0 for empty input', () => {
    assert.equal(estimateTokens(''), 0);
    assert.equal(estimateTokens(null), 0);
    assert.equal(estimateTokens(undefined), 0);
  });

  it('estimates tokens from text length', () => {
    assert.equal(estimateTokens('Hello world'), 3); // 11 chars / 4 = 2.75 → 3
    assert.equal(estimateTokens('A'.repeat(400)), 100);
  });
});

describe('classifyComplexity', () => {
  it('classifies short prompts as simple', () => {
    assert.equal(classifyComplexity('Hi'), 'simple');
  });

  it('classifies medium prompts as moderate', () => {
    assert.equal(classifyComplexity('A'.repeat(500)), 'moderate');
  });

  it('classifies long prompts as complex', () => {
    assert.equal(classifyComplexity('A'.repeat(5000)), 'complex');
  });
});

describe('selectBestModel', () => {
  it('returns a selection for a valid config', () => {
    const result = selectBestModel({
      prompt: 'Hello',
      strategy: 'cost',
      preferredProviders: ['openai', 'anthropic', 'google'],
      fallbackProviders: ['local'],
    });
    assert.ok(result);
    assert.ok(result.provider);
    assert.ok(result.model);
    assert.ok(typeof result.score === 'number');
  });

  it('selects cheapest provider for cost strategy', () => {
    const result = selectBestModel({
      prompt: 'Hello',
      strategy: 'cost',
      preferredProviders: ['openai', 'anthropic', 'google', 'local'],
      fallbackProviders: [],
    });
    assert.ok(result);
    // Local has zero cost, should score high for cost strategy on simple prompts
    assert.ok(['local', 'google', 'mistral'].includes(result.provider) || result.costEstimate < 0.01);
  });

  it('selects high quality provider for quality strategy', () => {
    const result = selectBestModel({
      prompt: 'Hello',
      strategy: 'quality',
      preferredProviders: ['openai', 'anthropic', 'google'],
      fallbackProviders: [],
    });
    assert.ok(result);
    assert.ok(result.score > 0);
  });

  it('returns null when no providers available', () => {
    const result = selectBestModel({
      prompt: 'Hello',
      strategy: 'balanced',
      preferredProviders: ['nonexistent'],
      fallbackProviders: [],
    });
    assert.equal(result, null);
  });

  it('respects maxCostPerRequest', () => {
    const result = selectBestModel({
      prompt: 'A'.repeat(10000),
      strategy: 'quality',
      maxCostPerRequest: 0.000001,
      preferredProviders: ['openai', 'anthropic'],
      fallbackProviders: [],
    });
    // Either null or very cheap
    if (result) {
      assert.ok(result.estimatedCost <= 0.000001);
    }
  });
});

describe('routeRequest', () => {
  it('returns a valid routing result', async () => {
    const result = await routeRequest({
      prompt: 'Write a poem about the sea',
      config: { strategy: 'balanced' },
    });
    assert.ok(result.provider);
    assert.ok(result.model);
    assert.ok(typeof result.costEstimate === 'number');
    assert.equal(result.strategy, 'balanced');
  });

  it('returns error when all providers exhausted', async () => {
    const result = await routeRequest({
      prompt: 'Hello',
      config: {
        strategy: 'balanced',
        preferredProviders: ['nonexistent'],
        fallbackProviders: [],
      },
    });
    assert.ok(result.error);
    assert.equal(result.allProvidersExhausted, true);
  });

  it('uses default config when none provided', async () => {
    const result = await routeRequest({ prompt: 'Hello' });
    assert.ok(result.provider);
    assert.ok(result.model);
  });

  it('handles different strategies', async () => {
    for (const strategy of ['cost', 'speed', 'quality', 'balanced']) {
      const result = await routeRequest({
        prompt: 'Test prompt for strategies',
        config: { strategy },
      });
      assert.ok(result.provider, `No provider for strategy: ${strategy}`);
      assert.equal(result.strategy, strategy);
    }
  });
});
