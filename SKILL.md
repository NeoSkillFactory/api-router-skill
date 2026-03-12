---
name: api-router-skill
description: "Automatically routes prompts to optimal AI models based on cost, speed, and availability with fallback support. Use when: route ai requests, optimize model selection, manage api costs, switch providers automatically, handle rate limits."
version: 1.0.0
metadata: {"openclaw": {"emoji": "🔄", "requires": {"bins": ["node"]}}}
---

# API Router Skill

Routes AI prompts to the best available model provider based on configurable strategies (cost, speed, quality, balanced). Monitors rate limits in real time and falls back through a provider chain to ensure uninterrupted service.

Supports OpenAI, Anthropic, Google, Cohere, Mistral, and local models out of the box. Classifies prompt complexity and filters models by minimum quality thresholds.

## Usage

### Route a request

```javascript
const { routeRequest } = require('./scripts/router');

const result = await routeRequest({
  prompt: "Explain quicksort with code examples",
  config: { strategy: "cost", preferredProviders: ["anthropic", "openai"] }
});
// Returns: { provider, model, costEstimate, latencyEstimate, score, complexity, strategy }
```

### Check provider availability

```javascript
const { getProviderStatus } = require('./scripts/monitor');
const status = getProviderStatus("openai");
// Returns: { provider, available, usagePercent, remainingRequests, resetTime, errors }
```

### CLI

```bash
node scripts/router.js      # routing demo
node scripts/monitor.js      # provider status
node scripts/analytics.js    # usage analytics
```

## When to Use / When NOT to Use

| Use when                                        | Do NOT use when                            |
|-------------------------------------------------|--------------------------------------------|
| You need to route prompts across multiple APIs   | You only use a single fixed API provider   |
| You want automatic fallback on rate limits       | You handle rate limits at the app layer    |
| You want to optimize API costs across providers  | Cost is not a concern                      |
| You need to balance speed vs. quality tradeoffs  | You always need a specific model           |

## Edge Cases

- **Provider outage**: Automatically skips unavailable providers and routes to the next in the chain.
- **All providers down**: Returns `{ error: "...", allProvidersExhausted: true }`.
- **Rate limit approaching**: Preemptively switches at 90% usage (configurable via `preemptiveThreshold`).
- **Invalid config**: Falls back to default configuration (`balanced` strategy, standard provider order).
- **Zero-cost local model**: Local models score highest on cost but lowest on quality — only selected when quality threshold allows.

## Limitations

- Rate limit tracking is in-memory and resets when the process restarts.
- Token estimation uses a simple `length / 4` heuristic, not a real tokenizer.
- Does not make actual API calls — provides routing decisions only.
