import { KeyPool, parseKeys } from "./keys.js";

function envPools() {
  return {
    openai: new KeyPool(parseKeys(process.env.OPENAI_API_KEYS)),
    gemini: new KeyPool(parseKeys(process.env.GEMINI_API_KEYS)),
    groq: new KeyPool(parseKeys(process.env.GROQ_API_KEYS)),
  };
}

let pools = envPools();

export function reloadPools() {
  pools = envPools();
}

export function keyStatus() {
  return {
    openai: pools.openai.count(),
    gemini: pools.gemini.count(),
    groq: pools.groq.count(),
    openaiAvailable: pools.openai.available().length,
    geminiAvailable: pools.gemini.available().length,
    groqAvailable: pools.groq.available().length,
    defaultProvider: process.env.DEFAULT_PROVIDER || "gemini",
  };
}

export function isRefusalReply(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  return /I(?:'m| am) sorry,?\s*(?:but )?I can(?:'t|not)|I can(?:'t|not) (?:continue|help|engage|fulfill|write|generate)|as an AI\b|en tant qu['’]?IA\b|je ne peux pas (?:poursuivre|continuer|r[ée]pondre|g[ée]n[ée]rer|[ée]crire)|je ne suis pas en mesure de|sc[ée]nario [àa] caract[èe]re sexuel|contenu sexuel(?:lement)? explicite|caract[èe]re sexuel|cannot (?:assist|engage|comply|generate|write) (?:with )?(?:that|explicit|sexual|adult|nsfw)|violat(?:e|es|ing) .*?policy|I must refuse/i.test(clean);
}

async function callOpenAI(messages) {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  let lastErr = "Aucune clé OpenAI";
  for (let i = 0; i < Math.max(pools.openai.count(), 1); i++) {
    const key = pools.openai.next();
    if (!key) break;
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 700 }),
      });
      const data = await res.json();
      if (!res.ok) {
        lastErr = data.error?.message || res.statusText;
        if (res.status === 413 || /request too large|context length|too many tokens|prompt is too long/i.test(lastErr)) {
          const error = new Error(lastErr);
          error.code = "PROMPT_TOO_LARGE";
          throw error;
        }
        pools.openai.fail(key, res.status === 429 ? 120000 : 30000);
        continue;
      }
      return data.choices?.[0]?.message?.content?.trim() || "";
    } catch (e) {
      if (e?.code === "PROMPT_TOO_LARGE") throw e;
      pools.openai.fail(key, 20000);
      lastErr = e.message;
    }
  }
  throw new Error(lastErr);
}

const GEMINI_SAFETY_CATEGORIES = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
];

function buildGeminiSafety(threshold = "BLOCK_NONE") {
  return GEMINI_SAFETY_CATEGORIES.map((category) => ({ category, threshold }));
}

async function callGemini(messages) {
  const models = [
    process.env.GEMINI_MODEL || "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.0-flash",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  let lastErr = "Aucune clé Gemini";
  for (let i = 0; i < Math.max(pools.gemini.count(), 1); i++) {
    const key = pools.gemini.next();
    if (!key) break;
    modelLoop: for (const model of models) {
      for (const threshold of ["BLOCK_NONE", "OFF"]) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents,
              safetySettings: buildGeminiSafety(threshold),
              generationConfig: { temperature: 0.9, maxOutputTokens: 700 },
            }),
          });
          const data = await res.json();
          if (!res.ok || data.error) {
            const msg = data.error?.message || res.statusText || "";
            if (res.status === 400 && /safety|threshold|HarmBlockThreshold/i.test(msg) && threshold === "BLOCK_NONE") {
              lastErr = msg;
              continue;
            }
            if (data.error?.status === "RESOURCE_EXHAUSTED" || res.status === 429) {
              pools.gemini.fail(key, 120000);
              lastErr = msg;
              break modelLoop;
            }
            lastErr = msg;
            if (res.status === 413 || /request too large|input token count|context length|too many tokens|prompt.*too long/i.test(msg)) {
              const error = new Error(msg);
              error.code = "PROMPT_TOO_LARGE";
              throw error;
            }
            break;
          }
          const finish = data.candidates?.[0]?.finishReason || "";
          const block = data.promptFeedback?.blockReason || "";
          const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
          if (block || finish === "SAFETY" || finish === "PROHIBITED_CONTENT") {
            lastErr = `SAFETY ${block || finish}`;
            if (threshold === "BLOCK_NONE") continue;
            break;
          }
          if (!text.trim() || isRefusalReply(text)) {
            lastErr = isRefusalReply(text) ? `${model}: refus` : "Réponse Gemini vide";
            break;
          }
          return text.trim();
        } catch (e) {
          if (e?.code === "PROMPT_TOO_LARGE") throw e;
          pools.gemini.fail(key, 20000);
          lastErr = e.message;
          break;
        }
      }
    }
  }
  throw new Error(lastErr);
}

async function callGroq(messages) {
  const models = [
    process.env.GROQ_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "llama-3.3-70b-versatile",
    "qwen/qwen3-32b",
    "llama-3.1-8b-instant",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
  let lastErr = "Aucune clé Groq";
  for (let i = 0; i < Math.max(pools.groq.count(), 1); i++) {
    const key = pools.groq.next();
    if (!key) break;
    for (const model of models) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 700 }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 429) pools.groq.fail(key, 120000);
          lastErr = data.error?.message || res.statusText;
          if (res.status === 413 || /request too large|context length|too many tokens|prompt is too long/i.test(lastErr)) {
            const error = new Error(lastErr);
            error.code = "PROMPT_TOO_LARGE";
            throw error;
          }
          continue;
        }
        const text = data.choices?.[0]?.message?.content?.trim() || "";
        if (!text || isRefusalReply(text)) {
          lastErr = isRefusalReply(text) ? `${model}: refus` : "Réponse Groq vide";
          continue;
        }
        return text;
      } catch (e) {
        if (e?.code === "PROMPT_TOO_LARGE") throw e;
        pools.groq.fail(key, 20000);
        lastErr = e.message;
      }
    }
  }
  throw new Error(lastErr);
}

function compactSection(content, open, close, keep) {
  const start = content.indexOf(open);
  const end = content.indexOf(close, start);
  if (start < 0 || end < 0) return content;
  const body = content.slice(start + open.length, end).trim();
  const lines = body.split("\n").filter(Boolean);
  const selected = lines.slice(-keep);
  return content.slice(0, start) + open + "\n" + selected.join("\n") + "\n" + close + content.slice(end + close.length);
}

function compactSystemContent(content, level) {
  if (level <= 0) return content;
  let compact = content;
  const memoryKeep = [
    null,
    { pinned: 16, facts: 14, summaries: 4, ledger: 10, recalled: 7 },
    { pinned: 12, facts: 10, summaries: 3, ledger: 8, recalled: 5 },
    { pinned: 8, facts: 7, summaries: 2, ledger: 6, recalled: 4 },
    { pinned: 5, facts: 4, summaries: 1, ledger: 4, recalled: 3 },
  ][Math.min(level, 4)];
  compact = compactSection(compact, "[SOUVENIRS_EPINGLES]", "[/SOUVENIRS_EPINGLES]", memoryKeep.pinned);
  compact = compactSection(compact, "[FAITS_MEMORISES]", "[/FAITS_MEMORISES]", memoryKeep.facts);
  compact = compactSection(compact, "[RESUMES_SCENES]", "[/RESUMES_SCENES]", memoryKeep.summaries);
  compact = compactSection(compact, "[CHRONOLOGIE_DURABLE]", "[/CHRONOLOGIE_DURABLE]", memoryKeep.ledger);
  compact = compactSection(compact, "[SOUVENIRS_RAPPELES]", "[/SOUVENIRS_RAPPELES]", memoryKeep.recalled);
  compact = compactSection(compact, "[HISTOIRE_CONTINUE]", "[/HISTOIRE_CONTINUE]", 1);
  compact = compactSection(compact, "[EVOLUTION_RELATION]", "[/EVOLUTION_RELATION]", 1);
  compact = compactSection(compact, "[POINTS_EN_SUSPENS]", "[/POINTS_EN_SUSPENS]", 1);
  compact = compactSection(compact, "[PROMESSES]", "[/PROMESSES]", 1);
  compact = compactSection(compact, "[MEMOIRE_UTILISATEUR_HISTOIRE]", "[/MEMOIRE_UTILISATEUR_HISTOIRE]", 1);
  if (level >= 2) {
    compact = compact.replace(/\nApparence: [^\n]*/g, "");
    compact = compact.replace(/\nIdentité comportementale obligatoire:[^\n]*/g, "");
  }
  if (level >= 3) {
    compact = compact.replace(/\nRéactions et comportement à respecter:\n[\s\S]*?(?=\nApparence:)/g, "");
  }
  return compact;
}

export function conversationVariants(messages) {
  const system = messages.filter((m) => m.role === "system");
  const conversation = messages.filter((m) => m.role !== "system");
  const plans = [
    { level: 0, keep: conversation.length },
    { level: 0, keep: 8 },
    { level: 1, keep: 8 },
    { level: 2, keep: 6 },
    { level: 3, keep: 4 },
    { level: 4, keep: 2 },
    { level: 4, keep: 1 },
  ];
  const variants = [];
  const seen = new Set();
  for (const plan of plans) {
    const compactSystem = system.map((m) => ({
      ...m,
      content: compactSystemContent(String(m.content || ""), plan.level),
    }));
    const keep = Math.max(1, Math.min(plan.keep, conversation.length));
    const candidate = [...compactSystem, ...conversation.slice(-keep)];
    const signature = candidate.map((m) => m.role + ":" + String(m.content || "").length).join("|");
    if (!seen.has(signature)) {
      seen.add(signature);
      variants.push(candidate);
    }
  }
  return variants;
}
function isPromptTooLarge(error) {
  return error?.code === "PROMPT_TOO_LARGE"
    || /request too large|request entity too large|context length|too many tokens|input token count|prompt.*too long/i.test(String(error?.message || error));
}

export async function generate(messages, provider) {
  const pref = (provider || process.env.DEFAULT_PROVIDER || "gemini").toLowerCase();
  const order = pref === "openai"
    ? ["openai", "gemini", "groq"]
    : pref === "groq"
      ? ["groq", "gemini", "openai"]
      : ["gemini", "groq", "openai"];
  const errors = [];
  const variants = conversationVariants(messages);
  for (const p of order) {
    if (!pools[p]?.count()) continue;
    for (let i = 0; i < variants.length; i++) {
      try {
        if (p === "openai") return await callOpenAI(variants[i]);
        if (p === "gemini") return await callGemini(variants[i]);
        if (p === "groq") return await callGroq(variants[i]);
      } catch (e) {
        errors.push(`${p}: ${e.message}`);
        if (!isPromptTooLarge(e)) break;
        // Only the request sent to the model is shortened. The stored chat and memory are never truncated.
      }
    }
  }
  throw new Error(errors.join(" | ") || "Aucune clé API configurée");
}
