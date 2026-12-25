import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

if (!process.env.VERCEL) {
  process.chdir(fileURLToPath(new URL(".", import.meta.url)));
  if (existsSync(".env")) {
    loadEnvFile(".env");
  } else if (
    process.env.NODE_ENV !== "production" &&
    !process.env.DATABASE_URL &&
    !process.env.SUPABASE_URL &&
    !process.env.SUPABASE_KEY
  ) {
    loadEnvFile(".env.demo");
    console.log("No backend/.env found. Local demo only. Use fictional data.");
  }
}
const { default: app } = await import("./server.mjs");
export default app;
