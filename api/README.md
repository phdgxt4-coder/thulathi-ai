Backend notes

- api/chat.js: provider router (SSE + failover). Order: Gemini, then Groq, then Cloudflare Workers AI (optional: skipped while CLOUDFLARE_AI_TOKEN or CLOUDFLARE_AI_ACCOUNT is missing, and once its daily neuron budget is spent).
- api/learn.js: learning job, cron daily 03:00 UTC, writes to Firestore knowledge
- api/telegram.js: Telegram webhook + channel notifier
- knowledge writes use the service account learner@zynex.internal (rules: isService())
