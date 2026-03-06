const fs = require("fs");
const path = require("path");

let scheduleTime = "12:30";
try {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf-8"));
  if (config.scheduleTime) scheduleTime = config.scheduleTime;
} catch {}

const [hour, minute] = scheduleTime.split(":").map(Number);

module.exports = {
  apps: [
    {
      name: "nse-alert",
      script: "checker.js",
      cwd: __dirname,
      autorestart: false,
      cron_restart: `${minute} ${hour} * * 1-5`,
      watch: false,
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
