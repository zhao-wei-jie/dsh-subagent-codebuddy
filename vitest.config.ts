import { defineConfig } from 'vitest/config'
import { listDshPackages, resolveDshHome } from './scripts/dsh-paths.mjs'

// 与 scripts/dsh-paths.mjs 同一口径:测试运行时把 @deepseek-ai/* 解析到 DSH
// 安装目录自带的包(peer 由宿主提供,仓库内不安装)。未设 DSH_HOME 时不设别名,
// 退回仓库内 node_modules 的解析结果。
// 必须整目录映射(含被间接引用的包),否则同一类型会出现两份来源不同的定义。
const dshHome = process.env.DSH_HOME === undefined || process.env.DSH_HOME.trim().length === 0
  ? undefined
  : resolveDshHome()
const dshAlias: Array<{ find: string; replacement: string }> = dshHome === undefined
  ? []
  : [
      ...listDshPackages(dshHome).map(name => ({
        find: `@deepseek-ai/${name}`,
        replacement: `${dshHome}/${name}`,
      })),
      { find: /^@deepseek-ai\/(.+)$/, replacement: `${dshHome}/$1` },
    ]

export default defineConfig({
  resolve: {
    alias: dshAlias,
  },
  test: {
    // 隔离 --mcp-config 落盘目录:默认目录属于正在运行的 dsh 服务,测试不得
    // 写入或清扫它(见 tests/setup-isolate-mcp-dir.ts 的说明)。
    setupFiles: ['./tests/setup-isolate-mcp-dir.ts'],
  },
})
