'use strict';

const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const DEFAULTS = {
  strategy: 'balanced',
  maxCostPerRequest: 0.10,
  timeoutMs: 30000,
  preferredProviders: ['openai', 'anthropic', 'google'],
  fallbackProviders: ['mistral', 'cohere', 'local'],
  preemptiveSwitch: true,
  preemptiveThreshold: 0.90,
  maxRetries: 3,
  analyticsEnabled: true,
};

function loadConfig(configPath) {
  if (!configPath) {
    return { ...DEFAULTS };
  }

  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    console.warn(`Config file not found at ${resolved}, using defaults`);
    return { ...DEFAULTS };
  }

  const raw = fs.readFileSync(resolved, 'utf8');
  const parsed = YAML.parse(raw);

  return {
    strategy: parsed?.routing?.strategy || DEFAULTS.strategy,
    maxCostPerRequest: parsed?.routing?.maxCostPerRequest ?? DEFAULTS.maxCostPerRequest,
    timeoutMs: parsed?.routing?.timeoutMs ?? DEFAULTS.timeoutMs,
    preferredProviders: parsed?.providers?.preferred || DEFAULTS.preferredProviders,
    fallbackProviders: parsed?.providers?.fallback || DEFAULTS.fallbackProviders,
    preemptiveSwitch: parsed?.limits?.preemptiveSwitch ?? DEFAULTS.preemptiveSwitch,
    preemptiveThreshold: parsed?.limits?.preemptiveThreshold ?? DEFAULTS.preemptiveThreshold,
    maxRetries: parsed?.limits?.maxRetries ?? DEFAULTS.maxRetries,
    analyticsEnabled: parsed?.analytics?.enabled ?? DEFAULTS.analyticsEnabled,
  };
}

function loadRoutingRules() {
  const rulesPath = path.join(__dirname, '..', 'references', 'routing-rules.json');
  return JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
}

function loadProviders() {
  const providersPath = path.join(__dirname, '..', 'references', 'providers.json');
  return JSON.parse(fs.readFileSync(providersPath, 'utf8'));
}

function getStrategyWeights(strategy) {
  const rules = loadRoutingRules();
  return rules.strategies[strategy]?.weights || rules.strategies.balanced.weights;
}

function validateConfig(config) {
  const errors = [];
  const validStrategies = ['cost', 'speed', 'quality', 'balanced'];

  if (!validStrategies.includes(config.strategy)) {
    errors.push(`Invalid strategy: ${config.strategy}. Must be one of: ${validStrategies.join(', ')}`);
  }
  if (typeof config.maxCostPerRequest !== 'number' || config.maxCostPerRequest < 0) {
    errors.push('maxCostPerRequest must be a non-negative number');
  }
  if (typeof config.timeoutMs !== 'number' || config.timeoutMs < 0) {
    errors.push('timeoutMs must be a non-negative number');
  }
  if (!Array.isArray(config.preferredProviders) || config.preferredProviders.length === 0) {
    errors.push('preferredProviders must be a non-empty array');
  }

  return { valid: errors.length === 0, errors };
}

module.exports = { loadConfig, loadRoutingRules, loadProviders, getStrategyWeights, validateConfig, DEFAULTS };
