Backend notes

- api/chat.js: provider router (SSE + failover)
- api/learn.js: learning job, cron daily 03:00 UTC, writes to Firestore knowledge
- api/telegram.js: Telegram webhook + channel notifier
- knowledge writes use the service account learner@zynex.internal (rules: isService())
