import { execSync } from "node:child_process";

export default function () {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:localdev@localhost:5433/growth_test";
  // Base exclusiva de pruebas: se recrea en cada ejecución
  if (!url.includes("_test")) throw new Error("TEST_DATABASE_URL debe apuntar a una base *_test");
  execSync("npx prisma db push --force-reset --skip-generate", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
