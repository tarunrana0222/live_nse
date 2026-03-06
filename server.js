const express = require("express");
const path = require("path");
const cron = require("node-cron");
const { readConfig, writeConfig, fetchNSEData, checkAlerts } = require("./nse-utils");

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(__dirname));

// --- API Routes ---

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "dashboard.html"));
});

app.get("/api/config", (_req, res) => {
  res.json(readConfig());
});

app.post("/api/config", (req, res) => {
  const { indices, scheduleTime } = req.body;

  if (!indices || typeof indices !== "object" || Array.isArray(indices)) {
    return res.status(400).json({ error: "indices must be an object" });
  }

  for (const [name, thresholds] of Object.entries(indices)) {
    if (!thresholds || typeof thresholds !== "object") {
      return res.status(400).json({ error: `Invalid thresholds for "${name}"` });
    }
    const { daily, weekly } = thresholds;
    if (daily !== null && (typeof daily !== "number" || daily < 0)) {
      return res.status(400).json({ error: `daily threshold for "${name}" must be a non-negative number or null` });
    }
    if (weekly !== null && (typeof weekly !== "number" || weekly < 0)) {
      return res.status(400).json({ error: `weekly threshold for "${name}" must be a non-negative number or null` });
    }
  }

  const time = scheduleTime || "12:30";
  if (!/^\d{1,2}:\d{2}$/.test(time)) {
    return res.status(400).json({ error: "scheduleTime must be in HH:MM format" });
  }

  const config = { indices, scheduleTime: time };
  writeConfig(config);

  setupCron(time);

  res.json({ success: true, config });
});

app.get("/api/indices", async (_req, res) => {
  try {
    const data = await fetchNSEData();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: "Failed to fetch NSE data", detail: err.message });
  }
});

app.get("/api/check-now", async (_req, res) => {
  try {
    await checkAlerts();
    res.json({ success: true, message: "Alert check completed" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Cron Schedule (fallback if not using PM2) ---

let cronTask = null;

function setupCron(timeStr) {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }

  const [hour, minute] = timeStr.split(":").map(Number);
  const expr = `${minute} ${hour} * * 1-5`;

  cronTask = cron.schedule(expr, () => {
    checkAlerts();
  }, { timezone: "Asia/Kolkata" });

  console.log(`Cron scheduled for ${timeStr} IST on weekdays (${expr})`);
}

// --- Start (only when run directly, not when required by checker) ---

if (require.main === module) {
  const config = readConfig();
  const schedule = config.scheduleTime || "12:30";

  app.listen(PORT, () => {
    console.log(`NSE Alert Dashboard running at http://localhost:${PORT}`);
    setupCron(schedule);
  });
}

module.exports = app;
