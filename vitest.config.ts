import {
  defineConfig
} from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true
  },
  ssr: {

    // 与应用 SSR 一样，由 Vite 处理 MT 包的目录重导出。
    noExternal: [
      "@mt-kit/request-axios",
      "@mt-kit/utils"
    ]
  },
  test: {
    include: [
      "__test__/**/*.spec.{js,jsx,ts,tsx}"
    ],
    coverage: {
      provider: "v8",
      include: [
        "app/**/*.{js,jsx,ts,tsx}"
      ],
      exclude: [
        "app/**/*.d.ts"
      ]
    }
  }
});
