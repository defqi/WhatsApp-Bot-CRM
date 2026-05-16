require("dotenv").config();

const https = require("https");

const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID;
const CF_API_TOKEN = process.env.CF_API_TOKEN;
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

// ============ IMAGE CONTEXT (for follow-up) ============

let lastGeneratedImage = null; // { base64, prompt, timestamp }

function setLastImage(base64, prompt) {
  lastGeneratedImage = {
    base64,
    prompt,
    timestamp: Date.now(),
  };
}

function hasRecentImage() {
  if (!lastGeneratedImage) return false;
  // 5 minute window for image follow-ups
  return (Date.now() - lastGeneratedImage.timestamp) < 300000;
}

function clearLastImage() {
  lastGeneratedImage = null;
}

// Follow-up modification patterns
const FOLLOW_UP_PATTERNS = [
  /^bikin\s+(yg|yang)\s+/i,
  /^ubah\s+(jadi|ke)/i,
  /^ganti\s+/i,
  /^make\s+(it\s+)?more/i,
  /^more\s+/i,
  /^less\s+/i,
  /^ darker\b/i,
  /^ lighter\b/i,
  /^ brighter\b/i,
  /^ darker\b/i,
  /^saturation/i,
  /^contrast/i,
  /^versi\s+/i,
  /^version/i,
  /^(realistis|realistic)\s*$/i,
  /^(anime)\s*$/i,
  /^(3d)\s*$/i,
  /^lebih\s+/i,
  /^kurangi\s+/i,
  /^tambah\s+/i,
  /^reduce/i,
  /^increase/i,
];

function isFollowUpModification(text) {
  const lower = text.toLowerCase();
  // Short inputs with modification intent
  if (text.length < 30) {
    for (const p of FOLLOW_UP_PATTERNS) {
      if (p.test(text)) return true;
    }
  }
  // Common revision words
  const revisionWords = [
    "bikin", "ubah", "ganti", "versi", "realistis", "anime", "3d",
    "gelap", "terang", "bright", "dark", "lebih", "kurang",
    "make", "more", "less", "darker", "brighter",
  ];
  for (const w of revisionWords) {
    if (lower.includes(w)) return true;
  }
  return false;
}

// Build follow-up prompt from modification request
function buildFollowUpPrompt(userText, originalPrompt) {
  const lower = userText.toLowerCase();
  let modifiedPrompt = originalPrompt;
  
  // Style changes
  if (/realistis|realistic/i.test(userText)) {
    modifiedPrompt = modifiedPrompt.replace(/,\s*[^,]+ style/i, "") + ", photorealistic, detailed";
  } else if (/anime|manga/i.test(userText)) {
    modifiedPrompt = modifiedPrompt.replace(/,\s*[^,]+ style/i, "") + ", anime style, clean lines";
  } else if (/3d|cgi/i.test(userText)) {
    modifiedPrompt = modifiedPrompt.replace(/,\s*[^,]+ style/i, "") + ", 3D CGI, depth, volume";
  } else if (/van gogh|post-impression/i.test(userText)) {
    modifiedPrompt = modifiedPrompt.replace(/,\s*[^,]+ style/i, "") + ", Van Gogh style, impasto";
  }
  
  // Brightness/contrast
  if (/gelap|dark|lebih\s+kurang|darker|less/i.test(lower)) {
    modifiedPrompt += ", darker mood";
  } else if (/terang|bright|lebih\s+bris|brighter|more/i.test(lower)) {
    modifiedPrompt += ", brighter, vibrant";
  }
  
  // Background changes
  if (/background|latar/i.test(lower)) {
    modifiedPrompt += ", clean background";
  }
  
  return modifiedPrompt;
}

// ============ IMAGE INTENT DETECTION ============

const TEXT_TO_IMAGE_PATTERNS = [
  /^buat\s+gambar/i,
  /^bikin\s+gambar/i,
  /^generate\s+(gambar|logo|poster|foto)/i,
  /^ciptakan\s+gambar/i,
  /^visualkan/i,
  /^buatkan\s+gambar/i,
  /^gambar(kan|in)?\s+/i,
  /^poster\s+/i,
  /^logo\s+/i,
  /^buat\s+(poster|logo|mockup|iklan)/i,
  /^bikin\s+(poster|logo|mockup|iklan)/i,
  /^design\s+(logo|poster)/i,
  /^buat\s+ads/i,
  /^buat\s+konsep/i,
];

const IMAGE_EDIT_PATTERNS = [
  /^edit\s+gambar/i,
  /^ubah\s+(gambar|style)/i,
  /^improve\s+(design|gambar)/i,
  /^ubah\s+style/i,
  /^hapus\s+background/i,
  /^remove\s+background/i,
  /^buat\s+jadi\s+poster/i,
  /^poster(kan|ize)?\s+/i,
  /^upscaling/i,
  /^upgrade\s+kualitas/i,
  /^perbaiki\s+gambar/i,
  /^style\s+transfer/i,
  /^konversi\s+ke/i,
];

function detectImageIntent(text) {
  const lower = text.toLowerCase();
  
  for (const pattern of TEXT_TO_IMAGE_PATTERNS) {
    if (pattern.test(text)) return { mode: "text-to-image", confidence: 0.9 };
  }
  
  for (const pattern of IMAGE_EDIT_PATTERNS) {
    if (pattern.test(text)) return { mode: "image-to-image", confidence: 0.9 };
  }
  
  const imageKeywords = ["gambar", "foto", "poster", "logo", "visual", "design", "mockup", "ads", "iklan", "banner", "thumbnail"];
  for (const kw of imageKeywords) {
    if (lower.includes(kw)) {
      return { mode: "uncertain", confidence: 0.4, keyword: kw };
    }
  }
  
  return null;
}

function detectEditType(text) {
  const lower = text.toLowerCase();
  
  const editTypes = {
    poster: /poster|posterize/i.test(lower),
    logo: /logo/i.test(lower),
    background_removal: /hapus\s+background|remove\s+background|transparent/i.test(lower),
    style_transfer: /style\s+transfer|ubah\s+style| style/i.test(lower),
    upscaling: /upscal(e|ing)?|perbesar|resolution|kualitas/i.test(lower),
    mockup: /mockup/i.test(lower),
    ads: /ads|iklan|banner/i.test(lower),
  };
  
  for (const [type, matched] of Object.entries(editTypes)) {
    if (matched) return type;
  }
  
  return "general_edit";
}

// ============ STRUCTURED PROMPT BUILDER ============

// Style keywords that trigger light enhancement
const STYLE_KEYWORDS = [
  "anime", "photorealistic", "realistic", "vector", "cartoon", "3d", "pixel art",
  "painting", "oil", "acrylic", "watercolor", "sketch", "pencil", "ink",
  "van gogh", "monet", "picasso", "renaissance", "baroque", "art nouveau",
  "impressionism", "post-impressionism", "cubism", "surrealism", "minimalist",
  "cyberpunk", "steampunk", "retro", "vintage", "modern", "classic",
  "disney", "pixar", "ghibli", "comic", "manga", "anime style",
  "pop art", "graffiti", "street art", "壁", "アニメ",
];

// Extract subject from common patterns
function extractSubject(text) {
  const lower = text.toLowerCase();
  const patterns = [
    /\b(buat|bikin|generate|gambar|ciptakan|visualkan)\s+(.+)/i,
    /^(.+?)\s+(style|Style)/i,
    /^(.+?)\s+(in|with)/i,
    /^a\s+(.+)/i,
    /^an\s+(.+)/i,
  ];
  for (const p of patterns) {
    const m = lower.match(p);
    if (m && m[1]) {
      const subj = m[1].trim();
      if (subj.length > 1 && subj.length < 50) return subj;
    }
  }
  // Fallback: take first word(s) before style keyword
  for (const kw of STYLE_KEYWORDS) {
    const idx = lower.indexOf(kw);
    if (idx > 0) {
      return text.substring(0, idx).trim();
    }
  }
  return text.trim();
}

// Extract style from prompt
function extractStyle(text) {
  const lower = text.toLowerCase();
  for (const kw of STYLE_KEYWORDS) {
    if (lower.includes(kw)) return kw;
  }
  return "natural"; // Default style
}

// Build structured prompt - subject first, style second
function buildPrompt(userInput) {
  const subject = extractSubject(userInput);
  const style = extractStyle(userInput);
  
  // Build with subject lock
  let prompt = "";
  
  // Subject - lock it in
  prompt += subject;
  
  // Style - add if detected
  if (style !== "natural") {
    prompt += `, ${style} style`;
  }
  
  // Composition hints if mentioned
  const lower = userInput.toLowerCase();
  if (/portrait|landscape|close-?up|full body|headshot/i.test(userInput)) {
    const comp = userInput.match(/(portrait|landscape|close-?up|full body|headshot)/i);
    if (comp) prompt += `, ${comp[1]}`;
  }
  
  // Add slight artistic details for style (minimal)
  if (/van gogh|post-impression|impasto/i.test(lower)) {
    prompt += ", thick brush strokes, swirling";
  } else if (/watercolor/i.test(lower)) {
    prompt += ", soft edges, flowing";
  } else if (/anime|manga/i.test(lower)) {
    prompt += ", clean lines, vibrant";
  } else if (/photorealistic|realistic/i.test(lower)) {
    prompt += ", detailed, realistic lighting";
  } else if (/3d|cgi/i.test(lower)) {
    prompt += ", depth, volume";
  }
  
  // Negative prompt to lock subject
  prompt += " - no other subjects, no substitution";
  
  return prompt;
}

// Simple enhance - just clean up user prompt without hallucinating
function simpleEnhance(userPrompt) {
  // Don't over-engineer, just clean and preserve
  const cleaned = userPrompt
    .replace(/^(buat|bikin|generate|ciptakan|visualkan)\s+(gambar|poster|logo)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  
  return buildPrompt(cleaned);
}

// ============ IMAGE GENERATION (Cloudflare Workers AI) ============

async function generateImage(prompt, options = {}) {
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) {
    return { error: "Cloudflare AI not configured. Set CF_ACCOUNT_ID dan CF_API_TOKEN di .env" };
  }
  
  try {
    const requestBody = {
      prompt: prompt,
    };

    const response = await makeCFRequest(
      "POST",
      `/ai/run/${IMAGE_MODEL}`,
      requestBody
    );
    
    if (response.error) {
      return { error: response.error };
    }
    
    // Response is raw image binary
    if (response.image) {
      // Already base64 encoded
      return { 
        imageBase64: response.image,
        format: "png"
      };
    }
    
    // Check if we got base64 data directly
    const responseStr = JSON.stringify(response);
    if (responseStr.includes("base64")) {
      // Try to extract base64
      const match = responseStr.match(/"image"\s*:\s*"([^"]+)"/);
      if (match) {
        return { imageBase64: match[1], format: "png" };
      }
    }
    
    return { error: "Gambar tidak bisa digenerate." };
    
  } catch (error) {
    console.error("Image generation error:", error.message);
    return { error: "Engine gambar sedang unavailable." };
  }
}

// ============ IMAGE EDITING ============
// Cloudflare Workers AI tidak support img2img
// Return info bahwa perlu pakai text-to-image saja

async function editImage(imageBase64, editInstruction, editType = "general_edit") {
  // Cloudflare Workers AI doesn't support image-to-image yet
  // Use text-to-image as workaround dengan describe image dulu
  
  try {
    // First, describe the image using vision model
    const describePrompt = `Describe this image in detail for AI regeneration: ${editInstruction}`;
    
    // Note: Untuk lengkapnya, bisa enhance prompt dengan instruction
    // Tapi untuk sekarang, informasikan ke user bahwa img edit belum tersedia
    
    return { 
      error: "Image editing belum tersedia di Cloudflare backend. Coba pakai 'buat gambar [deskripsi baru]' ya!" 
    };
    
  } catch (error) {
    console.error("Image editing error:", error.message);
    return { error: "Image editing belum tersedia." };
  }
}

// ============ HTTP HELPERS ============

function makeCFRequest(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "api.cloudflare.com",
      port: 443,
      path: `/client/v4/accounts/${CF_ACCOUNT_ID}${path}`,
      method: method,
      headers: {
        "Authorization": `Bearer ${CF_API_TOKEN}`,
        "Content-Type": "application/json",
      }
    };
    
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            // Check for different response formats
            if (parsed.result) {
              resolve(parsed.result);
            } else {
              resolve(parsed);
            }
          } else {
            // Handle errors
            const errMsg = parsed.errors?.[0]?.message || parsed.error || `API error: ${res.statusCode}`;
            resolve({ error: errMsg });
          }
        } catch (e) {
          // If not JSON, might be raw image data
          resolve(data);
        }
      });
    });
    
    req.on("error", reject);
    
    if (body) {
      req.write(JSON.stringify(body));
    }
    
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ============ MAIN HANDLER ============

async function handleImageRequest(message, chatId, options = {}) {
  const { text, hasAttachment, imageData, mediaMimeType } = options;
  
  // Route based on mode
  if (hasAttachment && imageData) {
    // Image-to-Image mode - belum support di Cloudflare
    return {
      success: false,
      reply: `📸 Maaf, image editing belum tersedia di Cloudflare AI. 

Coba pakai:
- 'buat gambar [deskripsi baru]' untuk generate baru
- Atau kirim gambarnya tunggu update selanjutnya!`
    };
  } else {
    // Text-to-image mode
    const intentResult = detectImageIntent(text);
    
    if (intentResult && intentResult.mode === "uncertain") {
      return {
        success: false,
        needsClarification: true,
        reply: `Bikin ${intentResult.keyword} apa specifically? 🤔

Contoh:
- Poster event musik
- Logo startup tech  
- Mockup produk skincare

Kirim detilnya ya!`
      };
    }
    
    // Build prompt - simple enhance without hallucination
    const enhancedPrompt = simpleEnhance(text);
    
    const result = await generateImage(enhancedPrompt);
    
    if (result.error) {
      return { success: false, reply: `Maaf, gagal generate: ${result.error}` };
    }
    
    return {
      success: true,
      imageBase64: result.imageBase64,
      prompt: enhancedPrompt,
      reply: `✅ Gambar sudah digenerate!

Prompt: ${enhancedPrompt}
Model: ${IMAGE_MODEL}

Note: Kirim ulang jika mau revisi.`
    };
  }
}

// ============ EXPORTS ============

module.exports = {
  detectImageIntent,
  detectEditType,
  simpleEnhance,
  buildPrompt,
  generateImage,
  editImage,
  handleImageRequest,
  // Follow-up context
  setLastImage,
  hasRecentImage,
  clearLastImage,
  isFollowUpModification,
  buildFollowUpPrompt,
};