import { defineConfig } from "vitest/config";

const url = process.env.TEST_DATABASE_URL ?? "postgres://invoiceflow:invoiceflow@localhost:5432/invoiceflow_test";
export default defineConfig({ resolve: { alias: { "@": import.meta.dirname } }, test: { include: ["{engine,server,samples}/**/*.test.ts"], env: { DATABASE_URL: url }, testTimeout: 30_000 } });
