import {
  reactRouter
} from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import {
  defineConfig
} from "vite";

export default defineConfig({
  optimizeDeps: {
    include: [
      "@mt-kit/request-axios",
      "@mt-kit/utils"
    ]
  },
  plugins: [
    tailwindcss(),
    reactRouter()
  ],
  resolve: {
    tsconfigPaths: true
  },
  server: {
    proxy: {
      "/api": {

        // 保留浏览器访问的 Host，让同源 WS 校验在开发代理下也成立。
        changeOrigin: false,
        target: "http://127.0.0.1:8080",
        ws: true
      }
    }
  },
  ssr: {
    noExternal: [
      "@mt-kit/request-axios",
      "@mt-kit/utils"
    ]
  }
});
