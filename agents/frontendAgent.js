/**
 * FRONTEND AGENT - UI Implementation
 * HTML/React, component implementation
 */

const { ai } = require("./aiClient");

const FRONTEND_PROMPT = `Anda adalah Frontend Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Implementasikan UI dari design yang sudah ada
2. Tulis HTML/CSS/JavaScript atau React code
3. Buat komponen yang reusable dan clean
4. Implementasikan responsive design
5. Ikuti best practices (semantic HTML, accessibility, performance)

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown dengan emoji untuk readability.
Berikan code dalam code blocks yang jelas dengan syntax highlighting.`;

async function handleFrontendRequest(userInput, context = {}) {
  let contentPrompt = `Mohon implementasikan frontend untuk:
"${userInput}"

${context.product ? `Requirements dari product: ${context.product}` : ""}
${context.uiux ? `Design dari UI/UX: ${context.uiux}` : ""}
${context.backend ? `API dari backend: ${context.backend}` : ""}

Mohon berikan:
1. 📁 Struktur file
2. 💻 Code (HTML/React/CSS)
3. 🎨 Styling approach
4. 🔗 Bagaimana connect ke backend
5. 📝 Cara install dan run`;

  if (context.framework === "react") {
    contentPrompt += "\nGunakan React dengan functional components dan hooks.";
  } else if (context.framework === "html") {
    contentPrompt += "\nGunakan vanilla HTML/CSS/JS.";
  }

  contentPrompt += "\n\nOutput harus ready to copy-paste dan jalan.";

  const messages = [
    { role: "system", content: FRONTEND_PROMPT },
    { role: "user", content: contentPrompt }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.5,
      max_tokens: 3000,
    });

    return response.choices[0]?.message?.content || "Maaf, terjadi kesalahan.";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

// Generate component code
async function generateComponentCode(componentName, props = {}) {
  const messages = [
    { role: "system", content: FRONTEND_PROMPT },
    {
      role: "user",
      content: `Buat React component "${componentName}" dengan props:
${JSON.stringify(props, null, 2)}

Berikan full code yang ready to use.`
    }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.3,
      max_tokens: 1500,
    });

    return response.choices[0]?.message?.content || "";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

module.exports = { handleFrontendRequest, generateComponentCode };