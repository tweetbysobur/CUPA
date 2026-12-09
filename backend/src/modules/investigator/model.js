// Provider-independent model boundary (AGENT_SPECIFICATION 16). The orchestrator speaks one
// small interface: complete({ system, messages, tools }) returns either
//   { type: 'calls', calls: [{ id, name, input }] }  or  { type: 'final', text }.
// Two wire formats are supported, selected by configuration. No provider is chosen by default.
// The key is read from the worker environment and is never logged or returned.

export class ModelError extends Error {}

export function modelConfigured(cfg) {
  if (!cfg?.provider || !cfg.model || !cfg.apiKey) return false;
  return cfg.provider === 'anthropic' || (cfg.provider === 'openai-compatible' && Boolean(cfg.baseUrl));
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One request, with one bounded retry for a network failure or a rate limit and server error (429, 5xx).
// A 4xx other than 429 is never retried: it means the request or the key is wrong.
async function post(url, headers, body, { timeoutMs, fetchImpl, retries = 1, sleep = defaultSleep }) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    } catch {
      if (attempt < retries) { await sleep(1500); continue; }
      throw new ModelError('The model provider could not be reached.');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      if (RETRYABLE.has(res.status) && attempt < retries) {
        const wait = Number(res.headers?.get?.('retry-after'));
        await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 5000) : 1500);
        continue;
      }
      throw new ModelError(`The model provider returned HTTP ${res.status}.`);
    }
    try {
      return await res.json();
    } catch {
      throw new ModelError('The model provider returned an unreadable response.');
    }
  }
}

function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    const v = JSON.parse(raw || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

function anthropicAdapter(cfg, opts) {
  const base = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  return {
    async complete({ system, messages, tools }) {
      const out = [];
      for (const m of messages) {
        if (m.role === 'user') out.push({ role: 'user', content: m.content });
        else if (m.role === 'assistant') out.push({ role: 'assistant', content: m.calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input })) });
        else {
          const block = { type: 'tool_result', tool_use_id: m.callId, content: m.content };
          const last = out[out.length - 1];
          if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(block);
          else out.push({ role: 'user', content: [block] });
        }
      }
      const data = await post(`${base}/v1/messages`, { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }, { model: cfg.model, max_tokens: cfg.maxTokens ?? 2500, system, messages: out, tools }, opts);
      const blocks = Array.isArray(data?.content) ? data.content : [];
      const calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: String(b.id), name: String(b.name), input: parseArgs(b.input) }));
      if (calls.length) return { type: 'calls', calls };
      return { type: 'final', text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), truncated: data?.stop_reason === 'max_tokens' };
    },
  };
}

function openAiAdapter(cfg, opts) {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  return {
    async complete({ system, messages, tools }) {
      const out = [{ role: 'system', content: system }];
      for (const m of messages) {
        if (m.role === 'user') out.push({ role: 'user', content: m.content });
        else if (m.role === 'assistant') out.push({ role: 'assistant', content: null, tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) });
        else out.push({ role: 'tool', tool_call_id: m.callId, content: m.content });
      }
      const data = await post(`${base}/chat/completions`, { authorization: `Bearer ${cfg.apiKey}` }, {
        model: cfg.model,
        max_tokens: cfg.maxTokens ?? 2500,
        messages: out,
        tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
      }, opts);
      const msg = data?.choices?.[0]?.message;
      if (!msg) throw new ModelError('The model provider returned no message.');
      const calls = (msg.tool_calls ?? []).map((c) => ({ id: String(c.id), name: String(c.function?.name), input: parseArgs(c.function?.arguments) }));
      if (calls.length) return { type: 'calls', calls };
      return { type: 'final', text: String(msg.content ?? '').trim(), truncated: data?.choices?.[0]?.finish_reason === 'length' };
    },
  };
}

export function createModel(cfg, { fetchImpl = fetch } = {}) {
  if (!modelConfigured(cfg)) return null;
  const opts = { timeoutMs: cfg.timeoutMs ?? 30000, fetchImpl, retries: cfg.retries ?? 1, sleep: cfg.sleep ?? defaultSleep };
  return cfg.provider === 'anthropic' ? anthropicAdapter(cfg, opts) : openAiAdapter(cfg, opts);
}
