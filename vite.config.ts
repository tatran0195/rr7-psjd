import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [reactRouter()],
    // The content layer (app/content) is server-only; keep the runtime SQLite
    // module external so it never enters the client bundle (bodies stay server-side).
    ssr: {
        external: ["bun:sqlite"],
    },
    optimizeDeps: {
        exclude: ["bun:sqlite"],
    },
    resolve: { tsconfigPaths: true },
});
