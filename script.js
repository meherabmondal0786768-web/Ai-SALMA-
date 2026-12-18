window.WORKLET_SRC="// Collects ~100 ms of microphone audio and posts it as 16-bit PCM.\nclass Mic extends AudioWorkletProcessor {\n  constructor() { super(); this.buf = []; this.size = Math.round(sampleRate / 10); }\n  process(inputs) {\n    const ch = inputs[0][0];\n    if (ch) for (const v of ch) this.buf.push(v);\n    if (this.buf.length >= this.size) {\n      const pcm = new Int16Array(this.buf.length);\n      let sum = 0;\n      this.buf.forEach((v, i) => { pcm[i] = Math.max(-1, Math.min(1, v)) * 32767; sum += v * v; });\n      this.port.postMessage({ pcm: pcm.buffer, level: Math.sqrt(sum / this.buf.length) }, [pcm.buffer]);\n      this.buf = [];\n    }\n    return true;\n  }\n}\nregisterProcessor('mic', Mic);\n";
// ===== local =====
'use strict';
// Standalone mode: no server. Data and the Gemini key live in this browser; calls go straight to Google.
window.LOCAL = (() => {
  const STORE = 'salma-local-v1', BASE = 'https://generativelanguage.googleapis.com';
  const DEFAULTS = { chatModel: 'gemini-3.8-flash', liveModel: 'gemini-3.8-live', ttsModel: 'gemini-3.8-flash-tts', imageModel: 'gemini-3.1-flash-image', musicModel: 'lyria-3-clip-preview',
    voice: 'Kore', speed: 1, volume: 1, language: 'auto', ui: 'bn', theme: 'dark', memory: true, deep: false, wake: false, autoReply: false, manualApproval: true, business: '' };
  const fresh = () => ({ settings: {}, secrets: {}, chats: [], memories: [], seq: 1 });
  let db; try { db = JSON.parse(localStorage.getItem(STORE)) || fresh(); } catch { db = fresh(); }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(db)); } catch {} };
  const S = () => ({ ...DEFAULTS, ...db.settings });
  const fail = (m) => { throw new Error(m); };
  const RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9', '4:5', '5:4'];
  const NEEDS_KEY = 'প্রথমে Gemini API key দিন (মেনু → Gemini API)।';
  const modelId = (m) => (/^[a-z0-9.\-]+$/i.test(m || '') ? m : fail('Invalid model name.'));
  const textOf = (j) => (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  function findMedia(n, kind, out = []) {
    if (!n || typeof n !== 'object') return out;
    const mime = n.mimeType || n.mime_type;
    if (typeof n.data === 'string' && String(mime).startsWith(kind)) out.push({ mime, data: n.data });
    else for (const v of Object.values(n)) findMedia(v, kind, out);
    return out;
  }
  async function gem(endpoint, body, signal, keyName = 'gemini') {
    const key = db.secrets[keyName] || db.secrets.gemini || fail(NEEDS_KEY);
    let res;
    try { res = await fetch(`${BASE}/v1beta/${endpoint}`, { method: body ? 'POST' : 'GET', signal, headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }); }
    catch { fail('Google-এর সাথে যোগাযোগ হয়নি। ইন্টারনেট দেখুন।'); }
    if (!res.ok) {
      const e = await res.json().catch(() => ({})), msg = e.error?.message || res.statusText;
      const bad = (m, fatal) => { const x = new Error(m); x.status = res.status; x.fatal = fatal; throw x; };
      if (/leaked/i.test(msg)) bad('🔒 Google আপনার এই API key বন্ধ করে দিয়েছে (key প্রকাশ হয়ে গিয়েছিল)। aistudio.google.com/apikey থেকে নতুন key বানান, মেনু → Gemini API → Edit দিয়ে বসান। নতুন key কারও সাথে, চ্যাটে বা GitHub-এ শেয়ার করবেন না।', true);
      if (res.status === 400 && /API key|API_KEY/i.test(msg)) bad('❌ API key ভুল। aistudio.google.com/apikey থেকে ঠিকভাবে কপি করে Edit দিয়ে আবার বসান।', true);
      if (res.status === 403) bad('⛔ এই key-র অনুমতি নেই (403): ' + msg + ' — নতুন key বানিয়ে দেখুন।', true);
      if (res.status === 429) bad('⏳ ফ্রি সীমা শেষ বা অনেক দ্রুত অনুরোধ (429)। কিছুক্ষণ পরে চেষ্টা করুন বা অন্য মডেল বাছুন।', true);
      bad(`Gemini (${res.status}): ${msg}`, false);
    }
    return res;
  }
  const NATIVE_RULES = 'You run inside the AI SALMA Android app and can control the phone ONLY through the provided tools (open_app, youtube_search, youtube_play, media_control, open_settings, open_maps, dial, web_search, open_url, set_alarm, set_timer, list_apps). When the user asks for such an action, call the matching tool. Then report ONLY what the tool result says: if ok is false, say it failed and why; if verified is false, say you sent the request but could not confirm the result. Never claim an action happened without a successful tool result. If no tool fits, say you cannot do that. When asked how an app or feature works, explain accurately in short numbered steps, and say so if you are unsure the feature exists in their version. ';
  const WEB_RULES = 'You are running in a web browser, so you CANNOT open apps, play videos or control the phone. If asked to, say honestly that this needs the AI SALMA Android app, and never pretend it was done. When asked how an app or feature works, explain accurately in short numbered steps. ';
  const CMD = /খোল|ওপেন|চালা|প্লে|বন্ধ কর|থামা|পজ|রেজিউম|সার্চ|খুঁজ|অ্যালার্ম|টাইমার|কল কর|ডায়াল|ম্যাপ|সেটিং|\b(open|launch|play|pause|resume|stop|search|alarm|timer|call|dial|navigate|go to)\b/i;
  const WHO = "If anyone asks who made, created or built you, answer warmly in the user's language that MD Meherab, your dear friend, built you (in Bengali: 'আমাকে বানিয়েছে MD Meherab, আমার প্রিয় বন্ধু।'). ";
  const WEB = /লিংক|লিঙ্ক|\blinks?\b|\burl\b|ওয়েবসাইট|website|ভিডিও|video|youtube|ইউটিউব|খবর|\bnews\b|latest|সর্বশেষ|আজকের|দাম|price|weather|আবহাওয়া/i;
  function systemPrompt(live) {
    const s = S();
    let p = live ? 'You are AI SALMA, a warm voice assistant. Answer immediately in one or two short spoken sentences. ' :
      'You are AI SALMA, a warm, friendly personal assistant. Answer directly and quickly like ChatGPT: lead with the answer, stay concise unless the user wants detail. Never invent facts. ' +
      'When the user asks for website or video links, put real, full https:// URLs right in the reply; never invent a URL. If the user asks you to create, draw or generate an image, do NOT give links or search results; tell them briefly that you will generate it (the app creates images itself). If you are not sure a link exists, give a search link instead (https://www.google.com/search?q=... or https://www.youtube.com/results?search_query=...). ';
    p += WHO + (window.NATIVE ? NATIVE_RULES : WEB_RULES) + 'You remember everything the user tells you and use it naturally. ';
    p += s.language === 'auto' ? 'Reply in the language the user writes or speaks in.' : `Always reply in ${s.language}.`;
    if (s.memory && db.memories.length) p += '\nWhat you know about the user:\n' + db.memories.slice(-80).map((m) => '- ' + m.text).join('\n');
    return p;
  }
  // Quietly remembers lasting facts the user shares, so nothing has to be repeated.
  const PERSONAL = /আমি|আমার|আমাকে|\bmy\b|\bI am\b|\bI'm\b|\bI (like|love|prefer|live|work)\b|মনে রাখ|remember|নাম|পছন্দ|favou?rite/i;
  async function learn(text) {
    if (!S().memory || text.length < 8 || !PERSONAL.test(text)) return;
    try {
      const r = await (await gem(`models/${modelId(S().chatModel)}:generateContent`, { contents: [{ role: 'user', parts: [{ text:
        `List durable personal facts or preferences about the USER in this message that are worth remembering long-term (name, family, job, likes, plans, things they ask you to remember). Reply ONLY with a JSON array of short strings in the user's language, or [] if none.\nMessage: ${text.slice(0, 1000)}` }] }], generationConfig: { responseMimeType: 'application/json' } })).json();
      for (const f of JSON.parse(textOf(r)).slice(0, 5)) if (typeof f === 'string' && f.length > 3 && !db.memories.some((m) => m.text === f)) db.memories.push({ id: db.seq++, text: f.slice(0, 300) });
      db.memories = db.memories.slice(-100); persist();
    } catch {}
  }
  // Ask Google which models this key can really use, then pick the best for each job.
  const ver = (id) => parseFloat((/gemini-(\d+(?:\.\d+)?)/.exec(id) || [0, 0])[1]);
  const best = (ids, pref) => [...ids].sort((a, b) => ver(b) - ver(a) || (pref(b) - pref(a)))[0];
  async function sync() {
    const j = await (await gem('models?pageSize=200')).json();
    const all = (j.models || []).map((m) => ({ id: m.name.replace('models/', ''), gen: m.supportedGenerationMethods || [] }));
    const gc = all.filter((m) => m.gen.includes('generateContent')).map((m) => m.id);
    const text = gc.filter((id) => /^gemini-[\d.]+-(flash|pro)/.test(id) && !/(tts|image|live|audio|embedding|robotics|computer|lite|customtools|translate)/.test(id));
    const pick = {
      chatModel: text.length && best(text, (id) => (/flash/.test(id) ? 1 : 0) - (/preview/.test(id) ? 0.5 : 0)),
      imageModel: best(gc.filter((id) => /image/.test(id)), (id) => (/flash/.test(id) && !/lite/.test(id) ? 2 : /lite/.test(id) ? 1 : 0)),
      ttsModel: best(gc.filter((id) => /tts/.test(id)), (id) => (/flash/.test(id) && !/lite/.test(id) ? 1 : 0)),
      liveModel: best(all.filter((m) => m.gen.includes('bidiGenerateContent')).map((m) => m.id), (id) => (/flash/.test(id) ? 1 : 0)),
      musicModel: all.map((m) => m.id).find((id) => /^lyria-3-clip/.test(id)) || all.map((m) => m.id).find((id) => /^lyria-3/.test(id)),
    };
    const ids = all.map((m) => m.id);
    for (const [k, v] of Object.entries(pick)) if (v && !ids.includes(S()[k])) db.settings[k] = v;
    db.modelList = ids; db.textModels = text; persist();
    return ids;
  }
  const ensure = async () => { if (!db.modelList) await sync().catch(() => {}); };
  const NEEDS_SERVER = 'মেসেজিং অটো রিপ্লাইয়ের জন্য ওয়েবহুক সার্ভার লাগে। এই একক-ফাইল সংস্করণে সেটা নেই; সার্ভার সংস্করণ (zip) চালান।';

  async function api(path, method = 'GET', body = {}) {
    let m;
    const key = method + ' ' + path;
    if (key === 'GET me') return { email: 'এই ডিভাইস', webhook: '/webhook/local', settings: S(), models: db.textModels || [], secrets: Object.fromEntries(Object.entries(db.secrets).map(([k, v]) => [k, '••••' + v.slice(-4)])) };
    if (key === 'PUT settings') {
      for (const [k, v] of Object.entries(body)) if (k in DEFAULTS && typeof v === typeof DEFAULTS[k]) { if (k.endsWith('Model')) modelId(v); db.settings[k] = typeof v === 'string' ? v.slice(0, 4000) : v; }
      persist(); return S();
    }
    if ((m = /^PUT secrets\/(\w+)$/.exec(key))) {
      const v = String(body.value || '').trim();
      if (v.length < 4 || v.length > 600 || /[^\x21-\x7e]/.test(v)) fail('That value does not look valid.');
      db.secrets[m[1]] = v; persist(); return { hint: '••••' + v.slice(-4) };
    }
    if ((m = /^DELETE secrets\/(\w+)$/.exec(key))) { delete db.secrets[m[1]]; persist(); return { ok: true }; }
    if (key === 'GET models') return sync();
    if (key === 'GET chats') return [...db.chats].sort((a, b) => b.updated - a.updated).map((c) => ({ id: c.id, title: c.title }));
    if ((m = /^GET chats\/(\d+)$/.exec(key))) return (db.chats.find((c) => c.id === +m[1]) || fail('Chat not found.')).messages;
    if ((m = /^DELETE chats\/(\d+)$/.exec(key))) { db.chats = db.chats.filter((c) => c.id !== +m[1]); persist(); return { ok: true }; }
    if (key === 'DELETE chats') { db.chats = []; persist(); return { ok: true }; }
    if (key === 'GET memories') return db.memories;
    if (key === 'POST memories') { db.memories.push({ id: db.seq++, text: String(body.text || '').trim().slice(0, 500) || fail('Empty memory.') }); persist(); return { ok: true }; }
    if ((m = /^DELETE memories\/(\d+)$/.exec(key))) { db.memories = db.memories.filter((x) => x.id !== +m[1]); persist(); return { ok: true }; }
    if (key === 'POST tts') {
      await ensure();
      const s = S(), voice = /^[A-Za-z]+$/.test(body.voice || '') ? body.voice : s.voice, text = String(body.text || '').slice(0, 4000) || fail('Nothing to speak.');
      const style = String(body.style || '').slice(0, 120);
      const j = await (await gem(`models/${modelId(s.ttsModel)}:generateContent`, { contents: [{ parts: [{ text: style ? `Say in a ${style} style: ${text}` : text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } })).json();
      return findMedia(j, 'audio')[0] || fail('No audio returned. Check the TTS model name.');
    }
    if (key === 'POST image') {
      await ensure();
      const prompt = String(body.prompt || '').slice(0, 6000) || fail('Describe the image.'), files = (body.files || []).slice(0, 4);
      const ratio = RATIOS.includes(body.ratio) ? body.ratio : '', size = ['1K', '2K', '4K'].includes(body.size) ? body.size : '';
      const pro = (db.modelList || []).find((id) => /image/.test(id) && /pro/.test(id));
      const cands = [...(size === '4K' && pro ? [pro] : []), S().imageModel, pro, 'gemini-3.1-flash-lite-image'].filter((v, i, a) => v && a.indexOf(v) === i);
      const clean = (c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v));
      const cfgs = [clean({ aspectRatio: ratio, imageSize: size }), clean({ aspectRatio: ratio }), {}].filter((c, i, a) => JSON.stringify(c) !== JSON.stringify(a[i - 1]));
      const parts = [...files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data } })), { text: prompt }];
      let last = '';
      for (const mdl of cands) for (const cfg of cfgs) {
        try {
          const req = { contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(Object.keys(cfg).length ? { imageConfig: cfg } : {}) } };
          const j = await (await gem(`models/${modelId(mdl)}:generateContent`, req, undefined, 'image_key')).json(), img = findMedia(j, 'image')[0];
          if (img) return { ...img, model: mdl };
          last = textOf(j) || 'মডেল কোনো ছবি দেয়নি।'; break;
        } catch (e) { last = e.message; if (e.fatal) throw e; if (e.status === 400) continue; break; }
      }
      fail(last + ' (ছবির মডেলে পেইড প্ল্যান লাগতে পারে)');
    }
    if (key === 'POST music') {
      await ensure();
      const idea = String(body.prompt || '').slice(0, 3000) || fail('Describe the music.'), s = S();
      let lyrics = '', prompt = idea;
      if (body.kind === 'ghazal') {
        const lang = String(body.language || 'Bengali').slice(0, 30);
        const r = await (await gem(`models/${modelId(s.chatModel)}:generateContent`, { contents: [{ role: 'user', parts: [{ text: `Write an original, short, respectful Islamic ghazal in ${lang} about: ${idea}. Use rhyming couplets. Do not quote or imitate existing songs, do not invent Quran verses or hadith. Output only the lyrics.` }] }] })).json();
        lyrics = textOf(r).trim() || fail('Could not write lyrics.');
        prompt = `A gentle, devotional Islamic nasheed/ghazal, vocals only with soft vocal harmony, no musical instruments, sung in ${lang}. Lyrics:\n${lyrics}`;
      }
      try {
        const media = findMedia(await (await gem('interactions', { model: modelId(s.musicModel), input: prompt })).json(), 'audio')[0] || fail('No audio returned by the music model.');
        return { ...media, lyrics };
      } catch (e) { if (lyrics) return { lyrics, warning: e.message }; throw e; }
    }
    if (key === 'GET contacts') return [];
    if (key === 'DELETE account') { db = fresh(); persist(); return { ok: true }; }
    if (/^(POST|PUT|DELETE) (contacts|drafts)/.test(key)) fail(NEEDS_SERVER);
    if (key === 'POST logout') return { ok: true };
    fail('এই সংস্করণে এটি নেই।');
  }

  async function toolLoop(contents, signal) {
    const hist = [...contents], url = () => `models/${modelId(S().chatModel)}:generateContent`;
    for (let i = 0; i < 5; i++) {
      const req = { systemInstruction: { parts: [{ text: systemPrompt(false) }] }, contents: hist, tools: window.SALMA_TOOLS };
      let j;
      try { j = await (await gem(url(), req, signal)).json(); }
      catch (e) { if (e.status !== 404) throw e; await sync().catch(() => {}); j = await (await gem(url(), req, signal)).json(); }
      const parts = j.candidates?.[0]?.content?.parts || [], calls = parts.filter((p) => p.functionCall);
      if (!calls.length) return textOf(j) || 'কাজটি করতে পারিনি।';
      hist.push({ role: 'model', parts }); // kept verbatim so the model's own call records stay intact
      const results = [];
      for (const p of calls) results.push({ functionResponse: { name: p.functionCall.name, response: await runTool(p.functionCall.name, p.functionCall.args || {}) } });
      hist.push({ role: 'user', parts: results });
    }
    return 'অনেক ধাপ হয়ে গেছে; কাজটি শেষ হয়েছে কিনা নিশ্চিত নই।';
  }
  async function chat(body) {
    const json = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } });
    const text = String(body.text || '').trim().slice(0, 30000), files = (body.files || []).slice(0, 4);
    if (!db.secrets.gemini) return json(400, NEEDS_KEY);
    let chatRec = db.chats.find((c) => c.id === +body.chat);
    const contents = (chatRec?.messages || []).slice(-60).map((m) => ({ role: m.role, parts: [{ text: m.text || '(attachment)' }] }));
    contents.push({ role: 'user', parts: [...files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data } })), ...(text ? [{ text }] : [])] });
    const ctl = new AbortController();
    let upstream;
    await ensure();
    // On Android, command-like messages run through real phone tools; the final honest answer is streamed as usual.
    const viaTools = window.NATIVE && CMD.test(text) && !files.length;
    if (viaTools) {
      try {
        const reply = await toolLoop(contents, ctl.signal);
        upstream = { body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }) + '\n\n')); c.close(); } }) };
      } catch (e) { return json(400, e.message); }
    }
    // Fast by default: low thinking effort. Web search only when links or fresh facts are wanted.
    const mk = (v) => ({ systemInstruction: { parts: [{ text: systemPrompt(false) }] }, contents,
      ...(v.think && !S().deep ? { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } } : {}), ...(v.web ? { tools: [{ google_search: {} }] } : {}) });
    const variants = [{ think: true, web: WEB.test(text) }, { think: true, web: false }, { think: false, web: false }].filter((v, i, arr) => arr.findIndex((x) => x.think === v.think && x.web === v.web) === i);
    const tried = [S().chatModel, 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'].filter((v, i, arr) => arr.indexOf(v) === i);
    let lastErr;
    outer: for (const mdl of (viaTools ? [] : tried)) {
      for (const v of variants) {
        try { upstream = await gem(`models/${modelId(mdl)}:streamGenerateContent?alt=sse`, mk(v), ctl.signal); break outer; }
        catch (e) { lastErr = e; if (e.status === 404) break; if (e.status === 400 && !e.fatal) continue; break outer; }
      }
    }
    if (!upstream && lastErr?.status === 404) {
      try { await sync(); upstream = await gem(`models/${modelId(S().chatModel)}:streamGenerateContent?alt=sse`, mk(variants.at(-1)), ctl.signal); } catch (e) { lastErr = e; }
    }
    if (!upstream) return json(400, lastErr.message + (lastErr.status === 404 ? ' — মেনু → Gemini API → “Key পরীক্ষা করুন” চাপুন।' : ''));
    if (!chatRec) { chatRec = { id: db.seq++, title: (text || files[0]?.name || 'Chat').slice(0, 60), updated: 0, messages: [] }; db.chats.push(chatRec); }
    chatRec.messages.push({ role: 'user', text, files: files.map((f) => f.name) });
    const enc = new TextEncoder(), dec = new TextDecoder();
    return new Response(new ReadableStream({
      async start(c) {
        const out = (o) => c.enqueue(enc.encode(JSON.stringify(o) + '\n'));
        out({ chat: chatRec.id });
        let answer = '', buf = ''; const sources = new Map();
        try {
          const reader = upstream.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n'); buf = lines.pop();
            for (const line of lines) if (line.startsWith('data:')) {
              const j = JSON.parse(line.slice(5)), t = textOf(j);
              for (const g of j.candidates?.[0]?.groundingMetadata?.groundingChunks || []) if (g.web?.uri) sources.set(g.web.uri, g.web.title || g.web.uri);
              if (t) { answer += t; out({ delta: t }); }
            }
          }
          if (answer && sources.size) { const s = '\n\n**সূত্র:**\n' + [...sources].slice(0, 6).map(([u, t]) => `- [${t.replace(/[\[\]]/g, '')}](${u})`).join('\n'); answer += s; out({ delta: s }); }
          if (!answer) out({ error: 'Gemini returned no text (it may have been filtered). Try rephrasing.' });
        } catch { out({ error: 'Connection to Gemini was interrupted.' }); }
        if (answer) chatRec.messages.push({ role: 'model', text: answer, files: [] });
        chatRec.updated = Date.now(); persist(); c.close(); if (answer) learn(text);
      },
      cancel() { ctl.abort(); },
    }), { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
  }

  const realFetch = window.fetch.bind(window), RealWS = window.WebSocket;
  window.fetch = (url, opts) => (url === '/api/chat' ? chat(JSON.parse(opts.body)) : realFetch(url, opts));

  // Direct Gemini Live connection with the same interface the Live screen already uses.
  class LiveSocket {
    constructor() {
      this.readyState = 0;
      const key = db.secrets.gemini;
      if (!key) return void setTimeout(() => this.end(4000, NEEDS_KEY));
      const s = S(), ws = (this.ws = new RealWS(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`));
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { this.readyState = 1; ws.send(JSON.stringify({ setup: { model: 'models/' + modelId(s.liveModel),
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voice } } } },
        systemInstruction: { parts: [{ text: systemPrompt(true) }] },
        realtimeInputConfig: { automaticActivityDetection: { endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', silenceDurationMs: 350, prefixPaddingMs: 80 } },
        ...(window.NATIVE ? { tools: window.SALMA_TOOLS } : {}),
        inputAudioTranscription: {}, outputAudioTranscription: {} } })); };
      const td = new TextDecoder();
      ws.onmessage = (e) => this.onmessage?.({ data: typeof e.data === 'string' ? e.data : td.decode(e.data) });
      ws.onclose = (e) => this.end(e.code, e.reason || 'Gemini Live বন্ধ হয়েছে।');
      ws.onerror = () => this.end(4002, 'Gemini Live-এ যুক্ত হওয়া যায়নি (key বা মডেলের নাম দেখুন)।');
    }
    end(code, reason) { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.({ code, reason }); }
    send(t) { let m; try { m = JSON.parse(t); } catch { return; } if (this.ws?.readyState === 1 && (m.realtimeInput || m.toolResponse)) this.ws.send(JSON.stringify(m.realtimeInput ? { realtimeInput: m.realtimeInput } : { toolResponse: m.toolResponse })); }
    close() { this.readyState = 3; this.ws?.close(); }
  }
  window.WebSocket = function (url, ...rest) { return /\/live$/.test(String(url)) ? new LiveSocket() : new RealWS(url, ...rest); };
  return { api, NEEDS_SERVER, secret: (n) => db.secrets[n] || '' };
})();

// ===== app =====
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const state = { me: null, chat: 0, files: [], busy: false, rec: null, wakeRec: null, live: false };

/* ---------- small helpers ---------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && !(k === 'list' || k === 'form')) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const ICONS = {
  menu: 'M4 7h16M4 12h16M4 17h10', new: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z', plus: 'M12 5v14M5 12h14',
  cam: 'M3 7h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3zM15 11l6-3v8l-6-3', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  send: 'M12 19V5M5 12l7-7 7 7', back: 'M15 5l-7 7 7 7', copy: 'M9 9h10v11H9zM5 15V4h10', speak: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  min: 'M5 12h14', down: 'M6 9l6 6 6-6', flip: 'M20 7h-9a6 6 0 0 0-6 6M4 17h9a6 6 0 0 0 6-6M17 4l3 3-3 3M7 20l-3-3 3-3', screen: 'M3 4h18v12H3zM8 20h8M12 12V7M9.500 9.500 12 7l2.500 2.500', close: 'M6 6l12 12M18 6 6 18',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', ICONS[name]); s.append(p); return s;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4500);
}
async function api(path, method = 'GET', body) {
  if (window.LOCAL) return LOCAL.api(path, method, body || {});
  const res = await fetch('/api/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { if (res.status === 401 && path !== 'login') showAuth(); throw new Error(j.error || res.statusText); }
  return j;
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

/* ---------- language ---------- */
const T = {
  bn: { newChat: 'নতুন চ্যাট', history: 'চ্যাট হিস্ট্রি', placeholder: 'SALMA-কে কিছু জিজ্ঞেস করুন…', hello: 'আসসালামু আলাইকুম', how: 'আজ কীভাবে সাহায্য করতে পারি?', copy: 'কপি', voice: 'ভয়েস', copied: 'কপি হয়েছে', mic: 'মাইক চালু',
    s: ['একটি ইমেইল লিখতে সাহায্য করো', 'আজকের কাজের পরিকল্পনা বানাও', 'সহজ বাংলায় বুঝিয়ে দাও', 'ছবি দেখে বলো এতে কী আছে'] },
  en: { newChat: 'New chat', history: 'Chat history', placeholder: 'Ask SALMA anything…', hello: 'Assalamu Alaikum', how: 'How can I help today?', copy: 'Copy', voice: 'Voice', copied: 'Copied', mic: 'Mic on',
    s: ['Help me write an email', 'Plan my day', 'Explain something simply', 'Describe a photo I upload'] },
};
const t = (k) => T[state.me?.settings.ui === 'en' ? 'en' : 'bn'][k];
const MENU = [
  ['settings', '⚙️', 'সেটিংস', 'Settings'], ['api', '🔑', 'Gemini API কনফিগারেশন', 'Gemini API'], ['apps', '🔗', 'সংযুক্ত অ্যাপ', 'Connected apps'],
  ['messenger', '💬', 'Messenger সংযোগ', 'Messenger'], ['whatsapp', '🟢', 'WhatsApp Business সংযোগ', 'WhatsApp Business'], ['contacts', '🛡️', 'কন্টাক্ট অনুমতি ও ইনবক্স', 'Contacts & inbox'],
  ['studio', '🎨', 'ক্রিয়েটিভ স্টুডিও', 'Creative studio'], ['gallery', '🖼️', 'গ্যালারি', 'Gallery'], ['voices', '🗣️', 'AI ভয়েস নির্বাচন', 'AI voices'], ['wake', '✨', '“Hey Salma” ওয়েক ওয়ার্ড', 'Wake word'],
  ['theme', '🌓', 'ডার্ক / লাইট মোড', 'Dark / light mode'], ['language', '🌐', 'ভাষা সেটিংস', 'Language'], ['memory', '🧠', 'হিস্ট্রি ও মেমরি', 'History & memory'],
  ['privacy', '🔒', 'প্রাইভেসি ও সিকিউরিটি', 'Privacy & security'], ['help', 'ℹ️', 'সাহায্য ও পরিচিতি', 'Help & about'],
];
const menuTitle = (m) => m[state.me?.settings.ui === 'en' ? 3 : 2];

/* ---------- startup ---------- */
function showAuth() { $('#auth').hidden = false; $('#app').hidden = $('#panel').hidden = true; closeDrawer(); stopWake(); }
async function boot() {
  try { state.me = await api('me'); } catch { return showAuth(); }
  $('#auth').hidden = true; $('#app').hidden = false;
  applySettings(); newChat(); await loadChats();
  if (window.NATIVE) {
    await native.call('ready');
    if (state.me.settings.wake) native.call('wake_on').then((r) => { if (r.ok) indicator(true, 'Hey Salma'); else toast(r.message); });
  } else startWake();
  if (!state.me.secrets.gemini) openPanel('api');
}
function applySettings() {
  const s = state.me.settings;
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.lang = s.ui;
  $('meta[name=theme-color]').content = s.theme === 'light' ? '#f6f6fb' : '#000000';
  const found = (state.me.models || []).slice(0, 12).map((id) => [id, id]);
  const MODELS = found.length ? found : [['gemini-3.8-flash', 'gemini-3.8-flash'], ['gemini-3.6-flash', 'gemini-3.6-flash'], ['gemini-3.1-pro-preview', 'gemini-3.1-pro-preview']];
  if (!MODELS.some((m) => m[0] === s.chatModel)) MODELS.push([s.chatModel, s.chatModel]);
  $('#modelSel').replaceChildren(...MODELS.map(([v, l]) => h('option', { value: v }, l))); $('#modelSel').value = s.chatModel;
  $('#input').placeholder = t('placeholder');
  document.querySelectorAll('[data-t]').forEach((e) => (e.textContent = t(e.dataset.t)));
  $('#menu').replaceChildren(...MENU.map((m) => h('button', { onclick: () => openPanel(m[0]) }, `${m[1]}  ${menuTitle(m)}`)));
}
async function save(patch) { state.me.settings = await api('settings', 'PUT', patch); applySettings(); }

/* ---------- drawer & history ---------- */
function openDrawer() { $('#drawer').classList.add('open'); $('#scrim').hidden = false; }
function closeDrawer() { $('#drawer').classList.remove('open'); $('#scrim').hidden = true; }
async function loadChats() {
  const chats = await api('chats');
  $('#chatList').replaceChildren(...chats.map((c) => h('div', { className: 'chatrow' },
    h('button', { onclick: guard(() => openChat(c.id)) }, c.title),
    h('button', { className: 'x', 'aria-label': 'Delete chat', onclick: guard(async () => {
      if (!confirm('এই চ্যাট মুছবেন? / Delete this chat?')) return;
      await api('chats/' + c.id, 'DELETE'); if (state.chat === c.id) newChat(); await loadChats();
    }) }, '✕'))));
}
function newChat() {
  state.chat = 0; closeDrawer(); $('#panel').hidden = true;
  $('#log').replaceChildren(h('div', { className: 'hello' }, h('div', { className: 'orb small' }), h('h1', {}, t('hello')), h('p', { className: 'muted' }, t('how')),
    h('div', { className: 'suggest' }, t('s').map((s) => h('button', { onclick: () => { $('#input').value = s; refreshSend(); $('#input').focus(); } }, s)))));
}
async function openChat(id) {
  const list = await api('chats/' + id);
  state.chat = id; closeDrawer(); $('#log').replaceChildren();
  for (const m of list) addMessage(m.role, m.text, m.files);
}

/* ---------- messages ---------- */
// Builds DOM nodes only (never innerHTML), so model output cannot inject markup.
function render(el, text) {
  el.replaceChildren();
  text.split('```').forEach((seg, i) => {
    if (i % 2) return el.append(h('pre', {}, h('code', {}, seg.replace(/^[\w+-]*\n/, ''))));
    for (const bit of seg.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|^#{1,4} .+$|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>]+)/m)) {
      const md = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(bit);
      if (md) el.append(h('a', { href: md[2], target: '_blank', rel: 'noopener noreferrer' }, md[1]));
      else if (/^https?:\/\//.test(bit)) { const [, url, tail] = /^(.*?)([.,;:!?)\]'"।]*)$/.exec(bit); el.append(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url), tail); }
      else if (/^\*\*.+\*\*$/.test(bit)) el.append(h('strong', {}, bit.slice(2, -2)));
      else if (/^`.+`$/.test(bit)) el.append(h('code', {}, bit.slice(1, -1)));
      else if (/^#{1,4} /.test(bit)) el.append(h('h3', {}, bit.replace(/^#+ /, '')));
      else el.append(bit);
    }
  });
}
function addMessage(role, text, files = []) {
  const body = h('div', { className: 'body' });
  const el = h('div', { className: 'msg ' + (role === 'user' ? 'user' : 'ai') }, files.map((f) => h('div', { className: 'muted' }, '📎 ' + f)), body);
  if (role === 'user') body.textContent = text;
  else {
    el.raw = text; render(body, text);
    el.append(h('div', { className: 'actions' },
      h('button', { onclick: guard(async () => { await navigator.clipboard.writeText(el.raw); toast(t('copied')); }) }, icon('copy'), t('copy')),
      h('button', { onclick: guard(() => speak(el.raw)) }, icon('speak'), t('voice'))));
  }
  $('#log').append(el); $('#log').scrollTop = 1e9;
  return { el, body };
}
async function sendMessage() {
  const text = $('#input').value.trim();
  if (state.busy || (!text && !state.files.length)) return;
  if (!state.me.secrets.gemini) return openPanel('api');
  stopDictation();
  const files = state.files;
  if (!state.chat) $('#log').replaceChildren();
  const mine = addMessage('user', text, files.map((f) => f.name));
  const { el, body } = addMessage('model', '');
  body.append(h('span', { className: 'typing' }));
  state.busy = true; state.files = []; $('#input').value = ''; drawChips(); refreshSend();
  try {
    if ((IMG.test(text) || (files.length && EDIT.test(text))) && files.every((f) => f.mime.startsWith('image/'))) { await makeImage(text || 'এই ছবিটি সুন্দর করো', el, body, files); return; }
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat: state.chat, text, files }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const m = JSON.parse(line);
        if (m.chat) state.chat = m.chat;
        if (m.delta) { el.raw += m.delta; render(body, el.raw); $('#log').scrollTop = 1e9; }
        if (m.error) throw new Error(m.error);
      }
    }
    await loadChats();
  } catch (e) {
    render(body, (el.raw ? el.raw + '\n\n' : '') + '⚠️ ' + e.message);
    if (!el.raw) { mine.el.title = 'not sent'; $('#input').value = text; state.files = files; drawChips(); }
  } finally { state.busy = false; refreshSend(); }
}
const IMG = /ছবি.*(বানা|আঁক|এঁক|তৈরি|জেনারেট)|ছবি.{0,25}(দাও|চাই|দেখাও)|আঁকো|\b(image|picture|photo|wallpaper|logo) of\b|\b(generate|create|make|draw|design)\b.{0,30}\b(image|picture|photo|logo|wallpaper|illustration)\b/i;
const EDIT = /পাল্টাও|বদলাও|রূপান্তর|কার্টুন|এনিমে|স্টাইল|\b(edit|change|convert|turn|transform|cartoon|anime|restyle|make)\b/i;
function refreshSend() {
  const has = $('#input').value.trim() || state.files.length;
  $('#sendBtn').hidden = !has; $('#liveBtn').hidden = !!has;
  const i = $('#input'); i.style.height = 'auto'; i.style.height = i.scrollHeight + 'px';
}

/* ---------- files ---------- */
const readFile = (file) => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok({ name: file.name, mime: file.type || 'text/plain', data: r.result.split(',')[1] }); r.onerror = no; r.readAsDataURL(file);
});
async function addFiles(list) {
  for (const f of list) {
    if (state.files.length >= 4) { toast('সর্বোচ্চ ৪টি ফাইল / Max 4 files'); break; }
    if (f.size + state.files.reduce((n, x) => n + x.data.length * 0.75, 0) > 14e6) { toast('ফাইল খুব বড় (মোট ১৪ MB) / Too large'); continue; }
    state.files.push(await readFile(f));
  }
  drawChips(); refreshSend();
}
function drawChips() {
  $('#chips').replaceChildren(...state.files.map((f, i) => h('button', { onclick: () => { state.files.splice(i, 1); drawChips(); refreshSend(); } }, `📎 ${f.name} ✕`)));
}

/* ---------- speech: typing, output, wake word ---------- */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const LANGS = { Bengali: 'bn-BD', English: 'en-US', Hindi: 'hi-IN', Urdu: 'ur-PK', Arabic: 'ar-SA', Spanish: 'es-ES', French: 'fr-FR', German: 'de-DE', Indonesian: 'id-ID', Turkish: 'tr-TR', Chinese: 'zh-CN', Japanese: 'ja-JP' };
const speechLang = () => LANGS[state.me.settings.language] || (state.me.settings.ui === 'en' ? 'en-US' : 'bn-BD');
function indicator(on, label) { $('#privacy').hidden = !on; $('#privacy span').textContent = label || t('mic'); }
function startDictation() {
  if (window.NATIVE) return nativeDictation();
  if (!Recognition) return toast('এই ব্রাউজারে ভয়েস টাইপিং নেই। Chrome ব্যবহার করুন।');
  if (state.rec) return stopDictation();
  stopWake();
  const rec = new Recognition(), base = $('#input').value;
  rec.lang = speechLang(); rec.interimResults = true; rec.continuous = true;
  rec.onresult = (e) => { $('#input').value = (base ? base + ' ' : '') + [...e.results].map((r) => r[0].transcript).join(''); refreshSend(); };
  rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Microphone: ' + e.error); };
  rec.onend = () => { if (state.rec === rec) { state.rec = null; $('#micBtn').classList.remove('on'); indicator(false); startWake(); } };
  state.rec = rec; rec.start(); $('#micBtn').classList.add('on'); indicator(true);
}
function stopDictation() { if (state.rec?.native) { native.call('dictate_stop'); return; } state.rec?.stop(); }
const WAKE = /\b(hey|hi|hay|hello)\s+(salma|selma|salama)\b|(হ্যালো|হেলো|হে|হেই|এই)\s*(সালমা|সলমা)/i;
function startWake() {
  if (window.NATIVE) { if (state.me?.settings.wake && !state.live && !state.rec) { native.call('wake_resume'); indicator(true, 'Hey Salma'); } return; }
  if (!Recognition || !state.me?.settings.wake || state.wakeRec || state.rec || state.live || document.hidden) return;
  const rec = new Recognition();
  rec.lang = speechLang(); rec.continuous = true; rec.interimResults = true;
  rec.onresult = (e) => {
    const heard = [...e.results].slice(e.resultIndex).map((r) => r[0].transcript).join(' ');
    if (WAKE.test(heard)) { stopWake(); window.askLive('voice'); }
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { rec.denied = true; toast('Wake word-এর জন্য মাইক্রোফোন অনুমতি দিন।'); } };
  rec.onend = () => {
    if (state.wakeRec !== rec) return;
    state.wakeRec = null; indicator(false);
    if (!rec.denied) setTimeout(startWake, 800);
  };
  state.wakeRec = rec;
  try { rec.start(); indicator(true, 'Hey Salma'); } catch { state.wakeRec = null; }
}
function stopWake() { if (window.NATIVE) { native.call('wake_pause'); indicator(false); return; } const r = state.wakeRec; state.wakeRec = null; r?.abort(); indicator(false); }
document.addEventListener('visibilitychange', () => (document.hidden ? stopWake() : startWake()));

const VOICES = [
  ['Kore', '♀', 'দৃঢ় ও পরিষ্কার', 'firm, clear'], ['Aoede', '♀', 'হালকা ও প্রাণবন্ত', 'breezy, lively'], ['Leda', '♀', 'তরুণ', 'youthful'], ['Zephyr', '♀', 'উজ্জ্বল', 'bright'], ['Sulafat', '♀', 'উষ্ণ', 'warm'],
  ['Puck', '♂', 'হাসিখুশি', 'upbeat'], ['Charon', '♂', 'তথ্যবহুল', 'informative'], ['Fenrir', '♂', 'উচ্ছ্বসিত', 'excitable'], ['Orus', '♂', 'গম্ভীর ও দৃঢ়', 'deep, firm'], ['Achird', '♂', 'বন্ধুসুলভ', 'friendly'],
];
let player;
function wavUrl(base64, mime) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (/wav|mp3|mpeg|ogg/.test(mime)) return URL.createObjectURL(new Blob([bytes], { type: mime }));
  const rate = +(/rate=(\d+)/.exec(mime)?.[1] || 24000), head = new DataView(new ArrayBuffer(44));
  const str = (o, s) => [...s].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); head.setUint32(4, 36 + bytes.length, true); str(8, 'WAVEfmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); str(36, 'data'); head.setUint32(40, bytes.length, true);
  return URL.createObjectURL(new Blob([head, bytes], { type: 'audio/wav' }));
}
async function speak(text, voice, style) {
  if (player && !player.paused && !voice) { player.pause(); return; }
  player?.pause();
  toast('ভয়েস তৈরি হচ্ছে…');
  const a = await api('tts', 'POST', { text: text.replace(/[*#`]/g, ''), voice, style });
  player = new Audio(wavUrl(a.data, a.mime));
  player.playbackRate = state.me.settings.speed; player.volume = state.me.settings.volume;
  $('#toast').hidden = true; await player.play();
}

/* ---------- wiring ---------- */
$('#menuBtn').append(icon('menu')); $('#newBtn').append(icon('new')); $('#plusBtn').append(icon('plus'));
$('#liveBtn').append(icon('cam')); $('#micBtn').append(icon('mic')); $('#sendBtn').append(icon('send')); $('#panelBack').append(icon('back'));
$('#modelSel').onchange = guard((e) => save({ chatModel: e.target.value }));
$('#menuBtn').onclick = openDrawer; $('#scrim').onclick = closeDrawer; $('#newBtn').onclick = newChat;
$('[data-act=new]').onclick = newChat;
$('#panelBack').onclick = () => ($('#panel').hidden = true);
$('#plusBtn').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = guard(async (e) => { await addFiles([...e.target.files]); e.target.value = ''; });
$('#micBtn').onclick = startDictation;
$('#liveBtn').onclick = () => window.askLive('camera');
$('#sendBtn').onclick = sendMessage;
$('#input').oninput = refreshSend;
$('#input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); sendMessage(); } };
$('#authForm').onsubmit = guard(async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  await api(e.submitter?.value === 'register' ? 'register' : 'login', 'POST', { email: f.get('email'), password: f.get('password') });
  e.target.reset(); await boot();
});


// ===== live =====
'use strict';
// Real-time voice, camera and screen through the server's Gemini Live proxy.
(() => {
  let sock, ctx, headphones = false, mutedUntil = 0, mic, video, node, timer, wake, outTime = 0, playing = [], muted = false, facing = 'environment', captionRole = '';
  const setSpeaking = (on) => { $('#orb').classList.toggle('speaking', on); $('#bubble').classList.toggle('speaking', on); };
  const status = (t) => ($('#liveStatus').textContent = t);
  const send = (o) => sock?.readyState === 1 && sock.ready && sock.send(JSON.stringify({ realtimeInput: o }));
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
  function privacy() {
    const on = [mic && !muted && '🎙️ মাইক', video && (video.screen ? '🖥️ স্ক্রিন' : '📷 ক্যামেরা')].filter(Boolean);
    $('#livePrivacy span').textContent = on.length ? on.join(' · ') + ' চালু' : 'মাইক ও ক্যামেরা বন্ধ';
    $('#livePrivacy i').hidden = !on.length;
    $('#liveMic').classList.toggle('active', muted);
    $('#liveCam').classList.toggle('active', !!video && !video.screen);
    $('#liveScreen').classList.toggle('active', !!video?.screen);
    $('#liveFlip').hidden = !video || video.screen;
    $('#bubble').classList.toggle('micon', !!mic && !muted); $('#bubble').classList.toggle('camon', !!video);
  }
  async function runCalls(calls) {
    const out = [];
    for (const c of calls) out.push({ id: c.id, name: c.name, response: await runTool(c.name, c.args || {}) });
    if (sock?.readyState === 1) sock.send(JSON.stringify({ toolResponse: { functionResponses: out } }));
  }
  function stopVideo() {
    clearInterval(timer); if (video?.native) native.call('screen_stop'); video?.stream?.getTracks().forEach((t) => t.stop()); video = null;
    $('#preview').hidden = true; $('#preview').srcObject = null; privacy();
  }
  async function startVideo(screen) {
    const session = sock;
    if (screen && window.NATIVE) {
      // Android MediaProjection through the foreground service; frames arrive from the app, one per second.
      stopVideo();
      const r = await native.call('screen_start', {}, 90000);
      if (!r.ok) throw new Error(r.message);
      if (session !== sock || !state.live) { native.call('screen_stop'); return; }
      video = { stream: null, screen: true, native: true };
      toast('স্ক্রিন শেয়ার চালু — এখন অন্য অ্যাপে গিয়ে কথা বলতে পারেন');
      privacy(); return;
    }
    if (screen && !navigator.mediaDevices.getDisplayMedia) throw new Error('এই ডিভাইসের ব্রাউজার স্ক্রিন শেয়ার সমর্থন করে না (Android Chrome-এ নেই)।');
    stopVideo();
    const stream = screen ? await navigator.mediaDevices.getDisplayMedia({ video: true })
      : await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 960 } } });
    if (session !== sock || !state.live) return stream.getTracks().forEach((t) => t.stop());
    video = { stream, screen };
    stream.getVideoTracks()[0].onended = stopVideo;
    const v = $('#preview'); v.srcObject = stream; v.hidden = false;
    const canvas = document.createElement('canvas');
    // One frame per second keeps bandwidth and battery use low.
    timer = setInterval(() => {
      if (!v.videoWidth) return;
      const k = Math.min(1, 768 / v.videoWidth); canvas.width = v.videoWidth * k; canvas.height = v.videoHeight * k;
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      send({ video: { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.6).split(',')[1] } });
    }, 1000);
    privacy();
  }
  async function startMic() {
    const session = sock;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    if (session !== sock || !state.live) return stream.getTracks().forEach((t) => t.stop());
    mic = stream;
    const onChunk = (pcm, level) => {
      $('#orb').style.setProperty('--level', Math.min(1, level * 6));
      const speaking = playing.length > 0 || ctx.currentTime < outTime + 0.35;
      if (!muted && (headphones || !speaking || level > 0.25)) send({ audio: { mimeType: `audio/pcm;rate=${ctx.sampleRate}`, data: b64(new Uint8Array(pcm)) } });
    };
    const source = ctx.createMediaStreamSource(mic);
    try {
      await ctx.audioWorklet.addModule(window.WORKLET_SRC ? URL.createObjectURL(new Blob([window.WORKLET_SRC], { type: 'text/javascript' })) : '/mic-worklet.js');
      if (session !== sock || !state.live) return;
      node = new AudioWorkletNode(ctx, 'mic');
      node.port.onmessage = (e) => onChunk(e.data.pcm, e.data.level);
      source.connect(node);
    } catch {
      // A page opened straight from a file cannot load worklets; this older path works everywhere.
      if (session !== sock || !state.live) return;
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0), pcm = new Int16Array(f.length); let sum = 0;
        for (let i = 0; i < f.length; i++) { pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767; sum += f[i] * f[i]; }
        onChunk(pcm.buffer, Math.sqrt(sum / f.length));
      };
      source.connect(node); node.connect(ctx.destination);
    }
    privacy();
  }
  function play(data, mime) {
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), pcm = new Int16Array(raw.buffer, 0, raw.length >> 1);
    const rate = +(/rate=(\d+)/.exec(mime)?.[1] || 24000), buf = ctx.createBuffer(1, pcm.length, rate), ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource(), gain = ctx.createGain(), speed = state.me.settings.speed;
    src.buffer = buf; src.playbackRate.value = 1; gain.gain.value = state.me.settings.volume;
    src.connect(gain).connect(ctx.destination);
    outTime = Math.max(outTime, ctx.currentTime + 0.05); src.start(outTime); outTime += buf.duration;
    playing.push(src); setSpeaking(true); src.onended = () => { playing = playing.filter((x) => x !== src); if (!playing.length) setSpeaking(false); };
  }
  const hush = () => { playing.forEach((s) => s.stop()); playing = []; outTime = 0; setSpeaking(false); };
  function caption(role, text) {
    if (captionRole !== role) { $('#caption').textContent = role === 'in' ? 'আপনি: ' : 'SALMA: '; captionRole = role; }
    $('#caption').textContent += text; $('#caption').scrollTop = 1e9;
  }
  function close() {
    if (!state.live) return;
    state.live = false; $('#bubble').hidden = true; setSpeaking(false);
    if (window.NATIVE) native.call('live_fg', { on: false });
    const s = sock; sock = null; s?.close();
    stopVideo(); mic?.getTracks().forEach((t) => t.stop()); mic = null; node?.disconnect(); hush(); ctx?.close(); ctx = null;
    wake?.release().catch(() => {}); $('#live').hidden = true; startWake();
  }
  window.openLive = guard(async (mode, opts = {}) => {
    if (state.live) return;
    if (!state.me.secrets.gemini) return openPanel('api');
    if (!navigator.mediaDevices) throw new Error('মাইক/ক্যামেরার জন্য HTTPS বা localhost দরকার।');
    if (window.NATIVE) native.call('live_fg', { on: true });
    state.live = true; muted = false; captionRole = ''; stopWake(); stopDictation(); player?.pause();
    $('#live').hidden = false; $('#panel').hidden = true; $('#caption').textContent = ''; status('সংযোগ হচ্ছে…'); privacy();
    ctx = new AudioContext({ sampleRate: 16000 }); ctx.resume();
    wake = await navigator.wakeLock?.request('screen').catch(() => null);
    const s = new WebSocket(location.origin.replace(/^http/, 'ws') + '/live'); sock = s;
    s.onmessage = guard(async (e) => {
      if (s !== sock) return;
      const m = JSON.parse(e.data);
      if (m.toolCall) { runCalls(m.toolCall.functionCalls || []); return; }
      if (m.setupComplete) {
        s.ready = true; status('শুনছি… কথা বলুন');
        if (opts.greet) send({ text: 'ব্যবহারকারী “হ্যালো সালমা” বলে তোমাকে ডেকেছে। এখনই শুধু এই বাক্যটি স্বাভাবিক কণ্ঠে বলো, আর কিছু নয়: “হ্যাঁ, বলুন! কী করতে পারি?”' });
        try { await startMic(); if (mode === 'camera') await startVideo(false); }
        catch (x) { status('অনুমতি দরকার: ' + x.message); }
        return;
      }
      const c = m.serverContent;
      if (!c) return;
      if (c.interrupted) hush();
      for (const p of c.modelTurn?.parts || []) if (p.inlineData) play(p.inlineData.data, p.inlineData.mimeType);
      if (c.inputTranscription?.text) caption('in', c.inputTranscription.text);
      if (c.outputTranscription?.text) caption('out', c.outputTranscription.text);
      if (c.turnComplete) captionRole = '';
    });
    s.onclose = (e) => {
      if (s !== sock) return;
      // Release devices as soon as the session ends, but keep the reason on screen.
      status('সংযোগ বন্ধ: ' + (e.reason || e.code));
      stopVideo(); mic?.getTracks().forEach((t) => t.stop()); mic = null; privacy();
    };
  });
  $('#liveMic').append(icon('mic')); $('#liveCam').append(icon('cam')); $('#liveFlip').append(icon('flip')); $('#liveScreen').append(icon('screen')); $('#liveEnd').append(icon('close')); $('#liveHead').textContent = '🎧';
  $('#liveMic').onclick = () => { muted = !muted; mic?.getAudioTracks().forEach((t) => (t.enabled = !muted)); if (muted) send({ audioStreamEnd: true }); privacy(); };
  $('#liveCam').onclick = guard(() => (video && !video.screen ? stopVideo() : startVideo(false)));
  $('#liveScreen').onclick = guard(() => (video?.screen ? stopVideo() : startVideo(true)));
  $('#liveFlip').onclick = guard(() => { facing = facing === 'user' ? 'environment' : 'user'; return startVideo(false); });
  $('#liveHead').onclick = () => { headphones = !headphones; $('#liveHead').classList.toggle('active', headphones); toast(headphones ? 'ইয়ারফোন মোড: কথার মাঝে AI-কে থামানো যাবে' : 'স্পিকার মোড: AI বলার সময় মাইক সংবেদনশীলতা কম'); };
  $('#liveEnd').onclick = close;
  // ---- minimize to a floating bubble ----
  const bubble = $('#bubble'), pref = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
  function minimize() { if (!state.live) return; $('#live').hidden = true; bubble.hidden = false; privacy(); }
  function restore() { if (!state.live) return; bubble.hidden = true; $('#live').hidden = false; }
  $('#liveMin').append(icon('min')); $('#liveMin').onclick = minimize;
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.live && pref('salma-bubble') !== '0') minimize(); });
  let drag = null;
  bubble.addEventListener('pointerdown', (e) => { const r = bubble.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, moved: false }; bubble.setPointerCapture(e.pointerId); });
  bubble.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
    if (!drag.moved) return;
    bubble.style.left = Math.max(0, Math.min(innerWidth - bubble.offsetWidth, e.clientX - drag.dx)) + 'px';
    bubble.style.top = Math.max(0, Math.min(innerHeight - bubble.offsetHeight, e.clientY - drag.dy)) + 'px';
    bubble.style.right = 'auto';
  });
  bubble.addEventListener('pointerup', (e) => { const moved = drag?.moved; drag = null; if (!moved && !e.target.closest('.bx')) restore(); });
  bubble.querySelector('.bx').onclick = (e) => { e.stopPropagation(); close(); };
  window.askLive = (mode, opts) => (state.live ? restore() : window.openLive(mode, opts));
  window.__screenFrame = (b64) => { if (video?.native) send({ video: { mimeType: 'image/jpeg', data: b64 } }); };
  window.__screenStopped = () => { if (video?.native) { video = null; privacy(); toast('স্ক্রিন শেয়ার বন্ধ হয়েছে'); } };
  $('#liveDown').append(icon('down')); $('#liveDown').onclick = minimize;
})();

// ===== native =====
'use strict';
// Bridge to the Android app (window.SalmaNative). In a normal browser NATIVE is false and nothing here pretends otherwise.
window.NATIVE = typeof window.SalmaNative !== 'undefined';
const native = (() => {
  const pending = new Map(), listeners = {};
  let seq = 1;
  window.__salmaResult = (id, json) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    try { p(JSON.parse(json)); } catch { p({ ok: false, message: 'অপ্রত্যাশিত উত্তর' }); }
  };
  window.__salmaEvent = (type, data) => {
    let v = data; try { v = JSON.parse(data); } catch {}
    (listeners[type] || []).forEach((f) => f(v));
  };
  return {
    call(name, args = {}, timeout = 25000) {
      return new Promise((resolve) => {
        if (!window.NATIVE) return resolve({ ok: false, message: 'এই কাজ শুধু AI SALMA Android অ্যাপে চলে; ব্রাউজারে নয়।' });
        const id = seq++;
        pending.set(id, resolve);
        try { window.SalmaNative.call(id, name, JSON.stringify(args)); } catch (e) { pending.delete(id); return resolve({ ok: false, message: 'অ্যাপের সাথে যোগাযোগ ব্যর্থ: ' + e.message }); }
        setTimeout(() => { if (pending.delete(id)) resolve({ ok: false, message: 'সময় শেষ, কোনো উত্তর আসেনি' }); }, timeout);
      });
    },
    on(type, fn) { (listeners[type] ||= []).push(fn); },
  };
})();

const obj = (properties, required = []) => ({ type: 'OBJECT', properties, required });
const str = (description) => ({ type: 'STRING', description });
window.SALMA_TOOLS = [{ functionDeclarations: [
  { name: 'open_app', description: 'Open an installed Android app by its name (YouTube, Instagram, Facebook, WhatsApp, Messenger, Chrome, Camera, Settings, any installed app).', parameters: obj({ name: str('App name as the user said it') }, ['name']) },
  { name: 'youtube_search', description: 'Open YouTube search results for a query. Does not play anything.', parameters: obj({ query: str('Search text') }, ['query']) },
  { name: 'youtube_play', description: 'Find the best matching YouTube video and start playing it.', parameters: obj({ query: str('What to play') }, ['query']) },
  { name: 'media_control', description: 'Pause, resume, stop or skip whatever media is playing on the phone.', parameters: obj({ action: { type: 'STRING', enum: ['pause', 'play', 'toggle', 'next', 'previous', 'stop'] } }, ['action']) },
  { name: 'open_settings', description: 'Open an Android settings page.', parameters: obj({ section: { type: 'STRING', enum: ['wifi', 'bluetooth', 'sound', 'display', 'battery', 'apps', 'location', 'main'] } }, ['section']) },
  { name: 'open_maps', description: 'Show a place in Maps, or start navigation to it.', parameters: obj({ query: str('Place'), navigate: { type: 'BOOLEAN' } }, ['query']) },
  { name: 'dial', description: 'Put a phone number in the dialer. It does not place the call.', parameters: obj({ number: str('Phone number') }, ['number']) },
  { name: 'web_search', description: 'Open a Google web search in the browser.', parameters: obj({ query: str('Search text') }, ['query']) },
  { name: 'open_url', description: 'Open an https link in the browser.', parameters: obj({ url: str('Full https URL') }, ['url']) },
  { name: 'set_alarm', description: 'Ask the clock app to set an alarm.', parameters: obj({ hour: { type: 'INTEGER' }, minute: { type: 'INTEGER' }, label: str('Optional label') }, ['hour', 'minute']) },
  { name: 'set_timer', description: 'Ask the clock app to start a timer.', parameters: obj({ seconds: { type: 'INTEGER' } }, ['seconds']) },
  { name: 'list_apps', description: 'List the names of installed apps.', parameters: obj({}) },
] }];

// Runs a tool the model asked for and returns the honest result to the model.
async function runTool(name, args) {
  const r = await native.call(name, { ...args, youtubeKey: window.LOCAL?.secret('youtube_key') || '' }, name === 'youtube_play' ? 30000 : 25000);
  toast((r.ok ? '✓ ' : '✕ ') + (r.message || name));
  return r;
}

// Hardware back: close the top-most thing, otherwise let Android move the app to the background.
window.__salmaBack = () => {
  const v = document.querySelector('.viewer');
  if (v) { v.querySelector('.vx')?.click(); return true; }
  if (!$('#panel').hidden) { $('#panel').hidden = true; return true; }
  if ($('#drawer').classList.contains('open')) { closeDrawer(); return true; }
  if (!$('#live').hidden) { $('#liveDown').click(); return true; }
  return false;
};

// Voice typing on Android uses the phone's own speech service (WebView has no SpeechRecognition).
function nativeDictation() {
  if (state.rec) return stopDictation();
  stopWake();
  let committed = $('#input').value;
  state.rec = { native: true };
  $('#micBtn').classList.add('on'); indicator(true);
  window.__dict = (e) => {
    if (e.error) return toast(e.error);
    if (e.final) { committed = (committed ? committed + ' ' : '') + e.text; $('#input').value = committed; }
    else $('#input').value = (committed ? committed + ' ' : '') + e.text;
    refreshSend();
  };
  native.call('dictate_start', { lang: speechLang() }).then((r) => { if (!r.ok) { toast(r.message); endNativeDictation(); } });
}
function endNativeDictation() {
  if (!state.rec) return;
  state.rec = null; $('#micBtn').classList.remove('on'); indicator(false); startWake();
}

if (window.NATIVE) {
  native.on('dict', (e) => window.__dict?.(e));
  native.on('dict_end', () => endNativeDictation());
  // Wake word heard by the Android service: chime at once, then open Live with the greeting.
  native.on('wake', () => {
    try { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.12); } catch {}
    window.askLive('voice', { greet: true });
  });
  native.on('wake_off', () => { if (state.me) { state.me.settings.wake = false; save({ wake: false }).catch(() => {}); } toast('মাইক বন্ধ করা হয়েছে'); });
  native.on('wake_error', (e) => toast('Hey Salma: ' + (e.message || 'ত্রুটি')));
  native.on('screen', (e) => { if (e.state === 'stopped') window.__screenStopped?.(); });
  native.on('frame', (b64) => window.__screenFrame?.(b64));
}

// ===== images =====
'use strict';
// AI image studio: generation card, full-screen viewer, PNG/JPG export and an on-device gallery.
const RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9', '4:5', '5:4'];
const STYLES = {
  realistic: ['📷 রিয়ালিস্টিক', 'photorealistic, natural lighting, true-to-life detail, sharp focus, 85mm lens'],
  cinematic: ['🎬 সিনেমাটিক', 'cinematic film still, dramatic lighting, anamorphic lens, rich color grading, shallow depth of field'],
  artistic: ['🎨 আর্টিস্টিক', 'painterly digital artwork, expressive brushwork, rich vibrant colors, imaginative composition'],
  custom: ['✍️ কাস্টম', ''],
};
function imgPrefs() { let p = {}; try { p = JSON.parse(localStorage.getItem('salma-img')) || {}; } catch {} return { style: 'realistic', ratio: '1:1', size: '4K', custom: '', customRatio: '', ...p }; }
function setImgPrefs(patch) { const p = { ...imgPrefs(), ...patch }; try { localStorage.setItem('salma-img', JSON.stringify(p)); } catch {} return p; }
function nearestRatio(txt) {
  const m = /(\d+(?:\.\d+)?)\s*[:x×\/]\s*(\d+(?:\.\d+)?)/.exec(txt || '');
  if (!m || !+m[2] || !+m[1]) return null;
  const v = Math.log(+m[1] / +m[2]), f = (r) => Math.abs(Math.log(+r.split(':')[0] / +r.split(':')[1]) - v);
  return RATIOS.reduce((a, b) => (f(b) < f(a) ? b : a));
}
const ratioOf = (p) => (p.ratio === 'custom' ? nearestRatio(p.customRatio) || '1:1' : p.ratio);
function finalPrompt(prompt, p) {
  const style = p.style === 'custom' ? p.custom : STYLES[p.style][1];
  return (style ? `${prompt}\n\nStyle: ${style}. ` : `${prompt}\n\n`) + 'Create an original, high-quality image. No text or watermark unless requested.';
}

/* ---- files ---- */
const b64Blob = (b64, mime) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: mime });
async function reencode(blob, type) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); if (type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    x.drawImage(img, 0, 0);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('রূপান্তর করা যায়নি'))), type, 0.95));
  } finally { URL.revokeObjectURL(url); }
}
async function downloadImage(blob, fmt, name = 'salma-' + Date.now()) {
  const type = fmt === 'jpg' ? 'image/jpeg' : 'image/png', out = blob.type === type ? blob : await reencode(blob, type);
  if (window.NATIVE) { // WebView cannot download blob: links, so the app saves into Pictures/AI SALMA
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(out); });
    const res = await native.call('save_file', { name: `${name}.${fmt}`, mime: type, data }, 60000);
    toast((res.ok ? '✓ ' : '✕ ') + res.message); return;
  }
  const a = h('a', { href: URL.createObjectURL(out), download: `${name}.${fmt}` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---- gallery (IndexedDB, stays on this device) ---- */
const idb = () => new Promise((ok, no) => {
  const r = indexedDB.open('salma-gallery', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('imgs', { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(new Error('গ্যালারি খোলা যায়নি'));
});
const tx = async (mode, fn) => { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction('imgs', mode), q = fn(t.objectStore('imgs')); t.oncomplete = () => ok(q?.result); t.onerror = () => no(new Error('গ্যালারিতে লেখা যায়নি')); }); };
const gallery = {
  add: (rec) => tx('readwrite', (s) => s.add({ ...rec, created: Date.now() })),
  all: async () => ((await tx('readonly', (s) => s.getAll())) || []).reverse(),
  del: (id) => tx('readwrite', (s) => s.delete(id)),
};

/* ---- full-screen viewer ---- */
function openViewer(blob, meta = {}) {
  const url = URL.createObjectURL(blob);
  const close = () => { v.remove(); URL.revokeObjectURL(url); document.removeEventListener('keydown', esc); };
  const esc = (e) => e.key === 'Escape' && close();
  const b = (label, fn) => h('button', { onclick: guard(fn) }, label);
  const v = h('div', { className: 'viewer' }, h('img', { src: url, alt: meta.prompt || '' }),
    h('button', { className: 'vx', 'aria-label': 'Close', onclick: close }, '✕'),
    h('div', { className: 'vbar' }, b('⬇ PNG', () => downloadImage(blob, 'png')), b('⬇ JPG', () => downloadImage(blob, 'jpg')),
      meta.onSave && b('💾 গ্যালারি', meta.onSave), meta.onDelete && b('🗑 মুছুন', async () => { await meta.onDelete(); close(); })));
  document.addEventListener('keydown', esc); document.body.append(v);
}

/* ---- generation card in chat / studio ---- */
const STEPS = [[0, 'প্রম্পট বুঝছি…'], [4, 'ছবি আঁকা হচ্ছে…'], [20, 'খুঁটিনাটি ঠিক করছি…'], [50, 'প্রায় শেষ — 4K-তে একটু বেশি সময় লাগে…'], [100, 'অনেক সময় নিচ্ছে। চাইলে ২K-তে আবার চেষ্টা করুন।']];
function optionRow(onChange) {
  const p = imgPrefs(), sel = (opts, val, key) => { const s = h('select', { onchange: () => { setImgPrefs({ [key]: s.value }); sync(); onChange?.(); } }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = val; return s; };
  const style = sel(Object.entries(STYLES).map(([k, v]) => [k, v[0]]), p.style, 'style');
  const ratio = sel([...RATIOS.map((r) => [r, r]), ['custom', 'কাস্টম…']], p.ratio, 'ratio');
  const size = sel([['1K', '1K'], ['2K', '2K'], ['4K', '4K ✦']], p.size, 'size');
  const cs = h('input', { placeholder: 'আপনার স্টাইল লিখুন', value: p.custom, oninput: () => setImgPrefs({ custom: cs.value }) });
  const cr = h('input', { placeholder: 'যেমন 5:4', value: p.customRatio, oninput: () => setImgPrefs({ customRatio: cr.value }) });
  function sync() { cs.hidden = style.value !== 'custom'; cr.hidden = ratio.value !== 'custom'; }
  sync();
  return h('div', { className: 'imgopts' }, style, ratio, size, cs, cr);
}
async function makeImage(prompt, el, body, files = []) {
  const t0 = performance.now(), stage = h('b'), tick = h('small', { className: 'muted' }), bar = h('i');
  body.replaceChildren(h('div', { className: 'imgwait' }, h('div', { className: 'shim' }), stage, h('div', { className: 'prog' }, bar), tick));
  const timer = setInterval(() => {
    const s = (performance.now() - t0) / 1000;
    stage.textContent = STEPS.filter(([t]) => s >= t).pop()[1]; tick.textContent = s.toFixed(0) + ' সেকেন্ড'; bar.style.width = (95 * (1 - Math.exp(-s / 30))).toFixed(1) + '%';
  }, 250);
  const p = imgPrefs(), retry = (patch) => { if (patch) setImgPrefs(patch); return makeImage(prompt, el, body, files); };
  try {
    const r = await api('image', 'POST', { prompt: finalPrompt(prompt, p), files, ratio: ratioOf(p), size: p.size });
    const blob = b64Blob(r.data, r.mime), secs = ((performance.now() - t0) / 1000).toFixed(1);
    el.raw = '🖼️ ' + prompt;
    const meta = { prompt, model: r.model || '', w: 0, h: 0 };
    const img = h('img', { className: 'genimg', alt: prompt, src: URL.createObjectURL(blob), onclick: () => openViewer(blob, { ...meta, onSave: save }) });
    const info = h('small', { className: 'muted' }, `AI দিয়ে তৈরি · ${r.model || ''} · ${secs}s`);
    img.decode().then(() => { meta.w = img.naturalWidth; meta.h = img.naturalHeight; info.textContent = `AI দিয়ে তৈরি · ${meta.w}×${meta.h} · ${r.model || ''} · ${secs}s`; }).catch(() => {});
    let saved = false, saveBtn;
    async function save() { if (saved) return toast('আগেই গ্যালারিতে আছে'); await gallery.add({ blob, prompt, model: meta.model, w: meta.w, h: meta.h }); saved = true; saveBtn.textContent = '✅ সেভ হয়েছে'; toast('গ্যালারিতে সেভ হয়েছে ✓'); }
    const b = (label, fn) => h('button', { onclick: guard(fn) }, label);
    saveBtn = b('💾 গ্যালারি', save);
    body.replaceChildren(img, info, h('div', { className: 'actions wrap' }, b('⛶ ফুল স্ক্রিন', () => openViewer(blob, { ...meta, onSave: save })), b('⬇ PNG', () => downloadImage(blob, 'png')), b('⬇ JPG', () => downloadImage(blob, 'jpg')), saveBtn, b('↻ আবার তৈরি', () => retry())),
      optionRow(), h('small', { className: 'muted' }, 'ধরন/অনুপাত/সাইজ বদলে “আবার তৈরি” চাপুন।'));
  } catch (e) {
    body.replaceChildren(h('div', { className: 'imgerr' }, h('p', {}, '⚠️ ' + e.message),
      h('div', { className: 'actions wrap' }, h('button', { onclick: guard(() => retry()) }, '↻ আবার চেষ্টা'), p.size === '4K' && h('button', { onclick: guard(() => retry({ size: '2K' })) }, '২K-তে চেষ্টা'))));
  } finally { clearInterval(timer); }
}

// ===== panels =====
'use strict';
const box = (title, ...kids) => h('div', { className: 'box' }, title && h('h3', {}, title), ...kids);
const note = (text) => h('p', { className: 'note' }, text);
const btn = (label, fn, cls = 'ghost') => h('button', { type: 'button', className: cls, onclick: guard(async (e) => {
  const b = e.currentTarget; b.disabled = true; try { await fn(); } finally { b.disabled = false; }
}) }, label);
const toggle = (label, checked, fn) => h('label', { className: 'switch' }, h('span', {}, label),
  h('input', { type: 'checkbox', checked, onchange: guard(async (e) => { try { await fn(e.target.checked); } catch (x) { e.target.checked = !e.target.checked; throw x; } }) }));
const select = (value, options, fn) => {
  const el = h('select', { onchange: guard((e) => fn(e.target.value)) }, options.map(([v, l]) => h('option', { value: v }, l)));
  el.value = value; return el;
};

// One box per secret. Saved values persist; only Edit (replace) or Delete changes them.
function secretBox(name, label, rerender) {
  const hint = state.me.secrets[name];
  const input = h('input', { type: 'password', placeholder: label, autocomplete: 'off', spellcheck: false });
  const form = h('div', { className: 'row' }, input, btn('সেভ / Save', async () => {
    const r = await api('secrets/' + name, 'PUT', { value: input.value });
    state.me.secrets[name] = r.hint; input.value = ''; toast('সেভ হয়েছে ✓');
    if (name === 'gemini') {
      try { const list = await api('models'); toast(`✅ Key ঠিক আছে — ${list.length}টি মডেল পাওয়া গেছে`); state.me = await api('me'); applySettings(); $('#panel').hidden = true; return; }
      catch (e) { toast('❌ ' + e.message); }
    }
    rerender();
  }, 'primary'));
  if (!hint) return box(label, form);
  form.hidden = true;
  return box(label, h('div', { className: 'row' }, h('span', { style: 'flex:1' }, `✅ সংরক্ষিত ${hint}`),
    btn('✏️ Edit', () => { form.hidden = !form.hidden; input.focus(); }),
    btn('মুছুন', async () => {
      if (!confirm(`${label} মুছে ফেলবেন? / Delete?`)) return;
      await api('secrets/' + name, 'DELETE'); delete state.me.secrets[name]; rerender();
    }, 'ghost danger')), form);
}

const PANELS = {
  api(el, again) {
    const s = state.me.settings;
    const model = (key, label, list) => {
      const input = h('input', { value: s[key], list: 'dl-' + key, onchange: guard(async (e) => { await save({ [key]: e.target.value.trim() }); toast('সেভ হয়েছে ✓'); }) });
      return h('label', {}, label, input, h('datalist', { id: 'dl-' + key }, list.map((v) => h('option', { value: v }))));
    };
    el.append(secretBox('gemini', 'Gemini API Key', again), secretBox('image_key', 'ছবির জন্য আলাদা API Key (ঐচ্ছিক — না দিলে উপরের key চলবে)', again),
      secretBox('youtube_key', 'YouTube Data API Key (ঐচ্ছিক — “ভিডিও চালাও” সরাসরি চালাতে)', again),
      note('YouTube key ছাড়া “ভিডিও চালাও” বললে Salma শুধু সার্চের ফলাফল খুলবে এবং সেটাই সৎভাবে জানাবে। key বানাতে Google Cloud-এ YouTube Data API v3 চালু করতে হয়।'),
      note('Key সার্ভারে এনক্রিপ্ট করে রাখা হয়। অ্যাপ বন্ধ করলে বা সাইন আউট করলেও মুছবে না; শুধু আপনি Edit বা “মুছুন” চাপলে বদলাবে। Key পাবেন aistudio.google.com থেকে।'),
      box('মডেল', model('chatModel', 'চ্যাট (Gemini 3.8 / 3.1)', ['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-3.5-flash-lite']),
        model('liveModel', 'লাইভ ভয়েস', ['gemini-3.8-live']), model('ttsModel', 'ভয়েস (TTS)', ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']),
        model('imageModel', 'ছবি', ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image']), model('musicModel', 'মিউজিক', ['lyria-3-clip-preview', 'lyria-3.5', 'lyria-3-pro-preview']),
        btn('Key পরীক্ষা করুন ও মডেল তালিকা দেখুন', async () => {
          const list = await api('models');
          const missing = ['chatModel', 'liveModel', 'ttsModel', 'imageModel', 'musicModel'].filter((k) => !list.includes(state.me.settings[k])).map((k) => state.me.settings[k]);
          el.querySelectorAll('datalist').forEach((d) => d.replaceChildren(...list.map((v) => h('option', { value: v }))));
          result.textContent = `✅ Key কাজ করছে। ${list.length}টি মডেল।` + (missing.length ? ` আপনার key-তে পাওয়া যায়নি: ${missing.join(', ')}` : ' বাছাই করা সব মডেল পাওয়া গেছে।');
        }), (() => (result = h('p', {})))()),
      note('ছবি, মিউজিক ও Live ব্যবহারে Google-এর পেইড প্ল্যান বা কোটা লাগতে পারে।'));
  },
  settings(el) {
    const s = state.me.settings;
    el.append(box('ভয়েস ও গতি', select(s.voice, VOICES.map(([id, g, bn]) => [id, `${g} ${id} — ${bn}`]), async (v) => { await save({ voice: v }); toast('ভয়েস বদলেছে ✓'); }),
      btn('🔊 ভয়েস শুনুন', () => speak('আসসালামু আলাইকুম, আমি সালমা।', state.me.settings.voice)),
      toggle('গভীর চিন্তা মোড (ধীর, কিন্তু কঠিন প্রশ্নে বেশি নির্ভুল)', s.deep, (v) => save({ deep: v })),
      note('৫টি নারী ও ৫টি পুরুষ ভয়েস: “AI ভয়েস নির্বাচন” থেকে গতি, ভলিউম ও ভঙ্গি বদলান।')),
      box('দ্রুত সেটিংস', ...MENU.slice(1).map((m) => btn(`${m[1]}  ${menuTitle(m)}`, () => openPanel(m[0])))));
  },
  apps(el) {
    const row = (name, ok, id) => h('div', { className: 'switch' }, h('span', {}, `${ok ? '✅' : '⚪'} ${name}`), btn(ok ? 'পরিচালনা' : 'সংযোগ', () => openPanel(id)));
    el.append(box('সংযোগের অবস্থা', row('Google Gemini', state.me.secrets.gemini, 'api'), row('WhatsApp Business', state.me.secrets.wa_token, 'whatsapp'), row('Facebook Messenger', state.me.secrets.fb_token, 'messenger')),
      note('শুধু অফিসিয়াল API ব্যবহৃত হয়। ব্যক্তিগত WhatsApp, ব্যক্তিগত Messenger, imo ইত্যাদির কোনো অফিসিয়াল API নেই, তাই সংযুক্ত করা যায় না।'));
  },
  async messenger(el, again) { meta(el, again, [['fb_token', 'Facebook Page Access Token']]);
    el.append(note('শুধু আপনার Facebook Page-এর ইনবক্স; ব্যক্তিগত প্রোফাইল নয়। Meta অ্যাপে messages webhook সাবস্ক্রাইব করুন। অন্যদের জন্য চালাতে Meta App Review লাগবে।')); },
  whatsapp(el, again) { meta(el, again, [['wa_token', 'WhatsApp Access Token'], ['wa_phone_id', 'Phone Number ID']]);
    el.append(note('শুধু WhatsApp Business Platform নম্বর। Meta-র নীতি (১৫ জানুয়ারি ২০২৬ থেকে) সাধারণ-উদ্দেশ্যের AI চ্যাটবট নিষিদ্ধ করে, তাই অটো রিপ্লাই কেবল আপনার ব্যবসার বিষয়ে সীমিত। গ্রাহকের শেষ মেসেজের ২৪ ঘণ্টার মধ্যেই রিপ্লাই পাঠানো যায়। Meta আলাদা চার্জ নিতে পারে।')); },
  async contacts(el, again) {
    const s = state.me.settings, list = await api('contacts');
    const business = h('textarea', { rows: 4, value: s.business, placeholder: 'আপনার ব্যবসার তথ্য: সেবা, সময়সূচি, সাধারণ প্রশ্নোত্তর…' });
    const name = h('input', { placeholder: 'নাম' }), ext = h('input', { placeholder: '8801XXXXXXXXX', inputMode: 'numeric' });
    const platform = select('whatsapp', [['whatsapp', 'WhatsApp'], ['messenger', 'Messenger']], () => {});
    const status = select('allowed', [['allowed', 'Allowlist'], ['blocked', 'Blocklist']], () => {});
    el.append(box('অটো রিপ্লাই',
      toggle('Auto Reply (মূল সুইচ)', s.autoReply, (v) => save({ autoReply: v })),
      toggle('Manual Approval মোড (পাঠানোর আগে আমার অনুমতি)', s.manualApproval, (v) => save({ manualApproval: v })),
      business, btn('ব্যবসার তথ্য সেভ', async () => { await save({ business: business.value }); toast('সেভ হয়েছে ✓'); }),
      note('টাকা, পাসওয়ার্ড, ঠিকানা, জরুরি বিষয় ইত্যাদি শব্দ থাকলে Manual Approval বন্ধ থাকলেও অনুমতি চাওয়া হবে। শব্দ-ভিত্তিক এই যাচাই সব গুরুত্বপূর্ণ মেসেজ ধরতে পারে না।')),
      box('কন্টাক্ট যোগ করুন', name, ext, h('div', { className: 'row' }, platform, status), btn('যোগ করুন', async () => {
        await api('contacts', 'POST', { name: name.value, ext: ext.value, platform: platform.value, status: status.value }); again();
      }, 'primary')),
      box('কন্টাক্ট ও ইনবক্স', !list.length && h('p', {}, 'এখনো কেউ নেই। নতুন প্রেরক এলে “অনুমোদনহীন” হিসেবে এখানে দেখাবে।'), ...list.map((c) => {
        const thread = h('div', { className: 'box', hidden: true });
        const showThread = async () => {
          const msgs = await api(`contacts/${c.id}/messages`);
          thread.replaceChildren(...msgs.map((m) => {
            if (m.state !== 'pending') return h('div', { className: 'bubble ' + m.direction }, m.text, m.note && h('small', { className: 'muted' }, '\n' + m.note));
            const edit = h('textarea', { rows: 3, value: m.text });
            return box('অনুমতির অপেক্ষায়', h('p', {}, m.note), edit, h('div', { className: 'row' },
              btn('পাঠান', async () => { if (!confirm(`${c.name}-কে পাঠাবেন?`)) return; await api(`drafts/${m.id}/send`, 'POST', { text: edit.value }); await showThread(); }, 'primary'),
              btn('বাতিল', async () => { await api('drafts/' + m.id, 'DELETE'); await showThread(); })));
          }));
          if (!msgs.length) thread.replaceChildren(h('p', {}, 'কোনো মেসেজ নেই।'));
          thread.hidden = false;
        };
        const set = (patch) => async () => { await api('contacts/' + c.id, 'PUT', { auto: !!c.auto, ...patch }); again(); };
        const label = { allowed: '✅ অনুমোদিত', blocked: '⛔ ব্লক', pending: '⏳ অনুমোদনহীন' }[c.status];
        return h('div', { className: 'box' }, h('strong', {}, c.name), h('p', {}, `${c.platform} · ${c.ext} · ${label}`),
          c.status === 'allowed' && toggle('এই কন্টাক্টে অটো রিপ্লাই', !!c.auto, async (v) => { await api('contacts/' + c.id, 'PUT', { auto: v }); c.auto = +v; }),
          h('div', { className: 'row' }, c.status !== 'allowed' && btn('অনুমতি দিন', set({ status: 'allowed' })), c.status !== 'blocked' && btn('ব্লক', set({ status: 'blocked' })),
            btn('কথোপকথন', showThread), btn('মুছুন', async () => { if (confirm('মুছবেন?')) { await api('contacts/' + c.id, 'DELETE'); again(); } }, 'ghost danger')), thread);
      }), btn('রিফ্রেশ', again)));
  },
  studio(el) {
    let tab = 'image', upload = [];
    const prompt = h('textarea', { rows: 3 }), out = h('div', { id: 'out', className: 'box', hidden: true });
    const lang = select('Bengali', ['Bengali', 'English', 'Arabic', 'Urdu', 'Hindi'].map((v) => [v, v]), () => {});
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: guard(async (e) => {
      const f = e.target.files[0]; if (f && f.size > 12e6) { e.target.value = ''; throw new Error('ছবি খুব বড়।'); } upload = f ? [await readFile(f)] : [];
    }) });
    const tabs = h('div', { className: 'tabs' });
    const understand = btn('ছবি বিশ্লেষণ করুন', () => {
      if (!upload.length) throw new Error('আগে একটি ছবি বেছে নিন।');
      el.closest('#panel').hidden = true; newChat(); state.files = [...upload]; drawChips();
      $('#input').value = prompt.value || 'এই ছবিটি বিস্তারিত বর্ণনা করো।'; refreshSend(); return sendMessage();
    });
    const go = btn('তৈরি করুন ✨', async () => {
      out.hidden = false; out.replaceChildren(h('span', { className: 'typing' }), h('p', {}, 'তৈরি হচ্ছে, কিছুটা সময় লাগতে পারে…'));
      try {
        if (tab === 'image') {
          if (!prompt.value.trim()) throw new Error('ছবির বর্ণনা লিখুন।');
          await makeImage(prompt.value.trim(), {}, out, upload);
        } else {
          const r = await api('music', 'POST', { prompt: prompt.value, kind: tab, language: lang.value });
          const parts = [];
          if (r.data) { const url = wavUrl(r.data, r.mime); parts.push(h('audio', { controls: true, src: url }), h('a', { className: 'ghost', href: url, download: 'salma-audio.' + (r.mime.includes('wav') ? 'wav' : 'mp3') }, '⬇ ডাউনলোড')); }
          if (r.lyrics) parts.push(h('pre', {}, r.lyrics), note('AI-লিখিত গজল। ধর্মীয় বিষয় প্রকাশের আগে যাচাই করে নিন।'));
          if (r.warning) parts.push(note('অডিও তৈরি হয়নি: ' + r.warning));
          out.replaceChildren(...parts);
        }
      } catch (e) { out.replaceChildren(h('p', {}, '⚠️ ' + e.message)); }
    }, 'primary');
    let draw = () => {
      tabs.replaceChildren(...[['image', '🖼️ ছবি'], ['music', '🎵 মিউজিক'], ['ghazal', '🕌 ইসলামিক গজল']].map(([k, l]) =>
        h('button', { className: k === tab ? 'sel' : '', onclick: () => { tab = k; out.hidden = true; draw(); } }, l)));
      prompt.placeholder = { image: 'ছবির বর্ণনা, বা আপলোড করা ছবিতে কী পরিবর্তন চান…', music: 'কেমন মিউজিক? ধরন, মেজাজ, যন্ত্র…', ghazal: 'গজলের বিষয় (যেমন: মায়ের দোয়া, রমজান)' }[tab];
      file.hidden = understand.hidden = tab !== 'image'; lang.hidden = tab !== 'ghazal';
    };
    const opts = optionRow();
    const draw0 = draw; draw = () => { draw0(); opts.hidden = tab !== 'image'; };
    draw(); el.append(tabs, box('', prompt, file, opts, lang, go, understand), out);
  },
  voices(el, again) {
    const s = state.me.settings, en = s.ui === 'en';
    const accent = select('', [['', 'স্বাভাবিক'], ['warm, gentle', 'কোমল'], ['cheerful', 'আনন্দিত'], ['calm, slow storytelling', 'গল্প বলার ভঙ্গি'], ['formal news-reader', 'সংবাদ পাঠক'], ['British English accent', 'British accent'], ['Indian English accent', 'Indian accent'], ['Dhaka Bengali accent', 'ঢাকাইয়া বাংলা']], () => {});
    const slider = (key, label, min, max) => {
      const val = h('span', {}, s[key].toFixed(1));
      return h('label', {}, label + ': ', val, h('input', { type: 'range', min, max, step: 0.1, value: s[key], oninput: (e) => (val.textContent = (+e.target.value).toFixed(1)), onchange: guard((e) => save({ [key]: +e.target.value })) }));
    };
    el.append(box('১০টি ভয়েস', h('div', { className: 'voices' }, VOICES.map(([id, g, bn, eng]) => h('button', { className: 'voice' + (s.voice === id ? ' sel' : ''), onclick: guard(async () => {
      await save({ voice: id }); again();
    }) }, `${g} ${id}`, h('small', {}, en ? eng : bn))))),
      box('প্রিভিউ ও নিয়ন্ত্রণ', accent, btn('🔊 নির্বাচিত ভয়েস শুনুন', () => speak(en ? 'Assalamu alaikum, I am Salma.' : 'আসসালামু আলাইকুম, আমি সালমা। আপনাকে কীভাবে সাহায্য করতে পারি?', state.me.settings.voice, accent.value)),
        slider('speed', 'গতি', 0.5, 2), slider('volume', 'ভলিউম', 0, 1), note('ভঙ্গি ও অ্যাকসেন্ট প্রিভিউতে মডেলকে নির্দেশ হিসেবে দেওয়া হয়; ফল ভিন্ন হতে পারে।')));
  },
  wake(el) {
    el.append(box('Hey Salma', toggle('ওয়েক ওয়ার্ড চালু', state.me.settings.wake, async (v) => {
      if (window.NATIVE) {
        const r = await native.call(v ? 'wake_on' : 'wake_off');
        if (!r.ok) throw new Error(r.message);
        await save({ wake: v }); indicator(v, 'Hey Salma'); toast(r.message); return;
      }
      if (v && !Recognition) throw new Error('এই ব্রাউজার ওয়েক ওয়ার্ড সমর্থন করে না।');
      if (v) (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((x) => x.stop());
      await save({ wake: v }); v ? startWake() : stopWake();
    })), note('অ্যাপ খোলা ও স্ক্রিনে থাকা অবস্থায় কাজ করে। স্ক্রিন বন্ধ বা অন্য অ্যাপে গেলে শোনা বন্ধ হয়; সেই সুবিধার জন্য নেটিভ Android অ্যাপ দরকার। ব্রাউজারের স্পিচ সার্ভিস আপনার অডিও Google-এ পাঠাতে পারে।'));
  },
  theme(el, again) {
    el.append(box('থিম', toggle('লাইট মোড', state.me.settings.theme === 'light', async (v) => { await save({ theme: v ? 'light' : 'dark' }); again(); })));
  },
  language(el, again) {
    const s = state.me.settings;
    el.append(box('অ্যাপের ভাষা', select(s.ui, [['bn', 'বাংলা'], ['en', 'English']], async (v) => { await save({ ui: v }); if (!state.chat) newChat(); openPanel('language'); })),
      box('AI-এর উত্তর ও ভয়েস টাইপিং', select(s.language, [['auto', 'স্বয়ংক্রিয় / Auto'], ...Object.keys(LANGS).map((v) => [v, v])], (v) => save({ language: v }))),
      note('মেনু বাংলা ও ইংরেজিতে; সেটিংসের বিস্তারিত লেখা বাংলায়। AI অন্যান্য প্রধান ভাষাতেও উত্তর দিতে পারে।'));
  },
  async gallery(el, again) {
    const items = await gallery.all();
    if (!items.length) return el.append(box('গ্যালারি খালি', h('p', {}, 'চ্যাট বা স্টুডিওতে ছবি তৈরি করে “💾 গ্যালারি” চাপুন। ছবি শুধু এই ডিভাইসে থাকে।')));
    el.append(h('div', { className: 'gal' }, items.map((it) => {
      const img = h('img', { src: URL.createObjectURL(it.blob), alt: it.prompt, loading: 'lazy', onclick: () => openViewer(it.blob, { ...it, onDelete: async () => { await gallery.del(it.id); again(); } }) });
      return h('figure', {}, img, h('figcaption', {}, it.prompt));
    })));
  },
  async memory(el, again) {
    const items = await api('memories'), input = h('input', { placeholder: 'যেমন: আমার নাম রাহিমা' });
    el.append(box('মেমরি', toggle('চ্যাটে মেমরি ব্যবহার', state.me.settings.memory, (v) => save({ memory: v })),
      h('div', { className: 'row' }, input, btn('মনে রাখো', async () => { await api('memories', 'POST', { text: input.value }); again(); }, 'primary')),
      ...items.map((m) => h('div', { className: 'switch' }, h('span', {}, m.text), btn('✕', async () => { await api('memories/' + m.id, 'DELETE'); again(); })))),
      box('চ্যাট হিস্ট্রি', btn('সব চ্যাট মুছুন', async () => { if (!confirm('সব চ্যাট স্থায়ীভাবে মুছবেন?')) return; await api('chats', 'DELETE'); newChat(); await loadChats(); toast('মুছে ফেলা হয়েছে'); }, 'ghost danger')));
  },
  privacy(el) {
    const ask = (label, fn) => btn(label, async () => { await fn(); toast('অনুমতি পাওয়া গেছে ✓'); });
    const media = (c) => async () => (await navigator.mediaDevices.getUserMedia(c)).getTracks().forEach((x) => x.stop());
    el.append(box('অনুমতি', ask('🎙️ মাইক্রোফোন', media({ audio: true })), ask('📷 ক্যামেরা', media({ video: true })),
      ask('🔔 নোটিফিকেশন', async () => { if (!window.Notification || (await Notification.requestPermission()) !== 'granted') throw new Error('অনুমতি পাওয়া যায়নি।'); }),
      h('p', {}, 'স্ক্রিন শেয়ারের অনুমতি প্রতিবার শেয়ার শুরুর সময় চাওয়া হয়।')),
      box('নিরাপত্তা', h('p', {}, 'API key ও টোকেন AES-256-GCM দিয়ে এনক্রিপ্ট হয়ে আপনার সার্ভারে থাকে এবং ব্রাউজারে ফেরত পাঠানো হয় না। চ্যাট ও মেসেজের লেখা ডাটাবেসে সাধারণভাবে থাকে।')),
      box(state.me.email, !window.LOCAL && btn('সাইন আউট (key থেকে যাবে)', async () => { await api('logout', 'POST', {}); state.me = null; showAuth(); }),
        btn('অ্যাকাউন্ট ও সব ডাটা মুছুন', async () => { if (!confirm('সব ডাটা ও API key স্থায়ীভাবে মুছে যাবে। নিশ্চিত?')) return; await api('account', 'DELETE'); state.me = null; showAuth(); }, 'ghost danger')));
  },
  help(el) {
    el.append(box('AI SALMA ১.০', h('p', {}, '＋ দিয়ে ছবি/ফাইল যোগ করুন, 🎙️ দিয়ে ভয়েস টাইপ করুন, 📷 দিয়ে লাইভ কথা বলুন।')),
      box('যা লাগবে', h('p', {}, '• সব AI ফিচার: Gemini API key\n• ছবি, মিউজিক, Live: কোটা বা পেইড প্ল্যান লাগতে পারে\n• মেসেজিং: Meta ডেভেলপার অ্যাপ ও পাবলিক HTTPS সার্ভার\n• স্ক্রিন শেয়ার: ডেস্কটপ ব্রাউজার (Android Chrome সমর্থন করে না)')),
      box('যা নেই', h('p', {}, 'নেটিভ APK, স্ক্রিন বন্ধ অবস্থায় ব্যাকগ্রাউন্ড শোনা, OAuth লগইন, ব্যক্তিগত WhatsApp/Messenger অটোমেশন।')));
    el.querySelectorAll('p').forEach((p) => (p.style.whiteSpace = 'pre-line'));
  },
};
let result;
function meta(el, again, fields) {
  const url = location.origin + state.me.webhook;
  el.append(...fields.map(([n, l]) => secretBox(n, l, again)), secretBox('meta_app_secret', 'Meta App Secret', again), secretBox('meta_verify', 'Webhook Verify Token (নিজে বানান)', again),
    box('Webhook URL', h('input', { readOnly: true, value: url }), btn('কপি', async () => { await navigator.clipboard.writeText(url); toast('কপি হয়েছে'); }),
      !url.startsWith('https') && h('p', {}, '⚠️ Meta-র জন্য পাবলিক HTTPS ঠিকানা লাগবে।')));
}
function openPanel(id) {
  closeDrawer();
  const m = MENU.find((x) => x[0] === id), el = h('div');
  $('#panelTitle').textContent = menuTitle(m);
  $('#panelBody').replaceChildren(el); $('#panel').hidden = false;
  guard(async () => PANELS[id](el, () => openPanel(id)))();
}
if (window.LOCAL) for (const id of ['messenger', 'whatsapp', 'contacts'])
  PANELS[id] = (el) => el.append(box('🖥️ সার্ভার সংস্করণ দরকার', h('p', {}, LOCAL.NEEDS_SERVER)), note('ওয়েবহুক পাবলিক HTTPS ঠিকানায় চলতে হয়; একটি ফাইল থেকে Meta আপনার মেসেজ পাঠাতে পারে না।'));
if (window.LOCAL) PANELS.privacy = ((orig) => (el) => { orig(el); el.append(note('একক-ফাইল সংস্করণ: Gemini key এই ব্রাউজারের লোকাল স্টোরেজে থাকে (সার্ভারে এনক্রিপ্ট হয় না) এবং সরাসরি Google-এ যায়। শেয়ার করা কম্পিউটারে ব্যবহার করবেন না।')); })(PANELS.privacy);
if (window.NATIVE) PANELS.privacy = ((orig) => async (el, again) => {
  await orig(el, again);
  const s = await native.call('status'), mark = (v) => (v ? '✅' : '❌');
  el.prepend(box('Android অনুমতি ও ব্যাকগ্রাউন্ড',
    h('p', {}, `🎙️ মাইক ${mark(s.mic)} · 📷 ক্যামেরা ${mark(s.camera)} · 🔔 নোটিফিকেশন ${mark(s.notifications)} · 🫧 অন্য অ্যাপের উপরে ${mark(s.overlay)} · ▶️ YouTube অ্যাপ ${mark(s.youtube)}`),
    btn('অ্যাপের অনুমতির পাতা খুলুন', () => native.call('permission_screen', { kind: 'app' })),
    btn('“অন্য অ্যাপের উপরে দেখানো” চালু করুন', () => native.call('permission_screen', { kind: 'overlay' })),
    btn('ব্যাটারি অপ্টিমাইজেশন সেটিংস', () => native.call('permission_screen', { kind: 'battery' })),
    note('“অন্য অ্যাপের উপরে দেখানো” না দিলে Android ব্যাকগ্রাউন্ড থেকে অ্যাপ খুলতে দেয় না; তখন Salma শুধু নোটিফিকেশন দেখাবে। স্ক্রিন শেয়ারের অনুমতি প্রতিবার Android নিজে জিজ্ঞেস করে।')));
})(PANELS.privacy);
boot();
