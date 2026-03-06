const fs = require("fs");
const path = require("path");
const https = require("https");
const notifier = require("node-notifier");

const CONFIG_PATH = path.join(__dirname, "config.json");
const NSE_BASE = "https://www.nseindia.com";
const NSE_API = NSE_BASE + "/api/allIndices";

let nseSessionCookies = "";
let cookieExpiry = 0;

function readConfig() {
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
    } catch {
        return { indices: {}, scheduleTime: "12:30" };
    }

    if (Array.isArray(raw.selectedIndices) && !raw.indices) {
        const indices = {};
        for (const name of raw.selectedIndices) {
            indices[name] = { daily: null, weekly: null };
        }
        raw = { indices, scheduleTime: raw.scheduleTime || "12:30" };
        writeConfig(raw);
    }

    if (!raw.indices || typeof raw.indices !== "object") {
        raw.indices = {};
    }
    raw.scheduleTime = raw.scheduleTime || "12:30";
    return raw;
}

function writeConfig(config) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
}

function httpsGet(url, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = https.get(
            url,
            {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.9",
                    "Accept-Encoding": "identity",
                    ...headers
                }
            },
            res => {
                const cookies = (res.headers["set-cookie"] || []).map(c => c.split(";")[0]).join("; ");
                let body = "";
                res.on("data", chunk => (body += chunk));
                res.on("end", () => resolve({ body, cookies, status: res.statusCode }));
            }
        );
        req.on("error", reject);
        req.setTimeout(15000, () => {
            req.destroy();
            reject(new Error("Request timeout"));
        });
    });
}

async function refreshCookies() {
    const now = Date.now();
    if (nseSessionCookies && now < cookieExpiry) return nseSessionCookies;

    const res = await httpsGet(NSE_BASE);
    if (res.cookies) {
        nseSessionCookies = res.cookies;
        cookieExpiry = now + 4 * 60 * 1000;
    }
    return nseSessionCookies;
}

async function fetchNSEData() {
    const cookies = await refreshCookies();
    const res = await httpsGet(NSE_API, {
        Accept: "application/json",
        Referer: NSE_BASE + "/market-data/live-market-indices",
        Cookie: cookies
    });

    if (res.status !== 200) {
        if (res.status === 401 || res.status === 403) {
            nseSessionCookies = "";
            cookieExpiry = 0;
            const freshCookies = await refreshCookies();
            const retry = await httpsGet(NSE_API, {
                Accept: "application/json",
                Referer: NSE_BASE + "/market-data/live-market-indices",
                Cookie: freshCookies
            });
            if (retry.status !== 200) throw new Error(`NSE API returned ${retry.status}`);
            return JSON.parse(retry.body);
        }
        throw new Error(`NSE API returned ${res.status}`);
    }
    return JSON.parse(res.body);
}

async function checkAlerts() {
    const config = readConfig();
    const indexNames = Object.keys(config.indices);
    if (!indexNames.length) {
        console.log("No indices selected, skipping check.");
        return;
    }

    console.log(`[${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}] Running alert check...`);

    let data;
    try {
        data = await fetchNSEData();
    } catch (err) {
        console.error("Alert check failed: could not fetch NSE data -", err.message);
        return;
    }

    const indices = data.data || [];
    const alerts = [];

    for (const [name, thresholds] of Object.entries(config.indices)) {
        const idx = indices.find(d => d.index === name);
        if (!idx) continue;

        const dailyPct = Math.abs(parseFloat(idx.percentChange) || 0);
        const last = parseFloat(idx.last) || 0;
        const weekAgoVal = parseFloat(idx.oneWeekAgoVal) || 0;
        const weeklyPct = weekAgoVal ? Math.abs(((last - weekAgoVal) / weekAgoVal) * 100) : 0;

        const triggers = [];
        if (thresholds.daily != null && dailyPct >= thresholds.daily) {
            triggers.push(`Daily: ${idx.percentChange > 0 ? "+" : ""}${parseFloat(idx.percentChange).toFixed(2)}%`);
        }
        if (thresholds.weekly != null && weeklyPct >= thresholds.weekly) {
            const weeklySign = last >= weekAgoVal ? "+" : "-";
            triggers.push(`Weekly: ${weeklySign}${weeklyPct.toFixed(2)}%`);
        }

        if (triggers.length) {
            alerts.push({ name, last: idx.last, triggers });
        }
    }

    if (alerts.length === 0) {
        console.log("No alerts triggered.");
        return;
    }

    const promises = [];
    for (let i = 0; i < alerts.length; i++) {
        const a = alerts[i];
        const body = `${a.last} — ${a.triggers.join(", ")}`;
        console.log(`ALERT: ${a.name}: ${body}`);
        if (i > 0) await new Promise(r => setTimeout(r, 500));
        promises.push(sendNotification(`NSE Alert: ${a.name}`, body));
    }
    await Promise.all(promises);
}

function sendNotification(title, message) {
    return new Promise(resolve => {
        notifier.notify(
            {
                title,
                message,
                icon: path.join(__dirname, "alert.png"),
                contentImage: path.join(__dirname, "alert.png"),
                sound: true,
                wait: false,
                open: "http://localhost:3000"
            },
            () => resolve()
        );
    });
}

module.exports = { readConfig, writeConfig, fetchNSEData, checkAlerts, CONFIG_PATH };
