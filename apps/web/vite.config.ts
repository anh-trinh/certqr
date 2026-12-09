import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Inlined data: URLs would be blocked by the content security policy.
  build: { assetsInlineLimit: 0 },
});
