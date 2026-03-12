'use strict';

const path = require('path');
const { loadProviders } = require('./config');

// In-memory rate limit tracking (resets each minute)
const usageTracker = {};

function initProvider(providerName) {
  if (!usageTracker[providerName]) {
    const providerData = loadProviders().providers[providerName];
    if (!providerData) {
      throw new Error(`Unknown provider: ${providerName}`);
    }
    usageTracker[providerName] = {
      requests: 0,
      tokens: 0,
      limits: providerData.rateLimits,
      lastReset: Date.now(),
      available: true,
      errors: 0,
    };
  }
}

function resetUsage(providerName) {
  if (usageTracker[providerName]) {
    usageTracker[providerName].requests = 0;
    usageTracker[providerName].tokens = 0;
    usageTracker[providerName].lastReset = Date.now();
    usageTracker[providerName].errors = 0;
  }
}

function recordRequest(providerName, tokenCount) {
  initProvider(providerName);
  const tracker = usageTracker[providerName];

  // Auto-reset if more than 60s since last reset
  if (Date.now() - tracker.lastReset > 60000) {
    resetUsage(providerName);
  }

  tracker.requests += 1;
  tracker.tokens += tokenCount || 0;
}

function recordError(providerName) {
  initProvider(providerName);
  usageTracker[providerName].errors += 1;

  // Mark unavailable after 3 consecutive errors
  if (usageTracker[providerName].errors >= 3) {
    usageTracker[providerName].available = false;
  }
}

function markAvailable(providerName, available) {
  initProvider(providerName);
  usageTracker[providerName].available = available;
  if (available) {
    usageTracker[providerName].errors = 0;
  }
}

function getProviderStatus(providerName) {
  initProvider(providerName);
  const tracker = usageTracker[providerName];

  // Auto-reset if more than 60s since last reset
  if (Date.now() - tracker.lastReset > 60000) {
    resetUsage(providerName);
  }

  const requestUsage = tracker.limits.requestsPerMinute > 0
    ? tracker.requests / tracker.limits.requestsPerMinute
    : 0;
  const tokenUsage = tracker.limits.tokensPerMinute > 0
    ? tracker.tokens / tracker.limits.tokensPerMinute
    : 0;
  const usagePercent = Math.max(requestUsage, tokenUsage);

  const remainingRequests = tracker.limits.requestsPerMinute - tracker.requests;
  const remainingTokens = tracker.limits.tokensPerMinute - tracker.tokens;
  const resetTime = new Date(tracker.lastReset + 60000).toISOString();

  return {
    provider: providerName,
    available: tracker.available && usagePercent < 1.0,
    usagePercent: Math.round(usagePercent * 10000) / 100,
    remainingRequests: Math.max(0, remainingRequests),
    remainingTokens: Math.max(0, remainingTokens),
    resetTime,
    errors: tracker.errors,
  };
}

function isProviderAvailable(providerName, preemptiveThreshold) {
  const status = getProviderStatus(providerName);
  const threshold = preemptiveThreshold || 0.90;
  return status.available && (status.usagePercent / 100) < threshold;
}

function getAllStatuses() {
  const providers = loadProviders().providers;
  const statuses = {};
  for (const name of Object.keys(providers)) {
    statuses[name] = getProviderStatus(name);
  }
  return statuses;
}

function resetAll() {
  for (const key of Object.keys(usageTracker)) {
    delete usageTracker[key];
  }
}

// CLI output
if (require.main === module) {
  console.log('=== API Provider Status ===\n');
  const statuses = getAllStatuses();
  for (const [name, status] of Object.entries(statuses)) {
    const icon = status.available ? '✓' : '✗';
    console.log(`[${icon}] ${name}: ${status.usagePercent}% used | ${status.remainingRequests} requests remaining | resets ${status.resetTime}`);
  }
}

module.exports = {
  recordRequest,
  recordError,
  markAvailable,
  getProviderStatus,
  isProviderAvailable,
  getAllStatuses,
  resetUsage,
  resetAll,
};
