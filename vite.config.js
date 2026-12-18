import fs from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import monacoPlugin from 'vite-plugin-monaco-editor'

// ---------------------------------------------------------------------------
// Node >= 16 兼容 shim
// vite-plugin-monaco-editor@1.1.0 里用了 `fs.rmdirSync(dir, { recursive: true })`，
// 这个 API 在新版 Node 里已经被移除（会抛 ERR_INVALID_ARG_VALUE）。
// 插件只在「清自己的 worker 缓存目录」时用到它，所以这里等价替换成 fs.rmSync。
// ---------------------------------------------------------------------------
if (typeof fs.rmdirSync === 'function' && typeof fs.rmSync === 'function') {
  const originalRmdirSync = fs.rmdirSync.bind(fs)
  fs.rmdirSync = (target, options) => {
    if (options && options.recursive) {
      return fs.rmSync(target, { recursive: true, force: true })
    }
    return originalRmdirSync(target, options)
  }
}

// vite-plugin-monaco-editor 是 CommonJS 包，ESM 导入时 default 藏在 .default 上
const monaco = typeof monacoPlugin === 'function' ? monacoPlugin : monacoPlugin.default

export default defineConfig({
  plugins: [
    vue(),
    // Monaco Editor：全站唯一的代码高亮方案（只读展示也走 Monaco 的 readonly 模式）
    monaco({
      languages: ['javascript', 'java', 'json', 'markdown'],
      // 'typescript' 这个 worker 同时承载 Monaco 的 JavaScript 语言服务：
      // 不注册它，编辑器打开 .js 时会启动 worker 失败并抛 ErrorEvent（控制台报错），
      // 顺带也拿不到 JS 语法/类型诊断 —— 对学习站点来说诊断挺有用。
      languageWorkers: ['json', 'editorWorkerService', 'typescript'],
      features: ['!accessibilityHelp'],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // 监听全网卡，方便用局域网 IP 在手机/平板上访问
    host: '0.0.0.0',
    port: 5178,
    strictPort: false,
  },
  preview: {
    host: '0.0.0.0',
    port: 4178,
    strictPort: false,
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
  build: {
    chunkSizeWarningLimit: 8000,
  },
})
