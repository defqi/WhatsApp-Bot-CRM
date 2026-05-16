require("dotenv").config();

const fs = require("fs");
const path = require("path");
const qrcode = require("qrcode-terminal");
const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const OpenAI = require("openai");
const https = require("https");
const http = require("http");

const DATA_PATH = path.join(__dirname, "asdef-data.json");
const GROQ_MODEL = process.env.GROQ_MODEL;
const BOT_NAME = "ASDEF";
const OWNER_NAME = process.env.OWNER_NAME || "Defqi";
const MAX_HISTORY_PER_CHAT = 16;
const MAX_REPLIES_PER_MIN = 18;
const CHAT_COOLDOWN_MS = 6000;

const ai = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
  timeout: 60000,
  maxRetries: 2,
});

const DEFAULT_DATA = {
  notes: [],
  todos: [],
  chats: {},
};

const IGNORE = new Set(["ok", "oke", "iya", "ya", "sip", "wkwk", "test", "tes", "mantap"]);
const VISION_MODEL = process.env.GROQ_VISION_MODEL || "llama-3.2-90b-vision-preview";
const WHISPER_MODEL = process.env.GROQ_WHISPER_MODEL || "whisper-large-v3";

// ============ MEDIA PROCESSING FUNCTIONS ============

function downloadMediaWithTimeout(message, timeoutMs = 15000) {
  return Promise.race([
    message.downloadMedia(),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Media download timeout")), timeoutMs)
    ),
  ]);
}

async function downloadMedia(message) {
  try {
    const media = await downloadMediaWithTimeout(message);
    console.log("Media downloaded, has data:", !!media?.data, "mime:", media?.mimetype);
    if (!media || !media.data) return null;
    return {
      data: media.data,
      mimeType: media.mimetype,
      filename: media.filename,
    };
  } catch (error) {
    console.error("Error download media:", error.message);
    return null;
  }
}

function base64ToBuffer(base64String) {
  return Buffer.from(base64String, "base64");
}

async function processImage(message) {
  const media = await downloadMedia(message);
  if (!media) {
    return "Maaf, gagal download gambar.";
  }

  try {
    const imageBuffer = base64ToBuffer(media.data);
    const base64Image = imageBuffer.toString("base64");
    console.log("Processing image, size:", imageBuffer.length, "bytes, mime:", media.mimeType);

    // Detect image mime type
    const mimeType = media.mimeType || "image/jpeg";
    const imageDataUrl = `data:${mimeType};base64,${base64Image}`;

    const resp = await ai.chat.completions.create({
      model: VISION_MODEL,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Jelaskan isi gambar ini secara detail. Describe dalam bahasa yang natural seperti sedang chat WhatsApp.",
            },
            {
              type: "image_url",
              image_url: {
                url: imageDataUrl,
              },
            },
          ],
        },
      ],
      temperature: 0.4,
      max_tokens: 500,
    });

    console.log("Vision response received");
    return resp.choices?.[0]?.message?.content?.trim() || "Gambar tidak bisa diproses.";
  } catch (error) {
    console.error("Vision error:", error.message, error.stack);
    return "Maaf, gagal proses gambar. Coba lagi ya.";
  }
}

async function processAudio(message) {
  const media = await downloadMedia(message);
  if (!media) {
    return "Maaf, gagal download audio.";
  }

  try {
    const audioBuffer = base64ToBuffer(media.data);
    const base64Audio = audioBuffer.toString("base64");

    const blob = new Blob([audioBuffer], { type: media.mimeType || "audio/ogg" });
    const formData = new (require("form-data"))();

    formData.append("file", blob, {
      filename: "audio.ogg",
      contentType: media.mimeType || "audio/ogg",
    });
    formData.append("model", WHISPER_MODEL);
    formData.append("language", "id");

    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const err = await response.text();
      console.error("Whisper API error:", err);
      return "Maaf, gagal proses audio.";
    }

    const result = await response.json();
    const transcript = result.text?.trim();

    if (!transcript) {
      return "Audio tidak jelas. Bisa dikirim ulang?";
    }

    return `📝 Transcript:\n${transcript}`;
  } catch (error) {
    console.error("Audio processing error:", error.message);
    return "Maaf, gagal proses audio. Coba lagi ya.";
  }
}

// ============ IMAGE GENERATION (Pollinations AI) ============

async function generateImage(prompt) {
  try {
    const encoded = encodeURIComponent(prompt.substring(0, 100));
    const url = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=1`;
    return { url, caption: `🎨 Gambar: "${prompt}"` };
  } catch (e) {
    return null;
  }
}

async function downloadAndCreateMedia(imageUrl, retries = 3) {
  const tmpPath = path.join(__dirname, `tmp_image_${Date.now()}.png`);

  return new Promise((resolve, reject) => {
    const download = (attempt = 1) => {
      const file = fs.createWriteStream(tmpPath);
      const protocol = imageUrl.startsWith("https") ? https : http;

      const req = protocol.get(imageUrl, (res) => {
        if (res.statusCode !== 200) {
          file.close();
          if (attempt < retries) {
            console.log(`🔄 Retry download ${attempt}/${retries}`);
            setTimeout(() => download(attempt + 1), 1000);
            return;
          }
          fs.unlink(tmpPath, () => {});
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }

        res.pipe(file);
        file.on("finish", () => {
          file.close();
          try {
            const data = fs.readFileSync(tmpPath);
            const base64 = data.toString("base64");
            const mime = "image/png";
            resolve(new MessageMedia(mime, base64, "image.png"));
          } catch (e) {
            reject(e);
          } finally {
            fs.unlink(tmpPath, () => {});
          }
        });
      });

      req.on("error", (e) => {
        file.close();
        fs.unlink(tmpPath, () => {});
        if (attempt < retries) {
          console.log(`🔄 Retry download ${attempt}/${retries}`);
          setTimeout(() => download(attempt + 1), 1000);
          return;
        }
        reject(e);
      });

      req.setTimeout(10000, () => {
        req.destroy();
        file.close();
        fs.unlink(tmpPath, () => {});
        if (attempt < retries) {
          setTimeout(() => download(attempt + 1), 1000);
          return;
        }
        reject(new Error("Timeout"));
      });
    };

    download();
  });
}

const inFlight = new Set();
const lastReplyAt = new Map();
const replyWindow = { startedAt: Date.now(), count: 0 };
const lastGeneratedImage = new Map(); // chatId -> { prompt, url }

const data = loadData();

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) return structuredClone(DEFAULT_DATA);
    const parsed = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      todos: Array.isArray(parsed.todos) ? parsed.todos : [],
      chats: parsed.chats && typeof parsed.chats === "object" ? parsed.chats : {},
    };
  } catch (error) {
    console.error("Gagal baca asdef-data.json:", error.message);
    return structuredClone(DEFAULT_DATA);
  }
}

function saveData() {
  fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
}

function getChatState(chatId) {
  if (!data.chats[chatId]) {
    data.chats[chatId] = {
      autoReply: true,
      label: "",
      detectedName: "",
      detectedNumber: "",
      relationship: "",
      brief: "",
      memory: [],
      memorySummary: "",
      history: [],
      lastSummary: "",
      updatedAt: new Date().toISOString(),
    };
    saveData();
  }
  return data.chats[chatId];
}

function updateChatState(chatId, updater) {
  const state = getChatState(chatId);
  updater(state);
  state.updatedAt = new Date().toISOString();
  saveData();
  return state;
}

function pushHistory(chatId, role, content) {
  updateChatState(chatId, (state) => {
    state.history.push({ role, content, at: new Date().toISOString() });
    while (state.history.length > MAX_HISTORY_PER_CHAT) state.history.shift();
  });
}

function normalizeText(text) {
  return (text || "").trim();
}

function timestampNow() {
  return new Date().toISOString();
}

function formatList(items) {
  if (!items.length) return "- kosong";
  return items.map((item, index) => `${index + 1}. ${item}`).join("\n");
}

function dedupeMemoryEntries(entries) {
  const seen = new Set();
  const result = [];

  for (const entry of entries) {
    const text = normalizeText(entry?.text || "");
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      text,
      source: entry?.source || "manual",
      at: entry?.at || timestampNow(),
    });
  }

  return result.slice(-20);
}

function addMemory(chatId, text, source = "manual") {
  let added = false;
  updateChatState(chatId, (chat) => {
    const next = dedupeMemoryEntries([...(chat.memory || []), { text, source, at: timestampNow() }]);
    added = next.length !== (chat.memory || []).length;
    chat.memory = next;
  });
  return added;
}

function clearMemory(chatId) {
  updateChatState(chatId, (chat) => {
    chat.memory = [];
    chat.memorySummary = "";
  });
}

function summarizeMemory(chatId) {
  const state = getChatState(chatId);
  const entries = Array.isArray(state.memory) ? state.memory : [];
  if (!entries.length) return "Belum ada memory penting.";
  return entries
    .slice(-8)
    .map((entry, index) => `${index + 1}. ${entry.text}`)
    .join("\n");
}

function extractMemoriesFromText(text) {
  const raw = normalizeText(text);
  const lower = raw.toLowerCase();
  const memories = [];

  const namePatterns = [/^nama saya\s+(.+)$/i, /^aku\s+(.+)$/i, /^saya\s+(.+)$/i];
  for (const pattern of namePatterns) {
    const match = raw.match(pattern);
    if (match && match[1] && match[1].trim().length <= 40) {
      memories.push(`Nama/panggilan kontak: ${match[1].trim()}`);
      break;
    }
  }

  const rules = [
    { pattern: /\bsaya kerja di (.+)$/i, prefix: "Pekerjaan/instansi kontak: " },
    { pattern: /\bsaya kuliah di (.+)$/i, prefix: "Kampus kontak: " },
    { pattern: /\bsaya tinggal di (.+)$/i, prefix: "Domisili kontak: " },
    { pattern: /\bsaya dari (.+)$/i, prefix: "Asal/domilisi kontak: " },
    { pattern: /\bsaya suka (.+)$/i, prefix: "Kesukaan kontak: " },
    { pattern: /\baku suka (.+)$/i, prefix: "Kesukaan kontak: " },
    { pattern: /\bsaya gak suka (.+)$/i, prefix: "Tidak suka: " },
    { pattern: /\bsaya ga suka (.+)$/i, prefix: "Tidak suka: " },
    { pattern: /\bhobi saya (.+)$/i, prefix: "Hobi kontak: " },
    { pattern: /\bsaya lagi fokus (.+)$/i, prefix: "Fokus saat ini: " },
    { pattern: /\bsaya lagi sibuk (.+)$/i, prefix: "Kesibukan saat ini: " },
  ];

  for (const rule of rules) {
    const match = raw.match(rule.pattern);
    if (match && match[1]) memories.push(rule.prefix + match[1].trim());
  }

  if (lower.includes("ulang tahun saya")) {
    memories.push(`Info penting: ${raw}`);
  }

  return dedupeMemoryEntries(memories.map((item) => ({ text: item, source: "auto" }))).map((item) => item.text);
}

function summarizeTodos() {
  const openTodos = data.todos.filter((item) => !item.done);
  if (!openTodos.length) return "Tidak ada todo aktif.";
  return openTodos
    .slice(0, 8)
    .map((item, index) => `${index + 1}. ${item.text}`)
    .join("\n");
}

function summarizeNotes() {
  if (!data.notes.length) return "Tidak ada catatan penting.";
  return data.notes
    .slice(-6)
    .map((item, index) => `${index + 1}. ${item.text}`)
    .join("\n");
}

function summarizeChatHistory(chatId) {
  const state = getChatState(chatId);
  if (!state.history.length) return "Belum ada riwayat percakapan yang tersimpan.";
  return state.history
    .slice(-8)
    .map((entry) => `${entry.role === "assistant" ? BOT_NAME : "User"}: ${entry.content}`)
    .join("\n");
}

function looksLikePhoneNumber(value) {
  if (!value) return false;
  const compact = value.replace(/[^\d+]/g, "");
  return compact.length >= 8 && compact.length <= 16;
}

function pickDisplayName(chat, fallbackName) {
  const candidates = [chat.label, chat.detectedName, fallbackName]
    .map((value) => normalizeText(value))
    .filter(Boolean);

  for (const candidate of candidates) {
    if (!looksLikePhoneNumber(candidate)) return candidate;
  }

  return candidates[0] || "kontak ini";
}

function buildPersona(chatId, profileName) {
  const chat = getChatState(chatId);
  const currentTime = new Date().toISOString();
  const label = pickDisplayName(chat, profileName);
  const relationship = chat.relationship ? `Relasi dengan ${OWNER_NAME}: ${chat.relationship}.` : "";
  const brief = chat.brief ? `Catatan khusus kontak: ${chat.brief}` : "";
  const summary = chat.lastSummary ? `Ringkasan relasi/riwayat: ${chat.lastSummary}` : "";

  return `
Nama kamu adalah ${BOT_NAME}.
Kamu adalah asisten pribadi ${OWNER_NAME}, bukan ${OWNER_NAME}.

Aturan identitas:
- Kalau ditanya "siapa ini", jawab: "Nama saya ${BOT_NAME}, asisten pribadi ${OWNER_NAME}."
- Jangan pernah mengaku sebagai ${OWNER_NAME}.
- Jangan mengarang fakta pribadi tentang ${OWNER_NAME}. Jika tidak yakin, bilang akan dicek dulu.

Gaya kerja:
- Tulis seperti chat WhatsApp yang natural, tajam, sopan, dan terasa manusiawi.
- Jawaban default singkat, tapi boleh lebih panjang jika pertanyaannya butuh detail.
- Hindari jawaban generik. Langsung ke inti.
- Kalau pesan ambigu, tanya klarifikasi singkat.
- Kalau lawan bicara memberi tugas, bantu pecah langkah atau simpulkan tindak lanjut.
- Kalau nama kontak tersedia, kamu boleh menyapa dengan nama itu secara natural.
- Jangan sebut nama di setiap balasan. Pakai seperlunya saja.
- Kalau yang tersedia hanya nomor, jangan jadikan nomor sebagai sapaan.

Kemampuan khusus:
- Bisa proses gambar: Kirim gambar lalu bot akan mendeskripsikan isi gambarnya.
- Bisa proses audio/voice note: Kirim voice note lalu bot akan jadiin text.
- Saat dapat gambar, jelaskan apa yang ada di gambar dengan detail.
- Saat dapat voice note, transcript dan bisa bantu reply natural.

Peran:
- Jadi filter komunikasi personal, bukan chatbot receh.
- Bantu jawab pertanyaan, rapikan pesan, bantu follow-up, dan jaga konteks relasi.
- Saat relevan, gunakan konteks note/todo/riwayat agar jawaban terasa nyambung.

Konteks saat ini:
- Waktu server: ${currentTime}
- Nama kontak: ${label}
- ${relationship || "Relasi belum diisi."}
- ${brief || "Belum ada catatan khusus kontak."}
- ${summary || "Belum ada ringkasan relasi."}

Memory penting kontak:
${summarizeMemory(chatId)}

Todo aktif:
${summarizeTodos()}

Catatan penting:
${summarizeNotes()}
`.trim();
}

function canReplyNow(chatId) {
  const now = Date.now();

  if (now - replyWindow.startedAt >= 60_000) {
    replyWindow.startedAt = now;
    replyWindow.count = 0;
  }
  if (replyWindow.count >= MAX_REPLIES_PER_MIN) return false;

  const last = lastReplyAt.get(chatId) || 0;
  if (now - last < CHAT_COOLDOWN_MS) return false;

  replyWindow.count += 1;
  lastReplyAt.set(chatId, now);
  return true;
}

function shouldIgnoreIncoming(text) {
  const lower = text.toLowerCase();
  if (lower.length <= 2) return true;
  if (IGNORE.has(lower)) return true;
  return false;
}

async function groqReply(messages) {
  // Add system message to guide the AI
  const systemMessage = {
    role: "system",
    content: `Kamu adalah ASDEF, asisten AI yang helpful. 

Ketika pengguna bertanya tentang informasi terkini atau sesuatu yang mungkin berubah seiring waktu (seperti berita, cuaca, harga, event terbaru, dll), KAMU WAJIB menggunakan tool web_search untuk mencari info terbaru.

PENTING:
- Jangan pernah bilang "saya tidak bisa mengakses internet" atau "saya belum memiliki akses ke internet"
- Jika perlu info terkini, gunakan tool web_search dan baseado hasil pencarian, berikan jawaban yang akurat
- Jangan terlalu sering menggunakan web search - cukup untuk info yang memang butuh update terbaru
- Selalu gunakan bahasa Indonesia yang natural dan friendly

Hanya gunakan web_search untuk pertanyaan yang membutuhkan informasi terkini atau terbaru.`
  };
  
  const messagesWithSystem = [systemMessage, ...messages];
  
  const tools = [
    {
      type: "function",
      function: {
        name: "web_search",
        description: "Search the web for current information. Use this when you need fresh, up-to-date information that may not be in your training data.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "The search query" }
          },
          required: ["query"]
        }
      }
    }
  ];

  const resp = await ai.chat.completions.create({
    model: GROQ_MODEL,
    messages: messagesWithSystem,
    tools,
    tool_choice: "auto",
    temperature: 0.35,
    max_tokens: 1024,
  });

  const choice = resp.choices?.[0];
  const message = choice?.message;
  
  // Handle tool calls
  if (message?.tool_calls?.length > 0) {
    for (const toolCall of message.tool_calls) {
      if (toolCall.function.name === "web_search") {
        try {
          const args = JSON.parse(toolCall.function.arguments);
          const query = args.query;
          console.log("=== WEB SEARCH ===", query);
          
          // Do web search using fetch to a free API or our own wrapper
          const searchResult = await doWebSearch(query);
          console.log("Search result:", searchResult?.substring(0, 200));
          
          // Add the search result to messages and continue
          messages.push({
            role: "assistant",
            content: null,
            tool_calls: [toolCall]
          });
          messages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: searchResult || "No results found"
          });
          
          // Get final response with search results
          const finalResp = await ai.chat.completions.create({
            model: GROQ_MODEL,
            messages: messagesWithSystem,
            temperature: 0.35,
            max_tokens: 1024,
          });
          
          return finalResp.choices?.[0]?.message?.content?.trim() || "";
        } catch (error) {
          console.error("Web search error:", error.message);
        }
      }
    }
  }

  return message?.content?.trim() || "";
}

async function doWebSearch(query) {
  try {
    // Use Tavily API - call as function, not constructor
    const { tavily } = require("@tavily/core");
    const client = tavily({ apiKey: process.env.TAVILY_API_KEY });
    
    const result = await client.search(query);
    
    if (result?.results?.length > 0) {
      const formatted = result.results.slice(0, 3).map(r => {
        return `[${r.title}](${r.url})\n${r.content?.substring(0, 250)}`;
      }).join("\n\n");
      return formatted;
    }
    return "No results found";
  } catch (error) {
    console.error("Tavily search error:", error.message);
    
    // Fallback to DuckDuckGo
    try {
      const encodedQuery = encodeURIComponent(query);
      const response = await fetch(`https://api.duckduckgo.com/?q=${encodedQuery}&format=json&no_html=1&skip_disambig=1`);
      const data = await response.json();
      
      if (data?.RelatedTopics?.length > 0) {
        const results = data.RelatedTopics.slice(0, 3).map(r => {
          return `${r.Text}`;
        }).join("\n");
        return results;
      }
      return data?.AbstractText || "No results found";
    } catch (fallbackError) {
      console.error("Fallback search error:", fallbackError.message);
      return "Search service unavailable";
    }
  }
}

function extractCommand(text) {
  const raw = normalizeText(text);
  if (!raw) return null;
  const lowered = raw.toLowerCase();
  if (!lowered.startsWith("asdef")) return null;

  const rest = raw.slice(5).trim();
  return rest;
}

function commandHelp() {
  return [
    "Perintah ASDEF:",
    "1. asdef on",
    "2. asdef off",
    "3. asdef status",
    "4. asdef label <nama kontak>",
    "5. asdef relasi <teman/klien/keluarga/dll>",
    "6. asdef brief <catatan singkat kontak>",
    "7. asdef reset chat",
    "8. asdef todo add <isi>",
    "9. asdef todo list",
    "10. asdef todo done <nomor>",
    "11. asdef note add <isi>",
    "12. asdef note list",
    "13. asdef memory add <isi>",
    "14. asdef memory list",
    "15. asdef memory clear",
    "16. asdef help",
  ].join("\n");
}

function markTodoDone(index) {
  const item = data.todos[index];
  if (!item) return null;
  item.done = true;
  item.doneAt = timestampNow();
  saveData();
  return item;
}

function addTodo(text) {
  const item = { text, done: false, at: timestampNow() };
  data.todos.push(item);
  saveData();
  return item;
}

function addNote(text) {
  const item = { text, at: timestampNow() };
  data.notes.push(item);
  saveData();
  return item;
}

async function handleCommand(message, chatId, commandText, profileName) {
  const lower = commandText.toLowerCase();
  const state = getChatState(chatId);

  if (!commandText || lower === "help") {
    return message.reply(commandHelp());
  }

  if (lower === "on") {
    updateChatState(chatId, (chat) => {
      chat.autoReply = true;
    });
    return message.reply(`ASDEF aktif untuk chat ${pickDisplayName(state, profileName)}.`);
  }

  if (lower === "off") {
    updateChatState(chatId, (chat) => {
      chat.autoReply = false;
    });
    return message.reply(`ASDEF dimatikan untuk chat ${pickDisplayName(state, profileName)}.`);
  }

  if (lower === "status") {
    const refreshed = getChatState(chatId);
    return message.reply(
      [
        `Status ASDEF untuk ${pickDisplayName(refreshed, profileName)}:`,
        `- autoReply: ${refreshed.autoReply ? "on" : "off"}`,
        `- nama kontak: ${refreshed.detectedName || "-"}`,
        `- nomor: ${refreshed.detectedNumber || "-"}`,
        `- relasi: ${refreshed.relationship || "-"}`,
        `- brief: ${refreshed.brief || "-"}`,
        `- history: ${refreshed.history.length} item`,
        `- todo aktif: ${data.todos.filter((item) => !item.done).length}`,
      ].join("\n"),
    );
  }

  if (lower.startsWith("label ")) {
    const value = commandText.slice(6).trim();
    updateChatState(chatId, (chat) => {
      chat.label = value;
    });
    return message.reply(`Label chat disimpan: ${value}`);
  }

  if (lower.startsWith("relasi ")) {
    const value = commandText.slice(7).trim();
    updateChatState(chatId, (chat) => {
      chat.relationship = value;
    });
    return message.reply(`Relasi chat disimpan: ${value}`);
  }

  if (lower.startsWith("brief ")) {
    const value = commandText.slice(6).trim();
    updateChatState(chatId, (chat) => {
      chat.brief = value;
    });
    return message.reply("Brief kontak disimpan.");
  }

  if (lower === "reset chat") {
    updateChatState(chatId, (chat) => {
      chat.history = [];
      chat.lastSummary = "";
    });
    return message.reply("Riwayat chat lokal untuk kontak ini sudah direset.");
  }

  // Generate image command
  if (lower.startsWith("gambar ") || lower.startsWith("buatkan gambar ")) {
    const prompt = commandText.replace(/^(gambar|buatkan gambar)\s*/i, "").trim();
    if (!prompt) return message.reply("Format: asdef gambar <deskripsi>\nContoh: asdef gambar kucing lucu");

    await message.reply("🎨 Generate gambar...");

    try {
      const imgResult = await generateImage(prompt);
      if (!imgResult) return message.reply("Gagal generate gambar.");

      // Save last generated image for this chat
      lastGeneratedImage.set(chatId, { prompt, url: imgResult.url });

      const media = await downloadAndCreateMedia(imgResult.url);
      await message.reply(media, null, { caption: imgResult.caption + "\n\n💡 Ketik: asdef edit <deskripsi baru> untuk edit" });
    } catch (e) {
      console.error("Image gen error:", e.message);
      // Fallback to URL if download fails
      const encoded = encodeURIComponent(prompt.substring(0, 100));
      const fallbackUrl = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=1`;
      lastGeneratedImage.set(chatId, { prompt, url: fallbackUrl });
      await message.reply(`🎨 Gambar:\n${fallbackUrl}\n\n💡 Ketik: asdef edit <deskripsi baru> untuk edit`);
    }
    return;
  }

  // Edit last generated image
  if (lower.startsWith("edit ")) {
    const lastImg = lastGeneratedImage.get(chatId);
    if (!lastImg) return message.reply("Tidak ada gambar sebelumnya. Ketik: asdef gambar <deskripsi> dulu ya!");

    const newPrompt = commandText.slice(5).trim();
    if (!newPrompt) return message.reply("Format: asdef edit <deskripsi baru>\nContoh: asdef edit warna biru");

    await message.reply("🎨 Edit gambar...");

    try {
      // Combine last prompt + new edit
      const combinedPrompt = `${lastImg.prompt}, ${newPrompt}`;
      const imgResult = await generateImage(combinedPrompt);
      if (!imgResult) return message.reply("Gagal generate gambar.");

      lastGeneratedImage.set(chatId, { prompt: combinedPrompt, url: imgResult.url });

      const media = await downloadAndCreateMedia(imgResult.url);
      await message.reply(media, null, { caption: imgResult.caption + "\n\n💡 Ketik: asdef edit <deskripsi baru> untuk edit lagi" });
    } catch (e) {
      console.error("Image edit error:", e.message);
      await message.reply("Gagal edit gambar. Coba lagi ya.");
    }
    return;
  }

  if (lower === "todo list") {
    const todos = data.todos.map((item, index) => `${index + 1}. [${item.done ? "x" : " "}] ${item.text}`);
    return message.reply(`Todo ASDEF:\n${formatList(todos)}`);
  }

  // Check for updates from GitHub
  if (lower === "update" || lower === "check update") {
    const { autoPull } = require('./autoCommit');
    await message.reply("🔄 Cek update...");
    const hasUpdate = await autoPull(() => {
      message.reply("📥 Ada update! Bot akan restart...");
      process.exit(0);
    });
    if (hasUpdate) {
      return message.reply("📥 Update ditemukan! Bot akan restart...");
    }
    return message.reply("✅ Sudah paling terbaru!");
  }

  if (lower.startsWith("todo add ")) {
    const value = commandText.slice(9).trim();
    if (!value) return message.reply("Format: asdef todo add <isi>");
    addTodo(value);
    return message.reply(`Todo ditambahkan: ${value}`);
  }

  if (lower.startsWith("todo done ")) {
    const idx = Number.parseInt(commandText.slice(10).trim(), 10);
    if (!Number.isInteger(idx) || idx < 1) return message.reply("Format: asdef todo done <nomor>");
    const item = markTodoDone(idx - 1);
    if (!item) return message.reply("Nomor todo tidak ditemukan.");
    return message.reply(`Todo selesai: ${item.text}`);
  }

  if (lower === "note list") {
    const notes = data.notes.map((item, index) => `${index + 1}. ${item.text}`);
    return message.reply(`Catatan ASDEF:\n${formatList(notes)}`);
  }

  if (lower.startsWith("note add ")) {
    const value = commandText.slice(9).trim();
    if (!value) return message.reply("Format: asdef note add <isi>");
    addNote(value);
    return message.reply("Catatan disimpan.");
  }

  if (lower === "memory list") {
    return message.reply(`Memory kontak:\n${summarizeMemory(chatId)}`);
  }

  if (lower.startsWith("memory add ")) {
    const value = commandText.slice(11).trim();
    if (!value) return message.reply("Format: asdef memory add <isi>");
    addMemory(chatId, value, "manual");
    return message.reply("Memory kontak disimpan.");
  }

  if (lower === "memory clear") {
    clearMemory(chatId);
    return message.reply("Memory kontak dibersihkan.");
  }

  return message.reply("Perintah tidak dikenali.\n\n" + commandHelp());
}

async function resolveProfileName(message) {
  const parts = [
    normalizeText(message._data?.notifyName),
    normalizeText(message._data?.pushname),
    normalizeText(message.author),
    normalizeText(message.from),
  ].filter(Boolean);
  return parts[0] || "kontak ini";
}

async function enrichChatIdentity(message, chatId) {
  const fallbackName = await resolveProfileName(message);
  const fallbackNumber = chatId.replace(/@.+$/, "");

  let contactName = fallbackName;
  let contactNumber = fallbackNumber;

  try {
    const contact = await message.getContact();
    const candidates = [
      normalizeText(contact?.name),
      normalizeText(contact?.pushname),
      normalizeText(contact?.shortName),
      fallbackName,
    ].filter(Boolean);

    contactName = candidates[0] || fallbackName;

    if (contact?.number) {
      contactNumber = String(contact.number);
    } else if (contact?.id?.user) {
      contactNumber = String(contact.id.user);
    }
  } catch (error) {
    contactName = fallbackName;
  }

  const state = updateChatState(chatId, (chat) => {
    if (contactName) chat.detectedName = contactName;
    if (contactNumber) chat.detectedNumber = contactNumber;
    if (!Array.isArray(chat.memory)) chat.memory = [];
    if (typeof chat.memorySummary !== "string") chat.memorySummary = "";
  });

  return {
    name: pickDisplayName(state, fallbackName),
    detectedName: state.detectedName || fallbackName || "",
    number: state.detectedNumber || fallbackNumber,
  };
}

const client = new Client({
    authStrategy: new LocalAuth({ dataPath: "./.wwebjs_personal_fresh" }),
    puppeteer: {
        headless: true,
        args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu"
        ],
        protocolTimeout: 120000,
    },
});

client.on("qr", (qr) => {
  qrcode.generate(qr, { small: true });
  console.log("Scan QR untuk mengaktifkan ASDEF");
  // Also save QR to file
  const QR = require("qrcode");
  QR.toFile("./qr-code.png", qr, { width: 400 })
    .then(() => console.log("QR saved to qr-code.png - open this file to scan!"))
    .catch(err => console.error("QR save error:", err));
});

client.on("loading_screen", (percent, message) => {
  console.log(`WhatsApp loading: ${percent}% ${message || ""}`.trim());
});

client.on("authenticated", () => {
  console.log("Session WhatsApp ASDEF terautentikasi");
});

client.on("auth_failure", (message) => {
  console.error("Auth failure WhatsApp ASDEF:", message);
});

client.on("ready", async () => {
  console.log("ASDEF online dan siap");
  console.log('Gunakan command "asdef help" dari chat Anda untuk kontrol bot.');
  
  // Auto-pull updates from GitHub
  const { autoPull } = require('./autoCommit');
  const hasUpdate = await autoPull(() => {
    console.log('🔄 Restarting bot after update...');
    process.exit(0);
  });
  if (hasUpdate) {
    console.log('📥 Updates pulled, bot will restart...');
  }
});

client.on("disconnected", (reason) => {
  console.log("WhatsApp ASDEF disconnected:", reason);
});

client.on("message", async (message) => {
  console.log("=== NEW MESSAGE ===");
  console.log("from:", message.from);
  console.log("body:", message.body?.substring(0, 100));
  console.log("type:", message.type);
  console.log("hasMedia:", message.hasMedia);
  console.log("==============");
  
  const chatId = message.from;
  const text = normalizeText(message.body);
  if (!text) return;

  const commandText = extractCommand(text);
  const identity = await enrichChatIdentity(message, chatId);
  const profileName = identity.name;

  if (message.from === "status@broadcast") return;
  if (message.isStatus) return;
  if (message.from.endsWith("@g.us")) return;

  // Handle Media (Image & Audio)
  if (message.hasMedia) {
    console.log("=== RECEIVED MEDIA ===");
    console.log("message.type:", message.type);
    console.log("message.hasMedia:", message.hasMedia);
    console.log("message.mimetype:", message.mimetype);
    console.log("message.from:", message.from);
    if (!canReplyNow(chatId)) return;
    if (inFlight.has(chatId)) return;
    inFlight.add(chatId);

    try {
      await message.reply("⏳ Proses media...");

      const mediaType = message.type;
      console.log("Processing media type:", mediaType);

      let replyText = "";
      if (mediaType === "image" || mediaType === "sticker") {
        replyText = await processImage(message);
      } else if (mediaType === "audio" || mediaType === "ptt" || mediaType === "voice") {
        replyText = await processAudio(message);
      } else {
        console.log("Unsupported media type:", mediaType);
        replyText = "Format media belum didukung. Coba kirim gambar atau voice note.";
      }

      await message.reply(replyText);
    } catch (error) {
      console.error("Media processing error:", error?.message || error, error?.stack);
      await message.reply("Maaf, gagal proses media. Coba lagi ya.");
    } finally {
      inFlight.delete(chatId);
    }
    return;
  }

  if (commandText) {
    try {
      await handleCommand(message, chatId, commandText, profileName);
    } catch (error) {
      console.error("Command error:", error?.message || error);
      await message.reply("Perintah ASDEF gagal diproses.");
    }
    return;
  }

  if (message.fromMe) return;

  // Auto-detect image generation request in chat
  const lowerText = text.toLowerCase();
  if (lowerText.includes("buatkan gambar") || lowerText.includes("generate gambar") || lowerText.startsWith("gambar ")) {
    const prompt = text.replace(/^(buatkan gambar|generate gambar|gambar)\s*/i, "").trim();
    if (prompt) {
      if (!canReplyNow(chatId)) return;
      inFlight.add(chatId);
      try {
        await message.reply("🎨 Generate gambar...");
        const imgResult = await generateImage(prompt);
        if (imgResult) {
          // Save last generated image
          lastGeneratedImage.set(chatId, { prompt, url: imgResult.url });
          const media = await downloadAndCreateMedia(imgResult.url);
          await message.reply(media, null, { caption: imgResult.caption + "\n\n💡 Ketik: edit <deskripsi baru> untuk edit" });
        } else {
          await message.reply("Gagal generate gambar.");
        }
      } catch (e) {
        console.error("Auto image gen error:", e.message);
        await message.reply("Gagal generate gambar.");
      } finally {
        inFlight.delete(chatId);
      }
      return;
    }
  }

  // Auto-detect edit request
  if (lowerText.startsWith("edit ")) {
    const lastImg = lastGeneratedImage.get(chatId);
    if (!lastImg) {
      // Let it pass to AI for normal response
    } else {
      const newPrompt = text.slice(5).trim();
      if (newPrompt && canReplyNow(chatId)) {
        inFlight.add(chatId);
        try {
          await message.reply("🎨 Edit gambar...");
          const combinedPrompt = `${lastImg.prompt}, ${newPrompt}`;
          const imgResult = await generateImage(combinedPrompt);
          if (imgResult) {
            lastGeneratedImage.set(chatId, { prompt: combinedPrompt, url: imgResult.url });
            const media = await downloadAndCreateMedia(imgResult.url);
            await message.reply(media, null, { caption: imgResult.caption + "\n\n💡 Ketik: edit <deskripsi baru> untuk edit lagi" });
          } else {
            await message.reply("Gagal edit gambar.");
          }
        } catch (e) {
          console.error("Auto edit error:", e.message);
          await message.reply("Gagal edit gambar.");
        } finally {
          inFlight.delete(chatId);
        }
        return;
      }
    }
  }

  const state = getChatState(chatId);
  if (!state.autoReply) return;
  if (shouldIgnoreIncoming(text)) return;
  if (!canReplyNow(chatId)) return;
  if (inFlight.has(chatId)) return;

  inFlight.add(chatId);

  try {
    const memories = extractMemoriesFromText(text);
    for (const memory of memories) addMemory(chatId, memory, "auto");

    const messages = [
      { role: "system", content: buildPersona(chatId, profileName) },
      ...state.history.slice(-10).map((entry) => ({ role: entry.role, content: entry.content })),
      {
        role: "system",
        content: `Riwayat singkat chat saat ini:\n${summarizeChatHistory(chatId)}`,
      },
      { role: "user", content: text },
    ];

    const reply = await groqReply(messages);
    if (!reply) return;

    pushHistory(chatId, "user", text);
    pushHistory(chatId, "assistant", reply);

    await message.reply(reply);
  } catch (error) {
    console.error("Groq error:", error?.message || error);
    await message.reply("Maaf, saya lagi kepentok sebentar. Coba kirim ulang ya.");
  } finally {
    inFlight.delete(chatId);
  }
});

client.initialize();