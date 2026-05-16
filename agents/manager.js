/**
 * MANAGER - Orchestrator Agent
 * Pusat kontrol yang mengatur semua agent agar bisa bekerja sama dalam satu task.
 */

const { handleProductRequest } = require("./productAgent");
const { handleUIUXRequest } = require("./uiuxAgent");
const { handleBackendRequest } = require("./backendAgent");
const { handleFrontendRequest } = require("./frontendAgent");
const { handleQARequest } = require("./qaAgent");
const { handleDevOpsRequest } = require("./devopsAgent");

// Keywords untuk mendeteksi task kompleks
const COMPLEX_KEYWORDS = [
  "bikin aplikasi",
  "buat aplikasi",
  "build system",
  "create app",
  "make app",
  "develop app",
  "app baru",
  "aplikasi baru",
  "fullstack",
  "end to end",
  "e2e",
  "complete app",
  "deploy app",
  "shipping app",
];

// Keywords untuk routing ke agent spesifik
const AGENT_ROUTES = {
  backend: ["backend", "api", "server", "database", "db", "endpoint", "rest"],
  frontend: ["frontend", "html", "css", "react", "vue", "ui", "tampilan"],
  uiux: ["uiux", "ui", "ux", "design", "wireframe", "user flow"],
  devops: ["devops", "deploy", "server", "docker", "cloud", "ci/cd", "deployment"],
  qa: ["qa", "test", "testing", "bug", "review", "quality"],
  product: ["product", "requirement", "ide", "fitur", "spec"],
};

/**
 * Analisa intent dari message
 */
function analyzeIntent(message) {
  const lower = message.toLowerCase();

  // Cek apakah task kompleks
  for (const keyword of COMPLEX_KEYWORDS) {
    if (lower.includes(keyword)) {
      return { type: "complex", complexity: "multi-agent pipeline" };
    }
  }

  // Cek routing ke agent spesifik
  for (const [agent, keywords] of Object.entries(AGENT_ROUTES)) {
    for (const keyword of keywords) {
      if (lower.includes(keyword)) {
        return { type: "simple", agent, complexity: "single agent" };
      }
    }
  }

  // Default ke product agent untuk ide/project
  return { type: "simple", agent: "product", complexity: "default" };
}

/**
 * Jalankan pipeline collaboration untuk task kompleks
 */
async function runPipeline(message) {
  const results = {};

  try {
    // Step 1: Product Agent - analisa requirement
    console.log("[MANAGER] → Running productAgent...");
    results.product = await handleProductRequest(message);

    // Step 2: UI/UX Agent - design (parallel dengan backend)
    console.log("[MANAGER] → Running uiuxAgent...");
    results.uiux = await handleUIUXRequest(results.product);

    // Step 3: Backend Agent
    console.log("[MANAGER] → Running backendAgent...");
    results.backend = await handleBackendRequest(results.product);

    // Step 4: Frontend Agent
    console.log("[MANAGER] → Running frontendAgent...");
    results.frontend = await handleFrontendRequest(results.uiux);

    // Step 5: QA Agent
    console.log("[MANAGER] → Running qaAgent...");
    results.qa = await handleQARequest(results.frontend);

    // Step 6: DevOps Agent
    console.log("[MANAGER] → Running devopsAgent...");
    results.devops = await handleDevOpsRequest(results.backend);
  } catch (error) {
    console.error("[MANAGER] Pipeline error:", error);
    throw error;
  }

  return results;
}

/**
 * Format response sesuai spesifikasi
 */
function formatResponse(results) {
  let output = "";

  if (results.product) {
    output += "=== PRODUCT ===\n";
    output += results.product + "\n\n";
  }

  if (results.uiux) {
    output += "=== UI/UX ===\n";
    output += results.uiux + "\n\n";
  }

  if (results.backend) {
    output += "=== BACKEND ===\n";
    output += results.backend + "\n\n";
  }

  if (results.frontend) {
    output += "=== FRONTEND ===\n";
    output += results.frontend + "\n\n";
  }

  if (results.qa) {
    output += "=== QA ===\n";
    output += results.qa + "\n\n";
  }

  if (results.devops) {
    output += "=== DEVOPS ===\n";
    output += results.devops + "\n\n";
  }

  return output.trim();
}

/**
 * Jalankan agent tunggal untuk simple task
 */
async function runSingleAgent(message, agentName) {
  switch (agentName) {
    case "product":
      return await handleProductRequest(message);
    case "uiux":
      return await handleUIUXRequest(message);
    case "backend":
      return await handleBackendRequest(message);
    case "frontend":
      return await handleFrontendRequest(message);
    case "qa":
      return await handleQARequest(message);
    case "devops":
      return await handleDevOpsRequest(message);
    default:
      return await handleProductRequest(message);
  }
}

/**
 * Main handler untuk task
 * @param {string} message - Input dari user
 * @returns {Promise<string>} Response hasil processing
 */
async function handleTask(message) {
  try {
    console.log("[MANAGER] Handling task:", message?.substring(0, 50));

    // Direct product agent for "asdef chat product"
    if (message.toLowerCase().includes("asdef chat product")) {
      console.log("[MANAGER] → Direct to productAgent (asdef chat product)");
      return await handleProductRequest(message);
    }

    // Analyse intent
    const intent = analyzeIntent(message);
    console.log("[MANAGER] Intent:", intent);

    // Route based on intent
    if (intent.type === "complex" || intent.complexity === "multi-agent pipeline") {
      // Run full pipeline
      console.log("[MANAGER] Running multi-agent pipeline...");
      const results = await runPipeline(message);
      return formatResponse(results);
    } else {
      // Run single agent
      console.log("[MANAGER] Running single agent:", intent.agent);
      const response = await runSingleAgent(message, intent.agent);
      return response;
    }
  } catch (error) {
    console.error("[MANAGER] Error:", error);
    return `❌ Error: ${error.message}`;
  }
}

module.exports = {
  handleTask,
  analyzeIntent,
  runPipeline,
  runSingleAgent,
  formatResponse,
};