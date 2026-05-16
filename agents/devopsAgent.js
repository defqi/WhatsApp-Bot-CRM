/**
 * DEVOPS AGENT - Deployment & Server Management
 * Deploy, server config, error fixing
 */

const { ai } = require("./aiClient");
const { exec } = require("child_process");
const path = require("path");

const BOT_DIR = path.join(__dirname, "..");

const DEVOPS_PROMPT = `Anda adalah DevOps Agent dalam tim pengembangan software.
Tugas Anda membantu owner (sebagai PM) untuk:
1. Siapkan deployment pipeline
2. Konfigurasi server (nginx, docker, etc)
3. Debug dan fix deployment errors
4. Setup monitoring dan logging
5. Berikan rekomendasi infrastructure

Selalu respond dalam Bahasa Indonesia yang rapi dan terstruktur.
Gunakan format markdown dengan emoji untuk readability.
Berikan code/commands dalam code blocks yang jelas.`;

function execPromise(command, timeout = 30000) {
  return new Promise((resolve, reject) => {
    exec(command, { maxBuffer: 1024 * 1024, cwd: BOT_DIR, timeout }, (error, stdout, stderr) => {
      if (error) {
        resolve(stderr || error.message);
      } else {
        resolve(stdout || "Command executed successfully");
      }
    });
  });
}

async function handleDevOpsRequest(userInput, context = {}) {
  let contentPrompt = "Mohon bantu dengan devops/deployment untuk:\n";
  contentPrompt += `"${userInput}"\n\n`;
  
  if (context.product) contentPrompt += `Project: ${context.product}\n`;
  if (context.backend) contentPrompt += `Backend: ${context.backend}\n`;
  if (context.frontend) contentPrompt += `Frontend: ${context.frontend}\n`;
  
  contentPrompt += "\nMohon berikan:\n";
  contentPrompt += "1. Docker setup (Dockerfile, docker-compose)\n";
  contentPrompt += "2. Nginx configuration\n";
  contentPrompt += "3. Cloud deployment guide\n";
  contentPrompt += "4. Server requirements\n";
  contentPrompt += "5. Deployment steps\n";
  contentPrompt += "6. Security hardening";

  const messages = [
    { role: "system", content: DEVOPS_PROMPT },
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

// Check server health
async function checkServerHealth() {
  const [uptime, memory, disk, processes] = await Promise.all([
    execPromise("uptime"),
    execPromise("free -h"),
    execPromise("df -h | grep -v tmpfs"),
    execPromise("ps aux --sort=-%cpu | head -10")
  ]);

  return {
    uptime: uptime.trim(),
    memory: memory.trim(),
    disk: disk.trim(),
    processes: processes.trim()
  };
}

// Setup nginx config
async function generateNginxConfig(domain, backendPort = 3000) {
  const config = `
server {
    listen 80;
    server_name ${domain};

    location / {
        proxy_pass http://localhost:${backendPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /static {
        alias /var/www/${domain}/static;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}
`;
  return config;
}

// Generate Dockerfile
async function generateDockerfile(nodeVersion = "18", appDir = ".", port = 3000) {
  const dockerfile = `FROM node:${nodeVersion}-alpine\n\nWORKDIR /app\n\nCOPY package*.json ./\nRUN npm ci --only=production\n\nCOPY . .\n\nEXPOSE ${port}\n\nCMD ["node", "index.js"]`;
  return dockerfile;
}

module.exports = { 
  handleDevOpsRequest, 
  checkServerHealth, 
  generateNginxConfig, 
  generateDockerfile 
};