const notifier = require("node-notifier");

// Simple popup notification
notifier.notify({
    title: "API Alert",
    message: "New data found from API",
    icon: __dirname + "/alert.png",
    contentImage: __dirname + "/alert.png",
    sound: true,
    wait: false
});

console.log("Notification sent");
