'use strict';
/** API 适配层：URL 归一化、连通性测试、流式对话 */

const resolved = new Map();

function normalize(base) {
  return String(base || '').trim().replace(/\/+$/, '');
}

function candidates(base) {
  const b = normalize(base);
  if (!b) return [];
  if (/\/chat\/completions$/i.test(b)) return [b];
  const out = [`${b}/chat/completions`];
  if (!/\/v\d+$/i.test(b)) out.push(`${b}/v1/chat/completions`);
  return [...new Set(out)];
}

function modelsCandidates(base) {
  const b = normalize(base);
  if (!b) return [];
  if (/\/chat\/completions$/i.test(b)) return [b.replace(/\/chat\/completions$/i, '/models')];
  const out = [`${b}/models`];
  if (!/\/v\d+$/i.test(b)) out.push(`${b}/v1/models`);
  return [...new Set(out)];
}

function headers(key) {
  const h = { 'Content-Type': 'application/json' };
  if (key && String(key).trim()) h.Authorization = `Bearer ${String(key).trim()}`;
  return h;
}

function timeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, clear: () => clearTimeout(t) };
}

/** 测试链接：先探 /models，再退化为最小对话请求 */
async function test({ baseUrl, key, model }) {
  const t0 = Date.now();
  const notes = [];
  for (const url of modelsCandidates(baseUrl)) {
    const tk = timeout(12000);
    try {
      const r = await fetch(url, { method: 'GET', headers: headers(key), signal: tk.signal });
      const ms = Date.now() - t0;
      if (r.ok) {
        let names = [];
        try {
          const j = await r.json();
          names = (j.data || []).map((m) => m.id).filter(Boolean);
        } catch (_) {}
        const hit = model && names.length ? names.includes(model) : true;
        return {
          ok: true, url, ms, status: r.status,
          message: names.length
            ? `连接正常 · ${names.length} 个模型${model ? (hit ? ` · 已找到 ${model}` : ' · 未找到该模型名') : ''}`
            : '连接正常',
          models: names.slice(0, 80),
        };
      }
      notes.push(`GET ${url} → ${r.status}`);
    } catch (e) {
      notes.push(`GET ${url} → ${e.name === 'AbortError' ? '超时' : (e.message || '失败')}`);
    } finally {
      tk.clear();
    }
  }
  // 二次探测：直接发一条极短对话
  for (const url of candidates(baseUrl)) {
    const tk = timeout(15000);
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: headers(key),
        signal: tk.signal,
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
      });
      const ms = Date.now() - t0;
      if (r.ok) {
        resolved.set(normalize(baseUrl), url);
        return { ok: true, url, ms, status: r.status, message: '连接正常（对话接口可用）', models: [] };
      }
      const body = await r.text().catch(() => '');
      notes.push(`POST ${url} → ${r.status} ${body.slice(0, 160)}`);
    } catch (e) {
      notes.push(`POST ${url} → ${e.name === 'AbortError' ? '超时' : (e.message || '失败')}`);
    } finally {
      tk.clear();
    }
  }
  return { ok: false, ms: Date.now() - t0, message: notes[0] || '无法连接', detail: notes.slice(0, 4) };
}

/**
 * 流式对话
 * @param {{baseUrl,key,model,temperature,stream}} conf
 * @param {Array} messages
 * @param {(text:string)=>void} onDelta
 */
async function chat(conf, messages, onDelta, abortSignal) {
  const base = normalize(conf.baseUrl);
  const list = [];
  if (resolved.has(base)) list.push(resolved.get(base));
  for (const u of candidates(base)) if (!list.includes(u)) list.push(u);

  let lastErr = null;
  for (const url of list) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (abortSignal) abortSignal.addEventListener('abort', onAbort, { once: true });
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: headers(conf.key),
        signal: controller.signal,
        body: JSON.stringify({
          model: conf.model,
          messages,
          temperature: typeof conf.temperature === 'number' ? conf.temperature : 0.7,
          stream: conf.stream !== false,
        }),
      });
      if (r.status === 404) { lastErr = new Error('404 接口不存在'); continue; }
      if (!r.ok) {
        const body = await r.text().catch(() => '');
        throw new Error(`${r.status} ${body.slice(0, 400)}`);
      }
      resolved.set(base, url);
      const ctype = (r.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/event-stream') && r.body) {
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let full = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() || '';
          for (const line of lines) {
            const s = line.trim();
            if (!s.startsWith('data:')) continue;
            const payload = s.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const j = JSON.parse(payload);
              const ch = j.choices && j.choices[0];
              const d = ch && (ch.delta || ch.message);
              const piece = d && (d.content || '');
              if (piece) { full += piece; onDelta(piece); }
            } catch (_) {}
          }
        }
        if (buf.trim().startsWith('data:')) {
          const payload = buf.trim().slice(5).trim();
          if (payload && payload !== '[DONE]') {
            try {
              const j = JSON.parse(payload);
              const piece = j.choices?.[0]?.delta?.content || '';
              if (piece) { full += piece; onDelta(piece); }
            } catch (_) {}
          }
        }
        return { text: full, url };
      }
      const j = await r.json();
      const text = j.choices?.[0]?.message?.content || j.choices?.[0]?.text || '';
      if (text) onDelta(text);
      return { text, url };
    } catch (e) {
      if (abortSignal && abortSignal.aborted) throw new Error('已取消');
      lastErr = e;
      if (/404/.test(String(e.message))) continue;
      throw e;
    } finally {
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr || new Error('API 未配置');
}

module.exports = { test, chat, candidates, normalize };
