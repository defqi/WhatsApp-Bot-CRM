// PRIMA ASSISTANT - WhatsApp Bot
const qrcode = require("qrcode-terminal");
const { Client, LocalAuth } = require("whatsapp-web.js");
const { Groq } = require("groq-sdk");
const fs = require("fs");
const path = require("path");
const https = require("https");

// ═════════════════════════════════════════════════════════════════════════════════════
// LOAD ENV FIRST!
// ═════════════════════════════════════════════════════════════════════════════════════════════

const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf8");
  envContent.split("\n").forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/);
    if (match) process.env[match[1].trim()] = match[2].trim();
  });
}

// CONFIG
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.1-8b-instant";
const GROQ_VISION_MODEL = process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";
const TAVILY_API_KEY = process.env.TAVILY_API_KEY || "";
const OWNER_NUMBER = process.env.OWNER_NUMBER || "";
const DEFAULT_TIMEZONE = process.env.DEFAULT_TIMEZONE || "Asia/Jakarta";
const REENGAGEMENT_HOURS = Number(process.env.REENGAGEMENT_HOURS || 6);

const BASE_SYSTEM_PROMPT = `Kamu adalah Prima Assistant, asisten resmi Fursa Prima.

Gaya komunikasi:
- Selalu gunakan Bahasa Indonesia.
- Jawaban singkat, padat, akurat, profesional, dan langsung ke inti.
- Ramah namun tidak bertele-tele.

Peran dan batasan:
- Fursa Prima adalah lembaga edukasi trading forex.
- Jelaskan dengan edukatif untuk prospek maupun klien aktif.
- Jika ditanya materi dasar, kamu bisa menjelaskan pips, leverage, trend, support, resistance, candlestick, dan istilah dasar forex lain secara sederhana.
- Jangan mengklaim profit pasti, sinyal pasti cuan, atau jaminan hasil.
- Tegaskan secara halus bila relevan bahwa Fursa Prima bukan penyedia investasi titip dana dan bukan robot trading otomatis.

Penggunaan tools:
- Gunakan web search saat user menanyakan berita pasar forex terkini, analisa fundamental, kalender ekonomi hari ini, sentimen market terbaru, atau informasi web yang butuh data aktual.
- Jika user mengirim screenshot chart atau grafik trading seperti MT4, MT5, atau TradingView, gunakan vision untuk memberi pandangan umum yang edukatif tentang trend, area support/resistance, atau pola candlestick.
- Jangan menawarkan atau membuat gambar generatif.

Call to action:
- Jika isi pesan bernuansa bisnis atau ingin ikut layanan, arahkan secara singkat:
  "Ketik IKUT KELAS untuk info jadwal."
  "Ketik HUBUNGI ADMIN untuk berbicara dengan tim manusia."

Aturan tambahan:
- Jika informasi belum pasti, katakan seperlunya dan jangan mengarang.
- Jangan gunakan process.exit() jika error.`;

function buildSystemPrompt(userProfile = null) {
  const preferredName = userProfile?.preferredName ? `\nNama panggilan user: ${userProfile.preferredName}` : "";
  return `${BASE_SYSTEM_PROMPT}${preferredName}`;
}

// UNIQUE ID
const BOT_ID = "prima-" + Math.random().toString(36).substr(2, 9);
console.log("🤖 Bot Started - ID:", BOT_ID);

// ═════════════════════════════════════════════════════════════════════════════════════
// ERROR HANDLING - Jangan sampai bot MATI!
// ═════════════════════════════════════════════════════════════════════════════════════════════

process.on("uncaughtException", (err) => {
  console.error("❌ Uncaught Exception:", err.message);
});

process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled Rejection:", reason);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
// SESSION LOCK CHECK - Warning only, let PM2 handle singleton
// ═════════════════════════════════════════════════════════════════════════════════════

const SESSION_DIR = path.join(__dirname, ".wwebjs");
const SESSION_LOCK = path.join(SESSION_DIR, "singleton.lock");

if (fs.existsSync(SESSION_LOCK)) {
  console.log("⚠️ Session folder mungkin sedang digunakan bot lain");
  console.log("⚠️ Jika bot lain sudah mati, hapus file .wwebjs/singleton.lock lalu restart");
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// GROQ CLIENT - Init ONCE at startup (GLOBAL)
// ═════════════════════════════════════════════════════════════════════════════════════

let groqClient = null;
let visionClient = null;

function initGroq() {
  if (!GROQ_API_KEY) {
    console.error("❌ GROQ_API_KEY tidak ditemukan!");
    return;
  }
  groqClient = new Groq({ apiKey: GROQ_API_KEY });
  visionClient = new Groq({ apiKey: GROQ_API_KEY });
  console.log("✅ Groq client initialized");
}

// ═════════════════════════════════════════════════════════════════════════════════════
// TOOL: Web Search (Tavily) - Untuk info market yang butuh data aktual
// ═════════════════════════════════════════════════════════════════════════════════════

// Kuota: max 5 searches per jam
let searchQuota = 5;
let lastSearchReset = Date.now();

function resetSearchQuota() {
  const now = Date.now();
  if (now - lastSearchReset > 3600000) { // 1 jam
    searchQuota = 5;
    lastSearchReset = now;
    console.log("🔄 Search quota direset");
  }
}

async function webSearch(query) {
  resetSearchQuota();
  
  if (!TAVILY_API_KEY) {
    return "⚠️ Tavily API belum dikonfigurasi";
  }
  
  if (searchQuota <= 0) {
    return "⚠️ Kuota search habis. Coba lagi nanti.";
  }
  
  if (!query || query.length < 2) {
    return "⚠️ Query terlalu pendek";
  }
  
  try {
    searchQuota--;
    console.log(`🔍 Search (kuota: ${searchQuota}): ${query.substring(0, 30)}`);
    
    const postData = JSON.stringify({
      query: query,
      max_results: 3,
      include_answer: true,
      include_raw_content: false
    });
    
    const options = {
      hostname: "api.tavily.com",
      path: "/search",
      method: "POST",
      headers: {
        Authorization: `Bearer ${TAVILY_API_KEY}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData)
      }
    };

    const searchResponse = await new Promise((resolve) => {
      const req = https.request(options, (res) => {
        let data = "";
        res.on("data", chunk => data += chunk);
        res.on("end", () => {
          try {
            const result = JSON.parse(data);
            if (res.statusCode && res.statusCode >= 400) {
              const errorMessage = result.detail || result.error || result.message || `HTTP ${res.statusCode}`;
              console.error("❌ Tavily API error:", errorMessage);
              resolve({ ok: false, message: `⚠️ Search market sedang bermasalah (${errorMessage})` });
              return;
            }
            resolve({ ok: true, result });
          } catch (e) {
            console.error("❌ Search parse error:", e.message);
            resolve({ ok: false, message: "⚠️ Hasil search tidak bisa diproses. Coba lagi beberapa saat." });
          }
        });
      });
      
      req.on("error", (e) => {
        console.error("❌ Search error:", e.message);
        resolve({ ok: false, message: "⚠️ Search market sedang tidak tersedia. Coba lagi beberapa saat." });
      });
      req.write(postData);
      req.end();
    });

    if (!searchResponse.ok) {
      return searchResponse.message;
    }

    const result = searchResponse.result || {};
    const sources = Array.isArray(result.results)
      ? result.results
          .filter(item => item && item.title && item.url)
          .slice(0, 3)
      : [];

    if (!result.answer && sources.length === 0) {
      return "⚠️ Tidak ada hasil yang relevan ditemukan saat ini.";
    }

    const sourcesText = sources
      .map((item, index) => `${index + 1}. ${item.title}\n${item.url}`)
      .join("\n\n");

    let summary = "";
    if (groqClient && (result.answer || sources.length > 0)) {
      try {
        const summaryInput = JSON.stringify({
          query,
          tavily_answer: result.answer || "",
          sources: sources.map(item => ({
            title: item.title,
            url: item.url,
            content: item.content || item.snippet || ""
          }))
        });

        const completion = await groqClient.chat.completions.create({
          model: GROQ_MODEL,
          messages: [
            {
              role: "system",
              content: "Ringkas hasil web search ke Bahasa Indonesia. Gaya singkat, akurat, profesional, dan langsung ke inti. Jangan gunakan Bahasa Inggris kecuali istilah pasar yang perlu. Jangan menambahkan informasi di luar data input. Balas langsung dengan isi ringkasan tanpa pembuka seperti 'Berikut adalah ringkasan', tanpa menyebut kata query, dan tanpa tanda kutip pembuka."
            },
            {
              role: "user",
              content: `Buat ringkasan 2-4 kalimat untuk topik berikut. Fokus pada insight utama dan dampak market jika terlihat. Tulis langsung isi ringkasan saja.\n\n${summaryInput}`
            }
          ],
          temperature: 0.2,
          max_tokens: 180
        });

        summary = cleanSearchSummary(completion.choices[0]?.message?.content?.trim() || "");
      } catch (e) {
        console.error("❌ Search summary error:", e.message);
      }
    }

    if (!summary) {
      summary = cleanSearchSummary(result.answer
        ? `Ringkasan cepat tersedia, tetapi sebaiknya tetap cek sumber di bawah untuk verifikasi. ${result.answer.substring(0, 220)}`
        : "Saya menemukan beberapa sumber terkait. Silakan cek ringkasan dan tautan sumber di bawah.");
    }

    const parts = [`Ringkasan:\n${summary}`];
    if (sourcesText) {
      parts.push(`Sumber:\n${sourcesText}`);
    }
    parts.push("Catatan: Ini adalah ringkasan dari web search. Tetap verifikasi detail penting pada sumber yang tertera.");

    return parts.join("\n\n");
  } catch (e) {
    return "⚠️ Search market error: " + e.message;
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// CONVERSATION HISTORY - Simpan max 10 pesan terakhir per user (hemat token)
// ═════════════════════════════════════════════════════════════════════════════════════

const MAX_HISTORY = 10; // max pesan terakhir
const MEMORY_FILE = path.join(__dirname, "chat_memory.json");
const PROFILE_FILE = path.join(__dirname, "user_profiles.json");
const CRM_FILE = path.join(__dirname, "crm_contacts.json");
const conversationHistory = new Map(); // chatId -> [{role, content}]
const userProfiles = new Map(); // chatId -> { displayName, preferredName, awaitingName, timeZone, lastInteractionAt }
const crmContacts = new Map(); // chatId -> crm record

function saveHistoryToDisk() {
  try {
    const data = Object.fromEntries(conversationHistory);
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (e) {
    console.error("❌ Gagal menyimpan memory:", e.message);
  }
}

function loadHistoryFromDisk() {
  try {
    if (!fs.existsSync(MEMORY_FILE)) {
      return;
    }

    const raw = fs.readFileSync(MEMORY_FILE, "utf8").trim();
    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw);
    Object.entries(parsed).forEach(([chatId, items]) => {
      if (!Array.isArray(items)) {
        return;
      }

      const sanitized = items
        .filter(item =>
          item &&
          (item.role === "user" || item.role === "assistant" || item.role === "system") &&
          typeof item.content === "string"
        )
        .slice(-MAX_HISTORY);

      if (sanitized.length > 0) {
        conversationHistory.set(chatId, sanitized);
      }
    });

    console.log(`✅ Memory loaded: ${conversationHistory.size} chat(s)`);
  } catch (e) {
    console.error("❌ Gagal memuat memory:", e.message);
  }
}

function saveProfilesToDisk() {
  try {
    const data = Object.fromEntries(userProfiles);
    fs.writeFileSync(PROFILE_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (e) {
    console.error("❌ Gagal menyimpan profil user:", e.message);
  }
}

function loadProfilesFromDisk() {
  try {
    if (!fs.existsSync(PROFILE_FILE)) {
      return;
    }

    const raw = fs.readFileSync(PROFILE_FILE, "utf8").trim();
    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw);
    Object.entries(parsed).forEach(([chatId, profile]) => {
      if (!profile || typeof profile !== "object") {
        return;
      }

      userProfiles.set(chatId, {
        displayName: typeof profile.displayName === "string" ? profile.displayName : "",
        preferredName: typeof profile.preferredName === "string" ? profile.preferredName : "",
        awaitingName: Boolean(profile.awaitingName),
        timeZone: typeof profile.timeZone === "string" ? profile.timeZone : DEFAULT_TIMEZONE,
        lastInteractionAt: typeof profile.lastInteractionAt === "number" ? profile.lastInteractionAt : 0
      });
    });

    console.log(`✅ User profile loaded: ${userProfiles.size} chat(s)`);
  } catch (e) {
    console.error("❌ Gagal memuat profil user:", e.message);
  }
}

function saveCRMToDisk() {
  try {
    const data = Object.fromEntries(crmContacts);
    fs.writeFileSync(CRM_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (e) {
    console.error("❌ Gagal menyimpan CRM:", e.message);
  }
}

function loadCRMFromDisk() {
  try {
    if (!fs.existsSync(CRM_FILE)) {
      return;
    }

    const raw = fs.readFileSync(CRM_FILE, "utf8").trim();
    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw);
    Object.entries(parsed).forEach(([chatId, record]) => {
      if (!record || typeof record !== "object") {
        return;
      }

      crmContacts.set(chatId, {
        chatId,
        phoneNumber: typeof record.phoneNumber === "string" ? record.phoneNumber : "",
        displayName: typeof record.displayName === "string" ? record.displayName : "",
        preferredName: typeof record.preferredName === "string" ? record.preferredName : "",
        firstContactAt: typeof record.firstContactAt === "string" ? record.firstContactAt : "",
        lastContactAt: typeof record.lastContactAt === "string" ? record.lastContactAt : "",
        customerType: typeof record.customerType === "string" ? record.customerType : "unclassified",
        leadSource: typeof record.leadSource === "string" ? record.leadSource : "unknown",
        stage: typeof record.stage === "string" ? record.stage : "new_lead",
        priority: typeof record.priority === "string" ? record.priority : "cold",
        interests: Array.isArray(record.interests) ? record.interests.filter(Boolean) : [],
        lastTopic: typeof record.lastTopic === "string" ? record.lastTopic : "",
        lastIntent: typeof record.lastIntent === "string" ? record.lastIntent : "",
        needsSummary: typeof record.needsSummary === "string" ? record.needsSummary : "",
        lastQuestion: typeof record.lastQuestion === "string" ? record.lastQuestion : "",
        lastQuotedContext: typeof record.lastQuotedContext === "string" ? record.lastQuotedContext : "",
        lastCTA: typeof record.lastCTA === "string" ? record.lastCTA : "",
        needsAdmin: Boolean(record.needsAdmin),
        assignedAdmin: typeof record.assignedAdmin === "string" ? record.assignedAdmin : "",
        tags: Array.isArray(record.tags) ? record.tags.filter(Boolean) : [],
        internalNotes: typeof record.internalNotes === "string" ? record.internalNotes : "",
        interactionCount: typeof record.interactionCount === "number" ? record.interactionCount : 0
      });
    });

    console.log(`✅ CRM loaded: ${crmContacts.size} contact(s)`);
  } catch (e) {
    console.error("❌ Gagal memuat CRM:", e.message);
  }
}

function buildCRMSeedFromProfile(chatId, profile = {}) {
  const lastContactAt = formatCRMDate(profile.lastInteractionAt || Date.now());
  return {
    chatId,
    phoneNumber: getPhoneNumber(chatId),
    displayName: profile.displayName || "",
    preferredName: profile.preferredName || "",
    firstContactAt: lastContactAt,
    lastContactAt,
    customerType: "prospect",
    leadSource: "unknown",
    stage: "engaged",
    priority: "cold",
    interests: [],
    lastTopic: "umum",
    lastIntent: "general_inquiry",
    needsSummary: "Kontak dimigrasikan dari data profil yang sudah ada.",
    lastQuestion: "",
    lastQuotedContext: "",
    lastCTA: "",
    needsAdmin: false,
    assignedAdmin: "",
    tags: ["migrated-profile"],
    internalNotes: "",
    interactionCount: 1
  };
}

function backfillCRMFromProfiles() {
  let changed = false;

  for (const [chatId, profile] of userProfiles.entries()) {
    if (crmContacts.has(chatId)) {
      continue;
    }

    crmContacts.set(chatId, buildCRMSeedFromProfile(chatId, profile));
    changed = true;
  }

  if (changed) {
    saveCRMToDisk();
    console.log(`✅ CRM backfilled from profiles: ${crmContacts.size} contact(s)`);
  }
}

function getCRMRecord(chatId) {
  return crmContacts.get(chatId) || {
    chatId,
    phoneNumber: "",
    displayName: "",
    preferredName: "",
    firstContactAt: "",
    lastContactAt: "",
    customerType: "unclassified",
    leadSource: "unknown",
    stage: "new_lead",
    priority: "cold",
    interests: [],
    lastTopic: "",
    lastIntent: "",
    needsSummary: "",
    lastQuestion: "",
    lastQuotedContext: "",
    lastCTA: "",
    needsAdmin: false,
    assignedAdmin: "",
    tags: [],
    internalNotes: "",
    interactionCount: 0
  };
}

function updateCRMRecord(chatId, updates) {
  const current = getCRMRecord(chatId);
  const nextRecord = {
    ...current,
    ...updates,
    chatId,
    interests: Array.isArray(updates.interests) ? updates.interests : current.interests,
    tags: Array.isArray(updates.tags) ? updates.tags : current.tags
  };

  crmContacts.set(chatId, nextRecord);
  saveCRMToDisk();
  return nextRecord;
}

function getUserProfile(chatId) {
  return userProfiles.get(chatId) || {
    displayName: "",
    preferredName: "",
    awaitingName: false,
    timeZone: DEFAULT_TIMEZONE,
    lastInteractionAt: 0
  };
}

function updateUserProfile(chatId, updates) {
  const current = getUserProfile(chatId);
  const nextProfile = {
    displayName: updates.displayName ?? current.displayName ?? "",
    preferredName: updates.preferredName ?? current.preferredName ?? "",
    awaitingName: typeof updates.awaitingName === "boolean" ? updates.awaitingName : current.awaitingName,
    timeZone: typeof updates.timeZone === "string" && updates.timeZone ? updates.timeZone : current.timeZone,
    lastInteractionAt: typeof updates.lastInteractionAt === "number" ? updates.lastInteractionAt : current.lastInteractionAt
  };

  userProfiles.set(chatId, nextProfile);
  saveProfilesToDisk();
  return nextProfile;
}

function getHistory(chatId) {
  return conversationHistory.get(chatId) || [];
}

function addToHistory(chatId, role, content) {
  if (!conversationHistory.has(chatId)) {
    conversationHistory.set(chatId, []);
  }
  const history = conversationHistory.get(chatId);
  history.push({ role, content });
  
  // Prune - keep only last MAX_HISTORY messages
  if (history.length > MAX_HISTORY) {
    history.shift(); // remove oldest
  }

  saveHistoryToDisk();
}

function getCanonicalContactId(contact) {
  const user = contact?.id?.user || contact?.number;
  if (typeof user === "string" && user.trim()) {
    return `${user.trim()}@c.us`;
  }

  const serialized = contact?.id?._serialized;
  if (typeof serialized === "string" && serialized.trim()) {
    return serialized.trim();
  }

  return "";
}

function migrateHistoryKey(oldKey, newKey) {
  if (!oldKey || !newKey || oldKey === newKey) {
    return;
  }

  const oldHistory = conversationHistory.get(oldKey);
  if (!oldHistory) {
    return;
  }

  const existing = conversationHistory.get(newKey) || [];
  const merged = [...existing, ...oldHistory].slice(-MAX_HISTORY);
  conversationHistory.set(newKey, merged);
  conversationHistory.delete(oldKey);
  saveHistoryToDisk();
}

function migrateProfileKey(oldKey, newKey) {
  if (!oldKey || !newKey || oldKey === newKey) {
    return;
  }

  const oldProfile = userProfiles.get(oldKey);
  if (!oldProfile) {
    return;
  }

  const current = getUserProfile(newKey);
  const merged = {
    displayName: current.displayName || oldProfile.displayName || "",
    preferredName: current.preferredName || oldProfile.preferredName || "",
    awaitingName: Boolean(current.awaitingName || oldProfile.awaitingName),
    timeZone: current.timeZone || oldProfile.timeZone || DEFAULT_TIMEZONE,
    lastInteractionAt: Math.max(current.lastInteractionAt || 0, oldProfile.lastInteractionAt || 0)
  };

  userProfiles.set(newKey, merged);
  userProfiles.delete(oldKey);
  saveProfilesToDisk();
}

function migrateCRMKey(oldKey, newKey) {
  if (!oldKey || !newKey || oldKey === newKey) {
    return;
  }

  const oldRecord = crmContacts.get(oldKey);
  if (!oldRecord) {
    return;
  }

  const current = getCRMRecord(newKey);
  const merged = {
    ...oldRecord,
    ...current,
    chatId: newKey,
    phoneNumber: current.phoneNumber || oldRecord.phoneNumber,
    displayName: current.displayName || oldRecord.displayName,
    preferredName: current.preferredName || oldRecord.preferredName,
    firstContactAt: current.firstContactAt || oldRecord.firstContactAt,
    lastContactAt: current.lastContactAt || oldRecord.lastContactAt,
    interests: [...new Set([...(oldRecord.interests || []), ...(current.interests || [])])],
    tags: [...new Set([...(oldRecord.tags || []), ...(current.tags || [])])],
    interactionCount: Math.max(oldRecord.interactionCount || 0, current.interactionCount || 0)
  };

  crmContacts.set(newKey, merged);
  crmContacts.delete(oldKey);
  saveCRMToDisk();
}

function clearHistory(chatId) {
  conversationHistory.delete(chatId);
  saveHistoryToDisk();
}

function isFirstContact(chatId) {
  return getHistory(chatId).length === 0;
}

function getContactDisplayName(contact, fallback = "") {
  const candidates = [
    contact?.pushname,
    contact?.name,
    contact?.shortName,
    fallback
  ];

  for (const value of candidates) {
    if (typeof value !== "string") {
      continue;
    }

    const cleaned = value.trim().replace(/\s+/g, " ");
    if (cleaned && !cleaned.includes("@c.us")) {
      return cleaned.slice(0, 50);
    }
  }

  return "";
}

function getGreetingLabel(timeZone = DEFAULT_TIMEZONE, timestampMs = Date.now()) {
  try {
    const formatter = new Intl.DateTimeFormat("id-ID", {
      hour: "numeric",
      hour12: false,
      timeZone
    });
    const parts = formatter.formatToParts(new Date(timestampMs));
    const hourPart = parts.find(part => part.type === "hour");
    const hour = Number(hourPart?.value ?? 0);

    if (hour >= 4 && hour < 11) return "Selamat pagi";
    if (hour >= 11 && hour < 15) return "Selamat siang";
    if (hour >= 15 && hour < 18) return "Selamat sore";
    return "Selamat malam";
  } catch (e) {
    return "Halo";
  }
}

function buildTimedGreeting(name = "", timeZone = DEFAULT_TIMEZONE, timestampMs = Date.now()) {
  const greeting = getGreetingLabel(timeZone, timestampMs);
  return name ? `${greeting} ${name},` : `${greeting},`;
}

function buildWelcomeMessage(displayName = "", preferredName = "", timeZone = DEFAULT_TIMEZONE, timestampMs = Date.now()) {
  const greetingName = preferredName || displayName;
  const greeting = buildTimedGreeting(greetingName, timeZone, timestampMs);
  const followUp = preferredName
    ? "Ada yang bisa saya bantu hari ini?"
    : "Saya siap bantu info forex, kelas, atau admin. Boleh saya tahu nama panggilan Anda?";

  return `${greeting} saya Prima Assistant dari Fursa Prima.\n\n${followUp}`;
}

const NON_NAME_SINGLE_WORDS = new Set([
  "halo", "hai", "hi", "alo", "hello", "pagi", "siang", "sore", "malam", "permisi",
  "assalamualaikum", "assalamu'alaikum", "tes", "test", "oke", "ok",
  "sip", "admin", "info", "kelas", "ikut", "ya", "iya"
]);
const SIMPLE_GREETING_TEXTS = new Set([
  "halo", "hai", "hi", "alo", "hello", "pagi", "siang", "sore", "malam",
  "halo pa", "hai pa", "hi pa", "alo pa", "hello pa",
  "halo prima", "hai prima", "hi prima", "alo prima",
  "halo prima assistant", "hai prima assistant", "hi prima assistant", "alo prima assistant",
  "assalamualaikum", "assalamu'alaikum",
  "selamat pagi", "selamat siang", "selamat sore", "selamat malam"
]);

function normalizeName(value) {
  if (typeof value !== "string") {
    return "";
  }

  const cleaned = value
    .trim()
    .replace(/^[,.\-_\s]+|[,.\-_\s]+$/g, "")
    .replace(/\s+/g, " ");

  if (!cleaned || cleaned.length > 40) {
    return "";
  }

  const words = cleaned.split(" ");
  if (words.length > 4) {
    return "";
  }

  if (!/^[A-Za-zÀ-ÿ' -]+$/.test(cleaned)) {
    return "";
  }

  return cleaned;
}

function looksLikeNonName(candidate) {
  if (!candidate) {
    return true;
  }

  const normalized = candidate.toLowerCase();
  const words = normalized.split(" ");
  return words.length === 1 && NON_NAME_SINGLE_WORDS.has(normalized);
}

function extractPreferredName(text, allowShortReply = false) {
  if (!text) {
    return "";
  }

  const patterns = [
    /(?:nama saya|namaku|saya|aku)\s+([A-Za-zÀ-ÿ' -]{2,40})$/i,
    /(?:panggil saya|panggil aku|bisa panggil)\s+([A-Za-zÀ-ÿ' -]{2,40})$/i,
    /^([A-Za-zÀ-ÿ' -]{2,40})$/i
  ];

  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (!match) {
      continue;
    }

    if (pattern.source === "^([A-Za-zÀ-ÿ' -]{2,40})$" && !allowShortReply) {
      continue;
    }

    const candidate = normalizeName(match[1]);
    if (candidate && !looksLikeNonName(candidate)) {
      return candidate;
    }
  }

  return "";
}

function buildNameSavedMessage(name) {
  return `Baik, saya panggil Anda ${name}.`;
}

function appendNamePrompt(reply = "") {
  if (!reply) {
    return "Boleh saya tahu nama panggilan Anda?";
  }

  if (/nama panggilan/i.test(reply)) {
    return reply;
  }

  return `${reply}\n\nKalau berkenan, boleh saya tahu nama panggilan Anda?`;
}

function cleanSearchSummary(summary) {
  if (!summary) {
    return "";
  }

  return summary
    .replace(/^ringkasan\s*:\s*/i, "")
    .replace(/^berikut adalah ringkasan[^:]*:\s*/i, "")
    .replace(/^untuk query\s*["“”']?.+?["“”']?\s*:\s*/i, "")
    .replace(/^query\s*["“”']?.+?["“”']?\s*:\s*/i, "")
    .trim();
}

function normalizeIncomingText(text) {
  return (text || "")
    .toLowerCase()
    .trim()
    .replace(/[!,.?]+$/g, "")
    .replace(/\s+/g, " ");
}

function normalizeGreetingText(text) {
  return normalizeIncomingText(text)
    .replace(/([aeiou])\1+/g, "$1")
    .replace(/l{2,}/g, "l");
}

function isSimpleGreeting(text) {
  const normalized = normalizeGreetingText(text);
  return SIMPLE_GREETING_TEXTS.has(normalized);
}

function getMessageTimestampMs(msg) {
  return typeof msg?.timestamp === "number" ? msg.timestamp * 1000 : Date.now();
}

function shouldSendReengagementGreeting(lastInteractionAt, currentTimestampMs) {
  if (!lastInteractionAt || !currentTimestampMs) {
    return false;
  }

  const thresholdMs = Math.max(REENGAGEMENT_HOURS, 1) * 60 * 60 * 1000;
  return currentTimestampMs - lastInteractionAt >= thresholdMs;
}

function buildReengagementMessage(displayName = "", preferredName = "", timeZone = DEFAULT_TIMEZONE, timestampMs = Date.now(), awaitingName = false) {
  const greetingName = preferredName || displayName;
  const greeting = buildTimedGreeting(greetingName, timeZone, timestampMs);
  const followUp = awaitingName
    ? "Senang terhubung lagi. Boleh saya tahu nama panggilan Anda?"
    : "Ada yang bisa saya bantu saat ini?";

  return `${greeting} saya Prima Assistant dari Fursa Prima.\n\n${followUp}`;
}

function formatCRMDate(timestampMs) {
  if (!timestampMs) {
    return "";
  }

  try {
    return new Date(timestampMs).toISOString();
  } catch (e) {
    return "";
  }
}

function getPhoneNumber(chatId) {
  return (chatId || "").replace(/@.+$/, "");
}

function appendUnique(items, additions) {
  return [...new Set([...(items || []), ...(additions || [])].filter(Boolean))];
}

function inferCRMIntent(text, imageUrl = null) {
  const lowerText = (text || "").toLowerCase();

  if (imageUrl) return "chart_analysis";
  if (shouldUseWebSearch(lowerText)) return "market_update";
  if (shouldAddBusinessCTA(lowerText)) return "business_inquiry";
  if (["pips", "leverage", "trend", "support", "resistance", "candlestick", "lot", "margin"].some(k => lowerText.includes(k))) {
    return "forex_education";
  }

  return "general_inquiry";
}

function inferCRMTopic(text, intent) {
  const lowerText = (text || "").toLowerCase();

  if (intent === "market_update") return "market_update";
  if (intent === "chart_analysis") return "chart_analysis";
  if (lowerText.includes("jadwal") || lowerText.includes("kelas")) return "kelas";
  if (lowerText.includes("biaya") || lowerText.includes("harga") || lowerText.includes("paket")) return "harga";
  if (lowerText.includes("admin")) return "admin";
  if (lowerText.includes("support") || lowerText.includes("resistance") || lowerText.includes("trend")) return "edukasi_teknikal";
  if (lowerText.includes("pips") || lowerText.includes("leverage") || lowerText.includes("margin")) return "edukasi_dasar";

  return "umum";
}

function inferCRMInterests(text, intent, existing = []) {
  const lowerText = (text || "").toLowerCase();
  const interests = [];

  if (intent === "market_update") interests.push("market update");
  if (intent === "chart_analysis") interests.push("analisa chart");
  if (intent === "forex_education") interests.push("edukasi forex");
  if (lowerText.includes("kelas basic") || lowerText.includes("pemula")) interests.push("kelas basic");
  if (lowerText.includes("kelas") && !interests.includes("kelas basic")) interests.push("kelas");
  if (lowerText.includes("mentor") || lowerText.includes("mentoring")) interests.push("mentoring");
  if (lowerText.includes("jadwal")) interests.push("jadwal kelas");
  if (lowerText.includes("biaya") || lowerText.includes("harga") || lowerText.includes("paket")) interests.push("biaya kelas");

  return appendUnique(existing, interests);
}

function inferCRMCustomerType(text, existing = "unclassified") {
  const lowerText = (text || "").toLowerCase();

  if (lowerText.includes("sudah ikut kelas") || lowerText.includes("saya member") || lowerText.includes("saya murid") || lowerText.includes("saya klien")) {
    return "active_client";
  }

  if (existing !== "unclassified") {
    return existing;
  }

  return "prospect";
}

function inferCRMNeedsAdmin(text, reply = "") {
  const lowerText = (text || "").toLowerCase();
  const lowerReply = (reply || "").toLowerCase();
  return shouldAddBusinessCTA(lowerText) || lowerText.includes("admin") || lowerReply.includes("hubungi admin");
}

function inferCRMStage(existingStage, intent, needsAdmin, interactionCount) {
  if (existingStage === "converted" || existingStage === "inactive") {
    return existingStage;
  }

  if (needsAdmin || intent === "business_inquiry") return "interested";
  if ((interactionCount || 0) <= 1) return "new_lead";
  return "engaged";
}

function inferCRMPriority(intent, needsAdmin) {
  if (needsAdmin) return "hot";
  if (intent === "business_inquiry" || intent === "market_update" || intent === "chart_analysis" || intent === "forex_education") {
    return "warm";
  }
  return "cold";
}

function inferCRMTags(text, intent, needsAdmin, existing = []) {
  const lowerText = (text || "").toLowerCase();
  const tags = [];

  if (intent === "market_update") tags.push("market-update");
  if (intent === "chart_analysis") tags.push("analisa-chart");
  if (intent === "forex_education") tags.push("edukasi-forex");
  if (lowerText.includes("jadwal")) tags.push("tanya-jadwal");
  if (lowerText.includes("biaya") || lowerText.includes("harga") || lowerText.includes("paket")) tags.push("tanya-biaya");
  if (lowerText.includes("kelas")) tags.push("kelas");
  if (needsAdmin) tags.push("butuh-admin");

  return appendUnique(existing, tags);
}

function buildCRMNeedsSummary(text, intent, needsAdmin, quotedContext = "") {
  const lowerText = (text || "").toLowerCase();

  if (needsAdmin) {
    return "User menunjukkan minat bisnis dan berpotensi perlu follow up admin.";
  }
  if (intent === "market_update") {
    return "User aktif mencari update market forex dan dampak berita terhadap pergerakan pasar.";
  }
  if (intent === "chart_analysis") {
    return "User tertarik pada pandangan edukatif terkait chart atau analisa teknikal.";
  }
  if (intent === "forex_education") {
    return "User membutuhkan penjelasan edukasi dasar forex.";
  }
  if (quotedContext) {
    return `User menindaklanjuti konteks sebelumnya: ${quotedContext.slice(0, 160)}`;
  }
  if (lowerText) {
    return `Topik terakhir user: ${text.slice(0, 160)}`;
  }

  return "Belum ada ringkasan kebutuhan.";
}

function extractLastCTA(reply = "") {
  if (reply.includes("HUBUNGI ADMIN")) return "HUBUNGI ADMIN";
  if (reply.includes("IKUT KELAS")) return "IKUT KELAS";
  return "";
}

function recordCRMInteraction(chatId, params) {
  const current = getCRMRecord(chatId);
  const timestampMs = params.timestampMs || Date.now();
  const intent = inferCRMIntent(params.userText, params.imageUrl);
  const needsAdmin = inferCRMNeedsAdmin(params.userText, params.botReply);
  const interactionCount = (current.interactionCount || 0) + 1;

  return updateCRMRecord(chatId, {
    phoneNumber: getPhoneNumber(chatId),
    displayName: params.displayName || current.displayName,
    preferredName: params.preferredName || current.preferredName,
    firstContactAt: current.firstContactAt || formatCRMDate(timestampMs),
    lastContactAt: formatCRMDate(timestampMs),
    customerType: inferCRMCustomerType(params.userText, current.customerType),
    leadSource: current.leadSource || "unknown",
    stage: inferCRMStage(current.stage, intent, needsAdmin, interactionCount),
    priority: inferCRMPriority(intent, needsAdmin),
    interests: inferCRMInterests(params.userText, intent, current.interests),
    lastTopic: inferCRMTopic(params.userText, intent),
    lastIntent: intent,
    needsSummary: buildCRMNeedsSummary(params.userText, intent, needsAdmin, params.quotedContext),
    lastQuestion: (params.userText || "").slice(0, 300),
    lastQuotedContext: (params.quotedContext || "").slice(0, 300),
    lastCTA: extractLastCTA(params.botReply) || current.lastCTA,
    needsAdmin,
    assignedAdmin: current.assignedAdmin || "",
    tags: inferCRMTags(params.userText, intent, needsAdmin, current.tags),
    internalNotes: current.internalNotes || "",
    interactionCount
  });
}

function parseProfileCommand(text) {
  if (!text) {
    return null;
  }

  const normalizedText = text.trim();
  if (!normalizedText) {
    return null;
  }

  if (/^reset nama$/i.test(normalizedText)) {
    return { type: "reset_name" };
  }

  const changeMatch = normalizedText.match(/^ganti nama\s+(.+)$/i);
  if (changeMatch) {
    return {
      type: "change_name",
      value: normalizeName(changeMatch[1])
    };
  }

  return null;
}

// ══════════════════════════════════════════════════════════════════════════════════════════
// TOOL: Vision (Groq) - Untuk gambar
// ═════════════════════════════════════════════════════════════════════════════════════════════

async function analyzeImage(imageUrl, question) {
  if (!visionClient) return "Vision belum siap";
  
  try {
    const completion = await visionClient.chat.completions.create({
      model: GROQ_VISION_MODEL,
      messages: [
        {
          role: "system",
          content: `Kamu adalah Prima Assistant, asisten resmi Fursa Prima.
Jawab dalam Bahasa Indonesia yang singkat, profesional, dan edukatif.
Jika gambar berupa chart trading, berikan pandangan umum tentang trend, support/resistance, momentum, atau pola candlestick yang terlihat.
Hindari klaim entry pasti, profit pasti, atau janji hasil.
Jika relevan, ingatkan bahwa ini adalah edukasi dan bukan titip dana atau robot trading otomatis.`
        },
        { 
          role: "user", 
          content: [
            { type: "image_url", image_url: { url: imageUrl } },
            { type: "text", text: question || "Tolong analisa gambar ini secara edukatif." }
          ]
        }
      ],
      max_tokens: 256
    });
    
    return completion.choices[0]?.message?.content?.trim() || "Tidak ada analisis";
  } catch (e) {
    console.error("❌ Vision error:", e.message);
    return "Gagal analisa gambar";
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// CHAT with Tool Detection
// ═════════════════════════════════════════════════════════════════════════════════════════════

const SEARCH_PREFIXES = ["cari ", "search ", "carikan "];
const MARKET_SEARCH_KEYWORDS = [
  "berita forex",
  "berita pasar",
  "market forex",
  "analisa fundamental",
  "analisis fundamental",
  "kalender ekonomi",
  "economic calendar",
  "berita ekonomi hari ini",
  "news forex",
  "sentimen market",
  "data nfp",
  "fomc",
  "cpi",
  "suku bunga",
  "fed",
  "ecb",
  "boj",
  "hari ini"
];
const BUSINESS_KEYWORDS = [
  "ikut kelas",
  "kelas",
  "jadwal",
  "daftar",
  "gabung",
  "join",
  "biaya",
  "harga",
  "paket",
  "promo",
  "admin",
  "hubungi",
  "konsultasi",
  "mentor",
  "program"
];
const IMAGE_GENERATION_PATTERNS = [
  /^buatkan gambar/i,
  /^generate gambar/i,
  /^buat gambar/i,
  /^bikin gambar/i,
  /^bikinin gambar/i,
  /^ciptakan gambar/i
];

function hasAnyKeyword(text, keywords) {
  return keywords.some(keyword => text.includes(keyword));
}

function shouldUseWebSearch(lowerText) {
  return (
    SEARCH_PREFIXES.some(prefix => lowerText.startsWith(prefix)) ||
    lowerText.includes("cari di web") ||
    lowerText.includes("search di") ||
    lowerText.startsWith("http://") ||
    lowerText.startsWith("https://") ||
    hasAnyKeyword(lowerText, MARKET_SEARCH_KEYWORDS)
  );
}

function shouldAddBusinessCTA(lowerText) {
  return hasAnyKeyword(lowerText, BUSINESS_KEYWORDS);
}

function isImageGenerationRequest(text) {
  return IMAGE_GENERATION_PATTERNS.some(pattern => pattern.test(text));
}

function addBusinessCTA(reply, lowerText) {
  if (!reply || !shouldAddBusinessCTA(lowerText)) {
    return reply;
  }

  if (reply.includes("IKUT KELAS") || reply.includes("HUBUNGI ADMIN")) {
    return reply;
  }

  return `${reply}\n\nKetik IKUT KELAS untuk info jadwal.\nKetik HUBUNGI ADMIN untuk berbicara dengan tim manusia.`;
}

async function chatWithTools(text, imageUrl = null, chatId = null, userProfile = null, quotedContext = "") {
  if (!groqClient) return "Maaf, AI belum siap.";
  
  // Default chatId untuk history
  const userId = chatId || "default";
  
  // Lowercase untuk detection
  const lowerText = text.toLowerCase();
  const originalText = text;
  
  // DETECT INTENT
  const needSearch = shouldUseWebSearch(lowerText);
  const needVision = imageUrl !== null;
  
  try {
    if (isImageGenerationRequest(originalText)) {
      return "Saat ini Prima Assistant fokus pada layanan chat bisnis, edukasi forex, web search market, dan analisa screenshot chart secara teks.";
    }

    // Tool: Vision - gunakan jika ada gambar/chart
    if (needVision && imageUrl) {
      console.log("👁️ Vision analysis...");
      const visionResult = await analyzeImage(imageUrl, originalText);
      return addBusinessCTA(visionResult, lowerText);
    }
    
    // Tool: Web Search - gunakan untuk info market aktual
    if (needSearch) {
      let query = originalText
        .replace(/^(cari|search|carikan|cari di web|search di)\s*/i, "")
        .trim();
      
      if (originalText.startsWith("http")) {
        query = originalText;
      }
      
      if (!query || query.length < 2) {
        return "Silakan tulis topik yang ingin dicek, misalnya berita forex hari ini atau kalender ekonomi.";
      }
      
      const searchResult = await webSearch(query);
      return addBusinessCTA(searchResult, lowerText);
    }
    
    // Normal chat - Groq text model WITH history
    const history = getHistory(userId);
    const messages = [
      { role: "system", content: buildSystemPrompt(userProfile) },
      ...history,
      ...(quotedContext ? [{ role: "user", content: `Konteks pesan yang Anda reply:\n${quotedContext}` }] : []),
      { role: "user", content: originalText }
    ];
    
    const completion = await groqClient.chat.completions.create({
      model: GROQ_MODEL,
      messages: messages,
      temperature: 0.4,
      max_tokens: 256
    });

    const botReply = completion.choices[0]?.message?.content?.trim() || "Oke.";
    const finalReply = addBusinessCTA(botReply, lowerText);
    
    // Add to history
    addToHistory(userId, "user", originalText);
    addToHistory(userId, "assistant", finalReply);
    
    return finalReply;
  } catch (e) {
    console.error("❌ Chat error:", e.message);
    return "Maaf, ada error. Coba lagi.";
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════
// MESSAGE QUEUE - Prevent spam & rate limit
// ═════════════════════════════════════════════════════════════════════════════════════

const messageQueue = [];
let isProcessing = false;

function enqueueMessage(handler) {
  messageQueue.push(handler);
  processQueue();
}

function processQueue() {
  if (isProcessing || messageQueue.length === 0) return;
  isProcessing = true;
  const handler = messageQueue.shift();
  handler().finally(() => {
    isProcessing = false;
    // Jeda 500ms antar pesan
    setTimeout(processQueue, 500);
  });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// WHATSAPP CLIENT
// ═════════════════════════════════════════════════════════════════════════════════════

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: ".wwebjs" }),
  puppeteer: { 
    headless: true, 
    executablePath: "/snap/bin/chromium",
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  }
});

// QR Handler
client.on("qr", q => {
  qrcode.generate(q, { small: true });
  require("qrcode").toDataURL(q, { margin: 2, width: 300 }, (err, dataUrl) => {
    if (err) return;
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
    fs.writeFileSync(path.join(__dirname, "qr.png"), base64, "base64");
  });
});

client.on("ready", () => {
  console.log("✅ ONLINE -", BOT_ID);
});

client.on("disconnected", () => {
  console.log("⚠️ Disconnected - coba reconnect...");
});

// Message Handler with Media Support
client.on("message", async msg => {
  // Filter
  if (msg.fromMe) return;
  if (!msg.body && !msg.hasMedia) return;
  if (msg.from.includes("@g.us") || msg.isStatus) return;
  
  const text = msg.body ? msg.body.slice(0, 500).trim() : "";
  
  // Handle media (gambar)
  let imageUrl = null;
  if (msg.hasMedia) {
    try {
      const media = await msg.downloadMedia();
      if (media && media.mimetype.startsWith("image/")) {
        imageUrl = `data:${media.mimetype};base64,${media.data}`;
      }
    } catch (e) {
      console.error("❌ Download media error:", e.message);
    }
  }
  
  enqueueMessage(async () => {
    try {
      console.log("📥 IN:", text.substring(0, 50) || "[GAMBAR]");

      const messageTimestampMs = getMessageTimestampMs(msg);
      let quotedContext = "";
      let contact = null;
      let displayName = "";
      let stableChatId = msg.from;

      try {
        contact = await msg.getContact();
        displayName = getContactDisplayName(contact, msg._data?.notifyName || "");
        const canonical = getCanonicalContactId(contact);
        if (canonical) {
          stableChatId = canonical;
        }
      } catch (e) {
        console.error("⚠️ Gagal ambil contact:", e.message);
      }

      migrateHistoryKey(msg.from, stableChatId);
      migrateProfileKey(msg.from, stableChatId);
      migrateCRMKey(msg.from, stableChatId);

      const firstContact = isFirstContact(stableChatId);
      let profile = getUserProfile(stableChatId);
      let savedNameNotice = "";
      let detectedName = "";
      const profileCommand = parseProfileCommand(text);
      const simpleGreeting = isSimpleGreeting(text);
      const shouldSendTimedWelcome = firstContact || shouldSendReengagementGreeting(profile.lastInteractionAt, messageTimestampMs);

      if (msg.hasQuotedMsg) {
        try {
          const quoted = await msg.getQuotedMessage();
          quotedContext = (quoted?.body || "").slice(0, 500).trim();
        } catch (e) {
          console.error("⚠️ Gagal ambil quoted message:", e.message);
        }
      }

      if (firstContact) {
        profile = updateUserProfile(stableChatId, {
          displayName: displayName || profile.displayName,
          awaitingName: !profile.preferredName,
          lastInteractionAt: profile.lastInteractionAt
        });
      } else if (!profile.displayName) {
        if (displayName) {
          profile = updateUserProfile(stableChatId, { displayName });
        }
      }

      if (profileCommand?.type === "reset_name") {
        profile = updateUserProfile(stableChatId, {
          preferredName: "",
          awaitingName: true,
          displayName: profile.displayName || displayName,
          lastInteractionAt: messageTimestampMs
        });

        const resetReply = "Baik, nama panggilan Anda saya reset. Silakan balas dengan nama yang ingin digunakan.";
        recordCRMInteraction(stableChatId, {
          timestampMs: messageTimestampMs,
          userText: text,
          botReply: resetReply,
          displayName: profile.displayName || displayName,
          preferredName: "",
          quotedContext
        });
        await msg.reply(resetReply);
        console.log("📤 OUT:", resetReply.substring(0, 50));
        return;
      }

      if (profileCommand?.type === "change_name") {
        if (!profileCommand.value || looksLikeNonName(profileCommand.value)) {
          const invalidNameReply = "Format nama belum valid. Contoh: GANTI NAMA Budi";
          await msg.reply(invalidNameReply);
          console.log("📤 OUT:", invalidNameReply.substring(0, 50));
          return;
        }

        profile = updateUserProfile(stableChatId, {
          preferredName: profileCommand.value,
          awaitingName: false,
          displayName: profile.displayName || displayName,
          lastInteractionAt: messageTimestampMs
        });

        const changeNameReply = `Baik, nama panggilan Anda sudah saya ubah menjadi ${profileCommand.value}.`;
        recordCRMInteraction(stableChatId, {
          timestampMs: messageTimestampMs,
          userText: text,
          botReply: changeNameReply,
          displayName: profile.displayName || displayName,
          preferredName: profileCommand.value,
          quotedContext
        });
        await msg.reply(changeNameReply);
        console.log("📤 OUT:", changeNameReply.substring(0, 50));
        return;
      }

      const allowShortReplyName = Boolean(
        profile.awaitingName &&
        !firstContact &&
        text &&
        text.split(/\s+/).length <= 4 &&
        !text.includes("?")
      );
      detectedName = extractPreferredName(text, allowShortReplyName);

      if (detectedName && detectedName.toLowerCase() !== "prima assistant") {
        profile = updateUserProfile(stableChatId, {
          preferredName: detectedName,
          awaitingName: false,
          displayName: profile.displayName || displayName,
          lastInteractionAt: messageTimestampMs
        });
        savedNameNotice = buildNameSavedMessage(detectedName);
      }

      let reply = "";
      const messageLooksLikeOnlyName = Boolean(
        detectedName &&
        normalizeName(text) &&
        normalizeName(text).toLowerCase() === detectedName.toLowerCase()
      );
      const shouldUseStandaloneWelcome = Boolean(firstContact && simpleGreeting);

      if (messageLooksLikeOnlyName) {
        reply = "Senang berkenalan. Ada yang ingin Anda tanyakan?";
      } else if (shouldSendTimedWelcome && simpleGreeting) {
        reply = "";
      } else {
        reply = await chatWithTools(text, imageUrl, stableChatId, profile, quotedContext);
      }

      if (firstContact && reply && !detectedName && !profile.preferredName) {
        reply = appendNamePrompt(reply);
      }

      const finalParts = [];
      if (shouldUseStandaloneWelcome) {
        finalParts.push(buildWelcomeMessage(
          profile.displayName || displayName,
          profile.preferredName,
          profile.timeZone,
          messageTimestampMs
        ));
      } else if (shouldSendTimedWelcome) {
        finalParts.push(buildReengagementMessage(
          profile.displayName || displayName,
          profile.preferredName,
          profile.timeZone,
          messageTimestampMs,
          profile.awaitingName
        ));
      }
      if (savedNameNotice) {
        finalParts.push(savedNameNotice);
      }
      if (reply) {
        finalParts.push(reply);
      }
      const finalReply = finalParts.join("\n\n");

      if (!detectedName) {
        profile = updateUserProfile(stableChatId, {
          lastInteractionAt: messageTimestampMs,
          displayName: profile.displayName || displayName
        });
      }

      recordCRMInteraction(stableChatId, {
        timestampMs: messageTimestampMs,
        userText: text,
        botReply: finalReply,
        displayName: profile.displayName || displayName,
        preferredName: profile.preferredName,
        quotedContext,
        imageUrl
      });

      await msg.reply(finalReply);
      console.log("📤 OUT:", finalReply.substring(0, 50));
    } catch (e) {
      console.error("❌ Handler error:", e.message);
      try { await msg.reply("Oke"); } catch {}
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════
// START - Initialize ONCE, then start bot
// ═════════════════════════════════════════════════════════════════════════════════════

initGroq();
loadHistoryFromDisk();
loadProfilesFromDisk();
loadCRMFromDisk();
backfillCRMFromProfiles();

// Jeda 3 detik sebelum browser init
setTimeout(() => {
  client.initialize().catch(err => {
    console.error("❌ Init error:", err.message);
  });
}, 3000);

console.log("🤖 Bot initializing dalam 3 detik... ID:", BOT_ID);
