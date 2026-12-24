import { createApp } from "./app.js";
import { env } from "./env.js";
import { prepareShop } from "./lib/startup.js";

async function startServer() {
  try {
    await prepareShop();

    const app = createApp();

    app.listen(env.PORT, () => {
      if (env.NODE_ENV !== "production") {
        console.info(`[api] Local server running at http://localhost:${env.PORT}`);
      }
    });
  } catch (err) {
    console.error("[api] Fatal error during startup:", err);
    process.exit(1);
  }
}

startServer();
