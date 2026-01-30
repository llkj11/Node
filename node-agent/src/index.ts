import { bootstrap } from "./bootstrap.js";

bootstrap().catch((err) => {
  console.error("[node-agent] bootstrap failed", err);
  process.exitCode = 1;
});
