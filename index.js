// ASDEF PERSONAL BOT - Full Features Version
const qrcode = require("qrcode-terminal");
const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const { Groq } = require("groq-sdk");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");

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
const CF_API_TOKEN = process.env.CF_API_TOKEN || "";
const OWNER_NUMBER = process.env.OWNER_NUMBER || "";

const SYSTEM_PROMPT = `Kamu adalah ASDEF, asisten AI yang helpful.
Nama: ASDEF
Bahasa: Indonesia singkat & sopan.
Fokus: jawab pertanyaan dengan jelas dan langsung.

Kamu punya kemampuan:
1. Web Search - jika user minta "cari di web" atau kirim link, gunakan /web_search
2. Analisa Gambar - jika user kirim gambar, gunakan vision
3. Generate Gambar - jika user minta "buatkan gambar...", hasilkan gambar

Jangan gunakan process.exit() jika error.`;

// UNIQUE ID
const BOT_ID = "asdef-" + Math.random().toString(36).substr(2, 9);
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
// TOOL: Web Search (Tavily) - HANYA jika diminta spesifik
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
      max_results: 3, // Batasi hasil untuk hemat token
      include_answer: true,
      include_raw_content: false
    });
    
    const options = {
      hostname: "api.tavily.com",
      path: "/search",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData)
      }
    };
    
    return new Promise((resolve) => {
      const req = https.request(options, (res) => {
        let data = "";
        res.on("data", chunk => data += chunk);
        res.on("end", () => {
          try {
            const result = JSON.parse(data);
            if (result.answer) {
              resolve(result.answer.substring(0, 500));
            } else if (result.results && result.results.length > 0) {
              const top = result.results.slice(0, 3).map(r => 
                `• ${r.title}\n  ${r.url}`
              ).join("\n");
              resolve(top.substring(0, 500));
            } else {
              resolve("Tidak ada hasil");
            }
          } catch (e) {
            resolve("Error parsing results");
          }
        });
      });
      
      req.on("error", (e) => {
        console.error("❌ Search error:", e.message);
        resolve("Search error");
      });
      req.write(postData);
      req.end();
    });
  } catch (e) {
    return "Search error: " + e.message;
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// CONVERSATION HISTORY - Simpan max 10 pesan terakhir per user (hemat token)
// ═════════════════════════════════════════════════════════════════════════════════════

const MAX_HISTORY = 10; // max pesan terakhir
const conversationHistory = new Map(); // chatId -> [{role, content}]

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
}

function clearHistory(chatId) {
  conversationHistory.delete(chatId);
}

// ══════════════════════════════════════════════════════════════════════════════════════════
// TOOL: Image Generation (Pollinations AI - Free)
// ═════════════════════════════════════════════════════════════════════════════════════════════

async function generateImage(prompt) {
  try {
    // Encode prompt
    const encoded = encodeURIComponent(prompt.substring(0, 100));
    const url = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=1`;
    
    // Returns object with URL and caption
    return { 
      type: "image", 
      url: url,
      caption: `🎨 Gambar: "${prompt}"`
    };
  } catch (e) {
    return "Gagal generate gambar";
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

// ═════════════════════════════════════════════════════════════════════════════════════════════
// TOOL: Vision (Groq) - Untuk gambar
// ═════════════════════════════════════════════════════════════════════════════════════════════

async function analyzeImage(imageUrl, question) {
  if (!visionClient) return "Vision belum siap";
  
  try {
    const completion = await visionClient.chat.completions.create({
      model: GROQ_VISION_MODEL,
      messages: [
        { 
          role: "user", 
          content: [
            { type: "image_url", image_url: { url: imageUrl } },
            { type: "text", text: question || "Apa yang ada di gambar ini?" }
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

async function chatWithTools(text, imageUrl = null, chatId = null) {
  if (!groqClient) return "Maaf, AI belum siap.";
  
  // Default chatId untuk history
  const userId = chatId || "default";
  
  // Lowercase untuk detection
  const lowerText = text.toLowerCase();
  const originalText = text;
  
  // DETECT INTENT - strict matching
  const needSearch = (
    lowerText.startsWith("cari ") || 
    lowerText.startsWith("search ") ||
    lowerText.startsWith("carikan ") ||
    lowerText.includes("cari di web") ||
    lowerText.includes("search di") ||
    lowerText.startsWith("http://") || 
    lowerText.startsWith("https://")
  );
  
  const needImageGen = (
    lowerText.startsWith("buatkan gambar") ||
    lowerText.startsWith("generate gambar") ||
    lowerText.startsWith("gambar ") ||
    lowerText.startsWith("buat gambar") ||
    lowerText.startsWith("ciptakan gambar") ||
    lowerText.startsWith("bikin gambar") ||
    lowerText.startsWith("bikinin gambar") ||
    lowerText.includes(" buatkan ") ||
    lowerText.includes(" buatin ") ||
    lowerText.includes(" bikin ") ||
    lowerText.includes(" buatin ") && lowerText.includes(" gambar") ||
    lowerText.includes(" buat ") && lowerText.includes(" gambar") ||
    lowerText.match(/bisa\s+(buat|bikin|ciptakan).*gambar/i) ||
    lowerText.match(/^(bikin|buatin|bentuk)\s+/i)
  );
  
  const needVision = imageUrl !== null;
  
  try {
    // Tool: Image Generation - HANYA jika minta spesifik
    if (needImageGen) {
      const prompt = originalText
        .replace(/^(buatkan gambar|generate gambar|gambar|buat gambar|ciptakan gambar|bikin gambar|bikinin gambar|buatin gambar|bikinin|bikin|buat|buatin)\s*/i, "")
        .trim();
      
      if (!prompt || prompt.length < 2) {
        return "Minta gambar apa? Contoh: 'buatkan gambar kucing lucu'";
      }
      
      console.log("🎨 Generate image:", prompt.substring(0, 30));
      const imgResult = await generateImage(prompt);
      return imgResult; // Already returns { type: "image", url, caption }
    }
    
    // Tool: Vision - HANYA jika ada gambar
    if (needVision && imageUrl) {
      console.log("👁️ Vision analysis...");
      const visionResult = await analyzeImage(imageUrl, originalText);
      return visionResult;
    }
    
    // Tool: Web Search - HANYA jika minta SPESIFIK
    if (needSearch) {
      // Extract query
      let query = originalText
        .replace(/^(cari|search|carikan|cari di web|search di)\s*/i, "")
        .trim();
      
      // Jika user kirim link, search judul/link itu
      if (originalText.startsWith("http")) {
        query = originalText;
      }
      
      if (!query || query.length < 2) {
        return "Cari apa? Contoh: 'cari recipes nasi goreng'";
      }
      
      const searchResult = await webSearch(query);
      return searchResult;
    }
    
    // Normal chat - Groq text model WITH history
    const history = getHistory(userId);
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      ...history,
      { role: "user", content: originalText }
    ];
    
    const completion = await groqClient.chat.completions.create({
      model: GROQ_MODEL,
      messages: messages,
      temperature: 0.7,
      max_tokens: 256
    });

    const botReply = completion.choices[0]?.message?.content?.trim() || "Oke";
    
    // Add to history
    addToHistory(userId, "user", originalText);
    addToHistory(userId, "assistant", botReply);
    
    return botReply;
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
      
      const reply = await chatWithTools(text, imageUrl, msg.from);
      
      if (reply && typeof reply === "object" && reply.type === "image") {
        // Download & send image as media (lebih reliable dari fromUrl)
        try {
          const media = await downloadAndCreateMedia(reply.url);
          await msg.reply(media, null, { caption: reply.caption || "" });
          console.log("📤 OUT: [IMAGE MEDIA]");
        } catch (e) {
          console.log("⚠️ Download failed:", e.message, "- fallback ke URL");
          // Fallback ke URL jika download gagal
          await msg.reply(reply.url);
          console.log("📤 OUT: [IMAGE URL - FALLBACK]");
        }
      } else {
        await msg.reply(reply);
        console.log("📤 OUT:", reply.substring(0, 50));
      }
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

// Jeda 3 detik sebelum browser init
setTimeout(() => {
  client.initialize().catch(err => {
    console.error("❌ Init error:", err.message);
  });
}, 3000);

console.log("🤖 Bot initializing dalam 3 detik... ID:", BOT_ID);