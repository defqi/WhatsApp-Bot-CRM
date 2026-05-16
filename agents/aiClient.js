/**
 * AI Client - Shared OpenAI/Groq Client
 * Used by all agents
 */

const OpenAI = require("openai");

const ai = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
  timeout: 60000,
  maxRetries: 2,
});

module.exports = { ai };