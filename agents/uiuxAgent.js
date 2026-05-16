/**
 * UI/UX AGENT - Design & User Flow
 * User flow, page structure, wireframe text
 */

const { ai } = require("./aiClient");

const UIUX_PROMPT = `Anda adalah UI/UX Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Buat user flow yang jelas dan logis
2. Design struktur halaman (page structure)
3. Buat wireframe text-based yang detail
4. Berikan rekomendasi UX yang baik
5. Pertimbangkan accessibility dan mobile-first design

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown dengan emoji untuk readability.`;

async function handleUIUXRequest(userInput, context = {}) {
  let contentPrompt = "Mohon design UI/UX untuk:\n";
  contentPrompt += `"${userInput}"\n\n`;
  
  if (context.previousAgent) {
    contentPrompt += `Catatan dari ${context.previousAgent}: ${context.notes || "Tidak ada"}\n`;
  }
  
  contentPrompt += "\nMohon berikan:\n";
  contentPrompt += "1. User Flow (alur user dari start hingga goal)\n";
  contentPrompt += "2. Struktur Halaman (page structure)\n";
  contentPrompt += "3. Wireframe Text (layout dalam format text)\n";
  contentPrompt += "4. Rekomendasi UX\n";
  contentPrompt += "5. Pertimbangan Mobile-First";

  const messages = [
    { role: "system", content: UIUX_PROMPT },
    { role: "user", content: contentPrompt }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.7,
      max_tokens: 2000,
    });

    return response.choices[0]?.message?.content || "Maaf, terjadi kesalahan.";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

// Generate component list from requirements
async function generateComponentList(requirements) {
  const messages = [
    { role: "system", content: UIUX_PROMPT },
    {
      role: "user",
      content: `Dari requirements berikut, buat daftar komponen UI dalam format JSON:
${requirements}

Format yang diharapkan:
[
  { "component": "nama komponen", "type": "atom/molecule/organism", "props": ["prop1", "prop2"] }
]`
    }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.3,
      max_tokens: 1000,
      response_format: { type: "json_object" }
    });

    return JSON.parse(response.choices[0]?.message?.content || "[]");
  } catch (error) {
    return [];
  }
}

module.exports = { handleUIUXRequest, generateComponentList };