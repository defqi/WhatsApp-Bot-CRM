module.exports = {
  apps: [
    {
      name: "prima-assistant-bot",
      script: "index.js",
      cwd: __dirname,
      interpreter: "node",
      autorestart: true,
      watch: false,
      max_memory_restart: "600M",
      env: {
        NODE_ENV: "production"
      }
    },
    {
      name: "prima-assistant-crm",
      script: "crm-dashboard.js",
      cwd: __dirname,
      interpreter: "node",
      autorestart: true,
      watch: false,
      max_memory_restart: "300M",
      env: {
        NODE_ENV: "production",
        CRM_PORT: "3010"
      }
    }
  ]
};
