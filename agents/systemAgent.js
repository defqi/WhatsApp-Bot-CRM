/**
 * SYSTEM AGENT - Server Control & System Management
 * Owner only access
 */

const { exec } = require("child_process");
const path = require("path");

const BOT_DIR = path.join(__dirname, "..");

const ALLOWED_COMMANDS = [
  "pm2 restart", "pm2 stop", "pm2 start", "pm2 list", "pm2 status",
  "pm2 logs", "pm2 monit", "pm2 desc", "pm2 info",
  "uptime", "df -h", "free -h", "ps aux", "date", "hostname",
  "whoami", "ls -la", "ls", "pwd", "cat", "tail", "head",
  "git pull", "git status", "git log",
  "node --version", "npm --version", "git --version"
];

const DANGEROUS_COMMANDS = [
  "rm -rf", "dd if=", "mkfs", "shutdown", "reboot", "init 0", "init 6",
  "> /dev/", "curl | sh", "wget | sh", "chmod 777", "chown -R"
];

function execPromise(command, timeout = 30000) {
  return new Promise((resolve, reject) => {
    exec(command, { maxBuffer: 1024 * 1024, cwd: BOT_DIR, timeout }, (error, stdout, stderr) => {
      if (error) {
        resolve(stderr || error.message);
      } else {
        resolve(stdout || "Command executed successfully (no output)");
      }
    });
  });
}

function isCommandSafe(cmd) {
  const lower = cmd.toLowerCase();
  for (const danger of DANGEROUS_COMMANDS) {
    if (lower.includes(danger)) return false;
  }
  return true;
}

async function handleSystemCommand(command) {
  const lower = command.toLowerCase().trim();
  let response = "";

  // Restart bot
  if (lower === "restart" || lower === "bot restart") {
    await execPromise("pm2 restart asdef-personal");
    return "🔄 Bot ASDEF sedang direstart...";
  }

  // Stop bot
  if (lower === "stop" || lower === "bot stop") {
    await execPromise("pm2 stop asdef-personal");
    return "⏹️ Bot ASDEF dihentikan.";
  }

  // Start bot
  if (lower === "start" || lower === "bot start") {
    await execPromise("pm2 start asdef-personal");
    return "▶️ Bot ASDEF dijalankan.";
  }

  // Status
  if (lower === "status") {
    const result = await execPromise("pm2 list");
    return "📊 **PM2 Status:**\n```\n" + result.trim().substring(0, 2000) + "\n```";
  }

  // Logs
  if (lower === "logs") {
    const result = await execPromise("pm2 logs asdef-personal --lines 25 --nostream");
    return "📝 **Bot Logs (25 baris):**\n```\n" + result.trim().substring(0, 2500) + "\n```";
  }

  // Error logs
  if (lower === "error logs" || lower === "errors") {
    const result = await execPromise("pm2 logs asdef-personal --err --lines 15 --nostream");
    return "🚨 **Error Logs:**\n```\n" + result.trim().substring(0, 1500) + "\n```";
  }

  // Uptime
  if (lower === "uptime") {
    const result = await execPromise("uptime");
    return "⏱️ **Uptime:**\n" + result.trim();
  }

  // Disk usage
  if (lower === "df" || lower === "disk") {
    const result = await execPromise("df -h | grep -v tmpfs");
    return "💾 **Disk Usage:**\n```\n" + result.trim().substring(0, 1500) + "\n```";
  }

  // Memory
  if (lower === "free" || lower === "memory") {
    const result = await execPromise("free -h");
    return "🧠 **Memory Usage:**\n```\n" + result.trim() + "\n```";
  }

  // Processes
  if (lower === "ps" || lower === "processes") {
    const result = await execPromise("ps aux --sort=-%cpu | head -15");
    return "📊 **Top Processes:**\n```\n" + result.trim().substring(0, 2500) + "\n```";
  }

  // Server info
  if (lower === "server info" || lower === "info") {
    const [uptime, date, hostname] = await Promise.all([
      execPromise("uptime"),
      execPromise("date"),
      execPromise("hostname")
    ]);
    return [
      "🖥️ **Server Info:**",
      "",
      "📅 " + date.trim(),
      "⏱️ " + uptime.trim(),
      "🏷️ " + hostname.trim(),
      "",
      "🤖 Bot: ASDEF Multi-Agent",
      "📱 Status: Online"
    ].join("\n");
  }

  // Deploy (git pull + npm install + restart)
  if (lower === "deploy") {
    response = "🚀 Memulai deployment...\n";
    
    const gitPull = await execPromise("git pull origin main 2>&1 || git pull 2>&1");
    response += "📦 Git pull:\n```\n" + gitPull.substring(0, 500) + "\n```\n";
    
    const npmInstall = await execPromise("npm install --production 2>&1");
    response += "📦 NPM install:\n```\n" + npmInstall.substring(0, 500) + "\n```\n";
    
    await execPromise("pm2 restart asdef-personal");
    response += "✅ Deployment complete! Bot direstart.";
    
    return response;
  }

  // Custom exec command
  if (lower.startsWith("exec ") || lower.startsWith("run ")) {
    const cmd = command.replace(/^(exec|run)\s+/i, "").trim();
    
    if (!isCommandSafe(cmd)) {
      return "⛔ Perintah diblokir untuk keamanan.";
    }
    
    try {
      const result = await execPromise(cmd, 15000);
      return "📤 **Output:**\n```\n" + result.trim().substring(0, 3000) + "\n```";
    } catch (error) {
      return "❌ **Error:**\n" + error.message.substring(0, 500);
    }
  }

  // Help
  if (lower === "help" || lower === "?") {
    return [
      "🖥️ **System Agent Commands:**",
      "",
      "**Server Control:**",
      "• restart - Restart bot",
      "• stop - Stop bot",
      "• start - Start bot",
      "• status - PM2 status",
      "• logs - Bot logs",
      "• error logs - Error logs",
      "",
      "**Server Info:**",
      "• uptime - Server uptime",
      "• df / disk - Disk usage",
      "• free / memory - Memory usage",
      "• ps / processes - Top processes",
      "• server info - All info",
      "",
      "**Other:**",
      "• deploy - Git pull + npm install + restart",
      "• exec <command> - Run custom command",
      "",
      "Usage: `@agent system <command>`"
    ].join("\n");
  }

  return null;
}

module.exports = { handleSystemCommand };