'use strict';

const { loadConfig, loadProviders, getStrategyWeights, validateConfig, DEFAULTS } = require('./config');
const { isProviderAvailable, recordRequest, recordError, getProviderStatus } = require('./monitor');
const { trackRequest } = require('./analytics');

function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function classifyComplexity(prompt) {
  const tokens = estimateTokens(prompt);
  if (tokens <= 100) return 'simple';
  if (tokens <= 1000) return 'moderate';
  return 'complex';
}

function scoreProvider(providerName, modelName, modelData, weights) {
  // Normalize cost: lower is better → invert to 0-1 where 1 is best
  const avgCost = (modelData.costPer1kTokens.input + modelData.costPer1kTokens.output) / 2;
  const costScore = avgCost === 0 ? 1.0 : Math.max(0, 1 - (avgCost / 0.02));

  const speedScore = modelData.speed || 0.5;
  const qualityScore = modelData.quality || 0.5;

  const total =
    weights.cost * costScore +
    weights.speed * speedScore +
    weights.quality * qualityScore;

  return {
    provider: providerName,
    model: modelName,
    score: Math.round(total * 10000) / 10000,
    costScore,
    speedScore,
    qualityScore,
    costEstimate: avgCost,
  };
}

function selectBestModel(config) {
  const mergedConfig = { ...DEFAULTS, ...config };
  const validation = validateConfig(mergedConfig);
  if (!validation.valid) {
    console.warn('Config validation warnings:', validation.errors);
  }

  const providers = loadProviders().providers;
  const weights = getStrategyWeights(mergedConfig.strategy);
  const complexity = classifyComplexity(config.prompt || '');

  // Build ordered provider list: preferred first, then fallback
  const providerOrder = [
    ...(mergedConfig.preferredProviders || []),
    ...(mergedConfig.fallbackProviders || []),
  ];

  // Remove duplicates while preserving order
  const uniqueProviders = [...new Set(providerOrder)];

  const candidates = [];

  for (const providerName of uniqueProviders) {
    const provider = providers[providerName];
    if (!provider) continue;

    // Check availability
    if (!isProviderAvailable(providerName, mergedConfig.preemptiveThreshold)) {
      continue;
    }

    // Score each model
    for (const [modelName, modelData] of Object.entries(provider.models)) {
      // Filter by minimum quality for complexity
      const minQuality = complexity === 'simple' ? 0.65
        : complexity === 'moderate' ? 0.78
        : 0.88;

      if (modelData.quality < minQuality) continue;

      // Check cost limit
      const tokenEstimate = estimateTokens(config.prompt || '');
      const estimatedCost = ((modelData.costPer1kTokens.input + modelData.costPer1kTokens.output) / 2)
        * (tokenEstimate / 1000);

      if (estimatedCost > mergedConfig.maxCostPerRequest) continue;

      const scored = scoreProvider(providerName, modelName, modelData, weights);
      scored.estimatedCost = Math.round(estimatedCost * 1000000) / 1000000;
      scored.latencyEstimate = Math.round((1 - (modelData.speed || 0.5)) * 2000);
      candidates.push(scored);
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Sort by score descending
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

async function routeRequest({ prompt, config }) {
  const mergedConfig = { ...DEFAULTS, ...(config || {}) };
  mergedConfig.prompt = prompt;

  const startTime = Date.now();
  const selection = selectBestModel(mergedConfig);

  if (!selection) {
    return {
      error: 'No available provider meets the requirements',
      allProvidersExhausted: true,
    };
  }

  const tokenCount = estimateTokens(prompt);
  const latencyMs = Date.now() - startTime;

  // Record usage
  recordRequest(selection.provider, tokenCount);

  // Track analytics
  trackRequest({
    provider: selection.provider,
    model: selection.model,
    tokenCount,
    costEstimate: selection.estimatedCost,
    latencyMs,
    strategy: mergedConfig.strategy,
  });

  return {
    provider: selection.provider,
    model: selection.model,
    costEstimate: selection.estimatedCost,
    latencyEstimate: selection.latencyEstimate,
    score: selection.score,
    complexity: classifyComplexity(prompt),
    strategy: mergedConfig.strategy,
  };
}

// CLI demo
if (require.main === module) {
  const demo = async () => {
    console.log('=== API Router Demo ===\n');

    const prompts = [
      { text: 'Hi', desc: 'Simple prompt' },
      { text: 'Write a function that sorts an array using quicksort with detailed comments explaining each step', desc: 'Moderate prompt' },
      { text: 'A'.repeat(5000), desc: 'Complex prompt (long)' },
    ];

    for (const { text, desc } of prompts) {
      console.log(`--- ${desc} ---`);

      for (const strategy of ['cost', 'speed', 'quality', 'balanced']) {
        const result = await routeRequest({
          prompt: text,
          config: { strategy },
        });
        if (result.error) {
          console.log(`  [${strategy}] Error: ${result.error}`);
        } else {
          console.log(`  [${strategy}] → ${result.provider}/${result.model} | cost: $${result.costEstimate} | latency: ~${result.latencyEstimate}ms | score: ${result.score}`);
        }
      }
      console.log('');
    }
  };
  demo().catch(console.error);
}

module.exports = { routeRequest, selectBestModel, estimateTokens, classifyComplexity };
