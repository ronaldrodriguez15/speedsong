import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    plugins: [react(), {
      name: 'build-info',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify({
          version: 'panel-sales-only-v1', builtAt: new Date().toISOString(),
        }) });
      },
    }],
    define: { "import.meta.env.URL_API_KEY": JSON.stringify(env.URL_API_KEY || "http://localhost:8000/api") },
    server: { port: 5173, strictPort: true },
  };
});
