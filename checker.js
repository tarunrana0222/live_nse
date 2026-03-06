const http = require("http");
const app = require("./server");
const { checkAlerts } = require("./nse-utils");

const PORT = 3000;
const KEEP_ALIVE_MS = 5 * 60 * 1000;

const server = http.createServer(app);

server.listen(PORT, async () => {
  console.log(`Temporary dashboard server started on :${PORT}`);

  try {
    await checkAlerts();
    console.log("Alerts done. Server stays alive for 5 minutes for notification clicks.");
  } catch (err) {
    console.error("Checker error:", err.message);
  }

  setTimeout(() => {
    console.log("5-minute window expired, shutting down.");
    server.close();
    process.exit(0);
  }, KEEP_ALIVE_MS);
});
