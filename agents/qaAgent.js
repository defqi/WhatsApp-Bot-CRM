/**
 * QA AGENT - Testing & Quality Assurance
 * Bug finding, testing, code review
 */

const { ai } = require("./aiClient");

const QA_PROMPT = `Anda adalah QA Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Tulis test cases yang komprehensif
2. Find potential bugs dan issues
3. Review code dan give feedback
4. Suggest improvements untuk reliability dan security
5. Buat test plan dan test strategy

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown dengan emoji untuk readability.
Berikan code dalam code blocks jika diperlukan.`;

async function handleQARequest(userInput, context = {}) {
  let contentPrompt = `Mohon buat testing/QA untuk:
"${userInput}"

${context.product ? `Requirements: ${context.product}` : ""}
${context.backend ? `Backend code: ${context.backend}` : ""}
${context.frontend ? `Frontend code: ${context.frontend}` : ""}

Mohon berikan:
1. 🧪 Test Cases (positive & negative)
2. 🐛 Potential Bugs yang perlu diwaspadai
3. 🔍 Code Review Points
4. ✅ Acceptance Criteria
5. 🛡️ Security Considerations
6. 📊 Test Coverage Suggestions`;

  const messages = [
    { role: "system", content: QA_PROMPT },
    { role: "user", content: contentPrompt }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.5,
      max_tokens: 2000,
    });

    return response.choices[0]?.message?.content || "Maaf, terjadi kesalahan.";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

// Generate test cases
async function generateTestCases(requirements, type = "unit") {
  const testType = type === "unit" ? "Jest/Mocha unit tests" : type === "e2e" ? "Playwright/Cypress e2e tests" : "API tests";

  const messages = [
    { role: "system", content: QA_PROMPT },
    {
      role: "user",
      content: `Dari requirements berikut, buat ${testType} dalam format JSON:
${requirements}

Format yang diharapkan:
{
  "tests": [
    { "name": "test name", "type": "positive/negative", "input": "...", "expected": "..." }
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
    return { tests: [] };
  }
}

// Review code for bugs
async function reviewCode(code, language = "javascript") {
  const messages = [
    { role: "system", content: QA_PROMPT },
    {
      role: "user",
      content: `Review code berikut untuk find bugs dan issues:
\`\`\`${language}
${code}
\`\`\`

Mohon berikan:
1. 🐛 Bugs yang ditemukan
2. ⚠️ Potential issues
3. 💡 Recommendations untuk perbaikan
4. 🛡️ Security concerns (jika ada)`
    }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.4,
      max_tokens: 1500,
    });

    return response.choices[0]?.message?.content || "Maaf, terjadi kesalahan.";
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

module.exports = { handleQARequest, generateTestCases, reviewCode };