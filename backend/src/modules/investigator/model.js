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
// Returns the response once its headers arrive. The timeout covers the wait for headers; a streamed
// body has its own idle timeout in readStream.
async function send(url, headers, body, { timeoutMs, fetchImpl, retries = 1, sleep = defaultSleep }) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    } catch {
      clearTimeout(timer);
      if (attempt < retries) { await sleep(1500); continue; }
      throw new ModelError('The model provider could not be reached.');
    }
    clearTimeout(timer);
    if (!res.ok) {
      if (RETRYABLE.has(res.status) && attempt < retries) {
        const wait = Number(res.headers?.get?.('retry-after'));
        await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 5000) : 1500);
        continue;
      }
      throw new ModelError(`The model provider returned HTTP ${res.status}.`);
    }
    return { res, ctl };
  }
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    throw new ModelError('The model provider returned an unreadable response.');
  }
}

const isStream = (res) => /text\/event-stream/i.test(res.headers?.get?.('content-type') ?? '');

// Reads a server-sent event stream and calls onData with each parsed JSON payload.
// A stream that goes quiet for timeoutMs is aborted.
async function readStream(res, ctl, timeoutMs, onData) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let idle;
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), timeoutMs); };
  try {
    arm();
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch {
        throw new ModelError('The model provider stopped responding.');
      }
      if (chunk.done) break;
      arm();
      buf += decoder.decode(chunk.value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let json;
        try { json = JSON.parse(data); } catch { continue; }
        onData(json);
      }
    }
  } finally {
    clearTimeout(idle);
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

// complete({ system, messages, tools, onText }) — when onText is given the request asks for a
// stream and onText receives each text delta as it arrives. A provider that answers with plain
// JSON instead of a stream still works: the text then arrives in one piece.
function anthropicAdapter(cfg, opts) {
  const base = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  return {
    async complete({ system, messages, tools, onText }) {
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
      const body = { model: cfg.model, max_tokens: cfg.maxTokens ?? 2500, system, messages: out, tools, ...(onText ? { stream: true } : {}) };
      const { res, ctl } = await send(`${base}/v1/messages`, { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }, body, opts);
      let blocks;
      let stop = null;
      if (onText && isStream(res)) {
        const byIndex = new Map();
        await readStream(res, ctl, opts.timeoutMs, (ev) => {
          if (ev.type === 'content_block_start') byIndex.set(ev.index, ev.content_block?.type === 'tool_use' ? { type: 'tool_use', id: ev.content_block.id, name: ev.content_block.name, json: '' } : { type: 'text', text: '' });
          else if (ev.type === 'content_block_delta') {
            const b = byIndex.get(ev.index);
            if (!b) return;
            if (ev.delta?.type === 'text_delta') { b.text += ev.delta.text; onText(ev.delta.text); }
            else if (ev.delta?.type === 'input_json_delta') b.json += ev.delta.partial_json ?? '';
          } else if (ev.type === 'message_delta') stop = ev.delta?.stop_reason ?? stop;
          else if (ev.type === 'error') throw new ModelError('The model provider returned an error during the answer.');
        });
        blocks = [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => (b.type === 'tool_use' ? { type: 'tool_use', id: b.id, name: b.name, input: parseArgs(b.json) } : b));
      } else {
        const data = await readJson(res);
        blocks = Array.isArray(data?.content) ? data.content : [];
        stop = data?.stop_reason ?? null;
        if (onText) for (const b of blocks) if (b.type === 'text' && b.text) onText(b.text);
      }
      const calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: String(b.id), name: String(b.name), input: parseArgs(b.input) }));
      if (calls.length) return { type: 'calls', calls };
      return { type: 'final', text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), truncated: stop === 'max_tokens' };
    },
  };
}

function openAiAdapter(cfg, opts) {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  return {
    async complete({ system, messages, tools, onText }) {
      const out = [{ role: 'system', content: system }];
      for (const m of messages) {
        if (m.role === 'user') out.push({ role: 'user', content: m.content });
        else if (m.role === 'assistant') out.push({ role: 'assistant', content: null, tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) });
        else out.push({ role: 'tool', tool_call_id: m.callId, content: m.content });
      }
      const body = {
        model: cfg.model,
        max_tokens: cfg.maxTokens ?? 2500,
        messages: out,
        ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
        ...(onText ? { stream: true } : {}),
      };
      const { res, ctl } = await send(`${base}/chat/completions`, { authorization: `Bearer ${cfg.apiKey}` }, body, opts);
      let text = '';
      let finish = null;
      let rawCalls = [];
      if (onText && isStream(res)) {
        const byIndex = new Map();
        await readStream(res, ctl, opts.timeoutMs, (chunk) => {
          if (chunk?.error) throw new ModelError('The model provider returned an error during the answer.');
          const choice = chunk?.choices?.[0];
          if (!choice) return;
          const d = choice.delta ?? {};
          if (typeof d.content === 'string' && d.content) { text += d.content; onText(d.content); }
          for (const tc of d.tool_calls ?? []) {
            const i = tc.index ?? 0;
            const cur = byIndex.get(i) ?? { id: '', name: '', args: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.args += tc.function.arguments;
            byIndex.set(i, cur);
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        });
        rawCalls = [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => ({ id: c.id, function: { name: c.name, arguments: c.args } }));
      } else {
        const data = await readJson(res);
        const msg = data?.choices?.[0]?.message;
        if (!msg) throw new ModelError('The model provider returned no message.');
        text = String(msg.content ?? '');
        rawCalls = msg.tool_calls ?? [];
        finish = data?.choices?.[0]?.finish_reason ?? null;
        if (onText && text && !rawCalls.length) onText(text);
      }
      const calls = rawCalls.map((c, n) => ({ id: String(c.id || `call_${n}`), name: String(c.function?.name), input: parseArgs(c.function?.arguments) }));
      if (calls.length) return { type: 'calls', calls };
      return { type: 'final', text: text.trim(), truncated: finish === 'length' };
    },
  };
}

export function createModel(cfg, { fetchImpl = fetch } = {}) {
  if (!modelConfigured(cfg)) return null;
  const opts = { timeoutMs: cfg.timeoutMs ?? 30000, fetchImpl, retries: cfg.retries ?? 1, sleep: cfg.sleep ?? defaultSleep };
  return cfg.provider === 'anthropic' ? anthropicAdapter(cfg, opts) : openAiAdapter(cfg, opts);
}
