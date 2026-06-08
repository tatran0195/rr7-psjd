import type { Config } from "@react-router/dev/config";

export default {
    // SSR: loaders run on the server, so SQLite reads + body rendering stay
    // server-side and page bodies never enter the client bundle (the OOM fix).
    ssr: true,
    future: {
        unstable_optimizeDeps: true,
        v8_passThroughRequests: true,
        v8_trailingSlashAwareDataRequests: true,
        unstable_previewServerPrerendering: true,
        v8_middleware: true,
        v8_splitRouteModules: true,
        v8_viteEnvironmentApi: true,
    },
} satisfies Config;
