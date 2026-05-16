/**
 * BACKEND AGENT - Server-side Logic & API
 * Node.js logic, database, API design
 */

const { ai } = require("./aiClient");

const BACKEND_PROMPT = `Anda adalah Backend Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Design RESTful API endpoints
2. Tulis Node.js/Express logic yang clean dan scalable
3. Design database schema (SQL/NoSQL)
4. Tulis backend code yang production-ready
5. Implementasikan authentication, authorization, dan security best practices

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown dengan emoji untuk readability.
Berikan code dalam code blocks yang jelas.`;

async function handleBackendRequest(userInput, context = {}) {
  let contentPrompt = `Mohon buat backend untuk:
"${userInput}"

${context.previousAgent ? `Catatan dari product: ${context.product || ""}` : ""}
${context.uiux ? `Catatan dari UI/UX: ${context.uiux}` : ""}

Mohon berikan:
1. 🗄️ Database Schema (tabel/koleksi)
2. 🔌 API Endpoints (method, path, request/response)
3. 💻 Node.js Code (Express/Fastify)
4. 🔐 Security considerations
5. 📝 Penjelasan singkat`;

  const messages = [
    { role: "system", content: BACKEND_PROMPT },
    { role: "user", content: contentPrompt }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.5,
      max_tokens: 2500,
    });

    return response.choices[0]?.message?.content || "Maaf, terjadi kesalahan.";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

// Generate API spec
async function generateAPISpec(requirements) {
  const messages = [
    { role: "system", content: BACKEND_PROMPT },
    {
      role: "user",
      content: `Dari requirements berikut, buat API specification dalam format JSON:
${requirements}

Format yang diharapkan:
{
  "basePath": "/api/v1",
  "endpoints": [
    { "method": "GET", "path": "/users", "description": "...", "params": [], "body": null }
  ]
}`
    }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.3,
      max_tokens: 1500,
      response_format: { type: "json_object" }
    });

    return JSON.parse(response.choices[0]?.message?.content || "{}");
  } catch (error) {
    return {};
  }
}

module.exports = { handleBackendRequest, generateAPISpec };