'use strict';

const { loadProviders } = require('./config');

// In-memory analytics store
const requestLog = [];
let baselineCost = 0;
let actualCost = 0;

function trackRequest({ provider, model, tokenCount, costEstimate, latencyMs, strategy }) {
  const entry = {
    timestamp: new Date().toISOString(),
    provider,
    model,
    tokenCount: tokenCount || 0,
    costEstimate: costEstimate || 0,
    latencyMs: latencyMs || 0,
    strategy: strategy || 'balanced',
  };
  requestLog.push(entry);
  actualCost += entry.costEstimate;

  // Calculate what it would have cost with most expensive provider
  const providers = loadProviders().providers;
  let maxCost = 0;
  for (const p of Object.values(providers)) {
    for (const m of Object.values(p.models)) {
      const cost = ((m.costPer1kTokens.input + m.costPer1kTokens.output) / 2) * (entry.tokenCount / 1000);
      if (cost > maxCost) maxCost = cost;
    }
  }
  baselineCost += maxCost;

  return entry;
}

function getAnalytics() {
  const providerCounts = {};
  const strategyCounts = {};
  let totalTokens = 0;
  let totalLatency = 0;

  for (const entry of requestLog) {
    providerCounts[entry.provider] = (providerCounts[entry.provider] || 0) + 1;
    strategyCounts[entry.strategy] = (strategyCounts[entry.strategy] || 0) + 1;
    totalTokens += entry.tokenCount;
    totalLatency += entry.latencyMs;
  }

  return {
    totalRequests: requestLog.length,
    totalTokens,
    totalCost: Math.round(actualCost * 10000) / 10000,
    averageLatencyMs: requestLog.length > 0 ? Math.round(totalLatency / requestLog.length) : 0,
    providerDistribution: providerCounts,
    strategyDistribution: strategyCounts,
  };
}

function getCostSavings() {
  const savings = baselineCost - actualCost;
  const savingsPercent = baselineCost > 0 ? (savings / baselineCost) * 100 : 0;

  return {
    baselineCost: Math.round(baselineCost * 10000) / 10000,
    actualCost: Math.round(actualCost * 10000) / 10000,
    savings: Math.round(savings * 10000) / 10000,
    savingsPercent: Math.round(savingsPercent * 100) / 100,
  };
}

function getRecentRequests(count) {
  return requestLog.slice(-(count || 10));
}

function resetAnalytics() {
  requestLog.length = 0;
  baselineCost = 0;
  actualCost = 0;
}

// CLI output
if (require.main === module) {
  console.log('=== API Router Analytics ===\n');
  const analytics = getAnalytics();
  console.log(`Total requests: ${analytics.totalRequests}`);
  console.log(`Total tokens: ${analytics.totalTokens}`);
  console.log(`Total cost: $${analytics.totalCost}`);
  console.log(`Average latency: ${analytics.averageLatencyMs}ms`);
  console.log('\nProvider distribution:', JSON.stringify(analytics.providerDistribution, null, 2));

  const savings = getCostSavings();
  console.log(`\nCost savings: $${savings.savings} (${savings.savingsPercent}%)`);
}

module.exports = { trackRequest, getAnalytics, getCostSavings, getRecentRequests, resetAnalytics };
