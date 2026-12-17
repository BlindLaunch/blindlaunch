import { defineConfig } from "vite";
export default defineConfig({
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@zama-fhe/sdk", "@fhevm/sdk"] },
  server: {
    fs: {
      strict: true,
      deny: [".env", ".env.*", "**/.git/**", "**/output/**"],
    },
  },
});
