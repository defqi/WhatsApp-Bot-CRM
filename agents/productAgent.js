/**
 * PRODUCT AGENT - Ideation & Project Planning
 * Breakdown ideas into features and task lists
 */

const { ai } = require("./aiClient");

const PRODUCT_PROMPT = `Anda adalah Product Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Meng breakdown ide / request menjadi fitur-fitur yang jelas
2. Analisa requirements dan buat functional requirements
3. Buat task list yang bisa dijalankan oleh tim developer
4. Berikan estimasi complexity (sederhana/menengah/sulit)

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown untuk readability.`;

async function handleProductRequest(userInput, context = {}) {
  const messages = [
    {
      role: "system",
      content: `
Jawab sangat singkat.

Aturan:
- max 4 baris
- tiap baris max 6 kata
- tanpa tambahan apapun

Format:
Insight:
Kritik:
Saran:
Pertanyaan:
`
},
    { role: "user", content: `Context: ${context.notes || "none"}\nRequest: ${userInput}` }
  ];

  try {
    const response = await ai.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      temperature: 0.7,
      max_tokens: 80,
    });

    const raw = response.choices?.[0]?.message?.content || "";

    const lines = raw
      .replace(/\r/g, "")
      .split("\n")
      .filter(Boolean)
      .slice(0, 4);

    const short = lines.map(line => {
  return line
    .replace(/Insight:|Kritik:|Saran:|Pertanyaan:/g, "")
    .trim();
});

    return [
      "Insight: " + (short[0] || "-"),
      "Kritik: " + (short[1] || "-"),
      "Saran: " + (short[2] || "-"),
      "Pertanyaan: " + (short[3] || "-"),
    ].join("\n");
  } catch (error) {
    return `❌ Error: ${error.message}`;
  }
}

// Generate task list from requirements
async function generateTaskList(requirements) {
  const messages = [
    { role: "system", content: PRODUCT_PROMPT },
    {
      role: "user",
      content: `Dari requirements berikut, buat task list dalam format JSON:
${requirements}

Format yang diharapkan:
[
  { "task": "nama task", "priority": "high/medium/low", "agent": "backend/frontend/qa/devops" }
]`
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

    return JSON.parse(response.choices[0]?.message?.content || "[]");
  } catch (error) {
    return [];
  }
}

module.exports = { handleProductRequest, generateTaskList };
