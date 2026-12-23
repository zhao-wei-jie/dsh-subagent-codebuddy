#!/usr/bin/env node
/**
 * 生成 `.dsh-paths.json`:把 `@deepseek-ai/*` 的路径映射指向 **DSH 安装目录自带的包**。
 *
 * 为什么需要它(2026-12-23):
 *   插件的 peer(`@deepseek-ai/*`)运行时由 DSH 宿主提供,仓库的
 *   `pnpm-workspace.yaml` 因此设了 `autoInstallPeers: false`,不在仓库里装它们。
 *   但类型检查 / 测试 / 构建需要这些包的类型与实现,否则
 *   `ctx.systemPrompt` 这类由宿主增强的类型找不到。直接复用宿主那份,
 *   验证环境与真实运行环境一致(同一份包、同一个版本),也不必再维护一份清单。
 *
 * 为什么是"生成文件"而不是在 tsconfig 里读环境变量:
 *   tsconfig.json 是静态 JSON,没有读取环境变量的机制;vitest.config.ts 是
 *   TS,可以直接读。故由本脚本把环境变量落成 `.dsh-paths.json`(已 gitignore),
 *   tsconfig 通过 `extends` 继承它。仓库里只提交本脚本,不出现任何本机路径。
 *   vitest.config.ts 直接 import 本脚本导出的 `resolveDshHome`,口径只有一处。
 *
 * 入口与运行方式:
 *   DSH_HOME=<.../@deepseek-ai/dsh/node_modules/@deepseek-ai> node scripts/dsh-paths.mjs
 *   之后即可:`tsc --noEmit` / `vitest run` / `node scripts/build.mjs`
 *
 * 调用链:
 *   resolveDshHome(读 DSH_HOME → 规范化 → 校验) → 列出目录下全部包
 *   → 写 .dsh-paths.json(paths: 每个包一条精确映射 + 一条 `@deepseek-ai/*` 通配)
 *
 * 易踩坑:
 *   - DSH_HOME 指向的是 `@deepseek-ai` 这一层(其下直接是各包目录),
 *     不是 `dsh` 包目录,也不是更外层的 node_modules。
 *   - 路径统一用正斜杠:tsconfig 的 paths 在 Windows 上接受正斜杠,反斜杠会被当转义符。
 *   - **必须整目录映射,不能只映射源码直接 import 的那几个包**:被映射的包内部还会
 *     引用别的 `@deepseek-ai/*`(如 dsh-subagent 引用 dsh-agent 的 `Agent`)。
 *     漏掉的包会从仓库 node_modules 解析,同一类型出现两份不同来源的定义,
 *     TypeScript 视为不兼容(`SessionId` 的 BRAND 不匹配)。
 *   - 未设 DSH_HOME 时直接报错退出,不静默回退到仓库内的 node_modules——
 *     那里的版本可能与宿主不同,静默回退会让"验证通过"失去意义。
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const pkg = join(root, '..')
const outFile = join(pkg, '.dsh-paths.json')

/**
 * 解析并校验环境变量 `DSH_HOME`。
 * @returns {string} 规范化后的目录(正斜杠、无尾部分隔符)。
 * @throws 未设置、或目录下没有 `dsh-tools` 包时,打印原因并以非 0 码退出进程。
 */
export function resolveDshHome() {
  const home = process.env.DSH_HOME
  if (home === undefined || home.trim().length === 0) {
    console.error('dsh-paths: 未设置环境变量 DSH_HOME(应指向 DSH 安装目录下的 node_modules/@deepseek-ai)')
    process.exit(1)
  }
  const normalized = home.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/')
  if (!existsSync(join(home, 'dsh-tools', 'package.json'))) {
    console.error(`dsh-paths: DSH_HOME 下找不到 dsh-tools 包:${home}`)
    console.error('dsh-paths: DSH_HOME 应指向 .../node_modules/@deepseek-ai 这一层')
    process.exit(1)
  }
  return normalized
}

/**
 * 列出 DSH_HOME 目录下所有带 package.json 的包目录名(含 `@scope/name` 形式的嵌套一层)。
 * @param {string} home - 已规范化的 DSH_HOME。
 * @returns {string[]} 包目录名列表。
 */
export function listDshPackages(home) {
  return readdirSync(home, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(home, entry.name, 'package.json')))
    .map(entry => entry.name)
}

/**
 * 生成 `.dsh-paths.json`(仅当本脚本被直接运行、而不是被 import 时执行)。
 * vitest.config.ts 会 import 上面的两个函数;若导入即写文件,未设 DSH_HOME 时
 * 会在加载配置阶段直接退出进程,"退回默认解析"的意图就落空了。
 */
function main() {
  const home = resolveDshHome()
  const names = listDshPackages(home)
  const paths = Object.fromEntries(names.map(name => [`@deepseek-ai/${name}`, [`${home}/${name}`]]))
  // 通配兜底:目录今后新增的包不必改脚本也能被映射。
  paths['@deepseek-ai/*'] = [`${home}/*`]
  writeFileSync(outFile, `${JSON.stringify({ compilerOptions: { paths } }, null, 2)}\n`)
  console.log(`dsh-paths: 已写入 ${outFile}(${names.length} 个包 → ${home})`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
