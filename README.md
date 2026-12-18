# 算法模式速学 · Web

Vue 3 + Vite 实现的算法学习网站。核心能力：**每道题都能在浏览器里直接编辑并运行 JS 代码，自动比对测试用例输出。**

- 本项目是**独立仓库**，路径：`/Users/suesea/sueSea/algorithm-learning-web/`
- 前端数据来源只有一个：`src/data/questions.json`（由 `scripts/extract.mjs` 从题库仓库抽取生成）
- 前端**不会**在运行时去读题库仓库的源文件
- 数据契约见同目录的 [`DATA_SCHEMA.md`](./DATA_SCHEMA.md)

---

## 1. 安装与运行

```bash
cd /Users/suesea/sueSea/algorithm-learning-web
npm install
npm run dev
```

启动后打开 <http://127.0.0.1:5178/>（端口在 `vite.config.js` 里配的 `server.port`，被占用时 Vite 会自动顺延）。

其它命令：

```bash
npm run build          # 产物输出到 dist/
npm run preview        # 本地预览 dist/
npm test               # 跑全部冒烟测试（沙箱 / 工具函数 / 真实数据 / 页面渲染）
npm run test:sandbox   # 只跑沙箱 runner 行为验证
npm run test:realdata  # 只跑真实数据端到端验证
npm run test:ssr       # 只跑页面渲染验证
```

## 2. 目录结构

```
algorithm-learning-web/
├── index.html
├── vite.config.js
├── package.json
├── DATA_SCHEMA.md              # 数据契约
├── public/                      # 静态资源（Vite 直接拷贝）
├── src/
│   ├── main.js
│   ├── App.vue                  # 顶栏：品牌 / 导航 / 全局搜索 / 主题切换
│   ├── router/index.js          # hash 路由
│   ├── styles/main.css          # 手写 CSS + CSS 变量（暗色/亮色主题）
│   ├── composables/useStore.js  # 状态管理：composable + localStorage（没有 Pinia）
│   ├── data/
│   │   ├── index.js             # ★ 数据接入点（见下）
│   │   ├── questions.mock.json  # 开发期 mock 数据
│   │   └── questions.json       # 真实数据（由 scripts/extract.mjs 生成）
│   ├── utils/
│   │   ├── sandbox.js           # 沙箱运行器（主线程侧 API）
│   │   ├── sandboxRunner.js     # 沙箱运行器（iframe 内 runner 源码）
│   │   ├── practice.js          # 练习模式纯函数（编辑器内容选择）
│   │   ├── diff.js              # 行级 diff（LCS）
│   │   └── data.js              # 数据查询 / 搜索 / 分组
│   ├── components/
│   │   ├── CodeEditor.vue       # Monaco 封装（可编辑 / 只读）
│   │   ├── TestResultList.vue   # 测试结果列表（含 class 模式逐步比对）
│   │   └── DiffPanel.vue        # 「你的代码 vs 参考答案」对比
│   └── pages/
│       ├── HomePage.vue         # 首页：11 个模式卡片 + 全局搜索
│       ├── PatternPage.vue      # 模式页：按 stage1~4 分组
│       ├── ProblemPage.vue      # 题目详情页：三栏
│       ├── HandbookPage.vue     # 手册页：左侧模式目录 + 右侧 73 道题（题目 + 答案）
│       └── NotFoundPage.vue
├── scripts/
│   ├── extract.mjs              # 题库仓库 → src/data/questions.json
│   ├── extract-report.json      # 抽取报告
│   └── manual-overrides.json    # 人工修正入口
├── test/                        # 冒烟测试（不需要浏览器）
│   ├── vmRunner.mjs             # 在 node:vm 里模拟 iframe 跑 runner（带超时）
│   ├── sandbox-smoke.mjs        # 沙箱 runner 行为验证（21 条断言）
│   ├── utils-check.mjs          # diff / 序列化 / 练习模式编辑器内容选择验证
│   ├── realdata-check.mjs       # 真实数据端到端：跑参考答案并比对期望值
│   ├── ssr-render.mjs           # 页面渲染验证
│   ├── browser-e2e.mjs          # 无头 Chrome：题目页「运行」按钮
│   └── handbook-e2e.mjs         # 无头 Chrome：手册页目录 / 答案 / 手机抽屉
│   └── stubs/monaco-stub.js     # SSR 时替身 monaco
└── deploy/                      # 部署相关
```

## 3. 重新抽取数据

题库仓库（`algorithm-interview-patterns`）是独立仓库，本项目只读取它。

```bash
# 默认：读取同级目录下的 ../algorithm-interview-patterns
node scripts/extract.mjs

# 指定题库仓库位置（环境变量或命令行参数，二选一）
ALGO_SRC_REPO=/path/to/algorithm-interview-patterns node scripts/extract.mjs
node scripts/extract.mjs --src-repo /path/to/algorithm-interview-patterns
```

脚本会写出 `src/data/questions.json` 和 `scripts/extract-report.json`
（报告里含 `missingEntryFn` / `noTests` / `missingTitle` / `missingDescription`）。

需要人工修正的题目（主函数名、中文标题、helpers、测试用例）写在 `scripts/manual-overrides.json`，
格式见 `DATA_SCHEMA.md`。

## 4. 把 mock 换成真数据

**当前已经接上真实数据**：`src/data/index.js` 里是

```js
import raw from './questions.json'
export const DATA_SOURCE = 'real'
```

如果需要临时切回 mock（例如题库还没抽取时做前端联调），**只需要改这一行**：

```diff
- import raw from './questions.json'
+ import raw from './questions.mock.json'
```

并把 `DATA_SOURCE` 改成 `'mock'`（首页会用它显示一个提示角标）。
除此之外**不需要改任何其它文件** —— 所有页面都通过 `src/utils/data.js` 读数据。

`src/data/questions.mock.json` 是一份手工造的 mock：11 个模式、7 道题，
覆盖了「树题（`helpers: ["TreeNode"]`）」「跨 stage 的题」「`tests` 为空且 `needsManualTests: true` 的题」三种情况。

### 字段约定上的两点补充

契约（`DATA_SCHEMA.md`）里 `tests[].args` 是「真实 JS 值数组」。但二叉树 / 链表没法直接写成 JSON，
所以沙箱支持两种**标记对象**作为入参（`src/utils/sandboxRunner.js` 的 `reviveArg` 会还原成真实实例）：

```jsonc
{ "__tree__": [3, 9, 20, null, null, 15, 7] }   // 层序数组 → TreeNode 实例
{ "__tree__": { "val": 1, "left": null, "right": null } } // 显式结构 → TreeNode 实例
{ "__list__": [1, 2, 3] }                        // 值数组 → ListNode 实例
```

另外 `problems[].skeleton`（TODO 骨架）是可选字段：为空时题目详情页的「练习模式」开关会被禁用并给出提示。

## 5. 沙箱运行器

文件：`src/utils/sandbox.js`（主线程 API）+ `src/utils/sandboxRunner.js`（iframe 内 runner）。

### 安全模型

- hidden iframe + `srcdoc` + `sandbox="allow-scripts"`
- **不给 `allow-same-origin`** → iframe 处于 opaque origin，拿不到父页面的 DOM / cookie / localStorage
- 用户代码通过 `new Function` 在 iframe 的全局作用域里执行，只能看到 runner 注入的 `TreeNode` / `ListNode`

### 执行流程

```
主线程                                   iframe（opaque origin）
  │  创建 iframe(srcdoc = runner 源码)
  │  ◀── { ready: true, runId }          runner 脚本加载完成
  │  ──▶ { type:'run', code, entryFn, helpers, args, check, className, ctorArgs, ops }
  │                                       new Function(helperSrc + code + "\nreturn ...")
  │                                       按 check 模式执行
  │  ◀── { ok, value | values, logs, duration }   serialize(返回值)
```

取入口函数兼容两种写法：

```js
new Function(helperSrc + code + "\n;return { __entry: (typeof " + entryFn + " !== 'undefined') ? " + entryFn + " : undefined };")
```

- `function foo(){}`（函数声明，会被提升）✓
- `var foo = function(){}`（赋值表达式，按顺序执行）✓
- 兜底：入口函数名对不上（TODO 骨架里常是 `slidingWindow` 这类通用名）时，
  如果代码里**恰好只有一个函数定义**，自动用它顶上，页面上会提示「已自动匹配函数 xxx」；
  有多个候选时报错并列出候选名。

### 三种用例模式（`tests[].check`）

| `check` | 语义 | 用在哪 |
|:---|:---|:---|
| `return`（缺省） | 比较入口函数的**返回值** | 绝大多数题 |
| `mutate` | 调用 `entryFn(...args)` 后，比较 **`args[0]` 被原地修改后的值** | LeetCode 75 颜色分类这类返回 void 的题 |
| `class` | `new className(...ctorArgs)`，再按 `ops` 顺序调 `inst[op.op](...op.args)`；**只有带 `expect` 的 op 才比对** | LeetCode 155 最小栈、303 区域和检索这类 class 型题 |

`class` 模式的两种写法都支持：

```js
class MinStack { constructor() {...} push(v) {...} getMin() {...} }   // class 声明
```

```js
var NumArray = function (nums) { this.preSum = ... };
NumArray.prototype.sumRange = function (l, r) { ... };                  // var 构造函数 + 原型方法
```

### 序列化

返回值先经过一层自定义序列化再 `postMessage`，处理了这些坑：

| 情况 | 表示方式 |
|:---|:---|
| `undefined` | `{ "@@type": "undefined" }`（**不会**被 `JSON.stringify` 静默丢掉） |
| `NaN` / `Infinity` / `-Infinity` | `{ "@@type": "nan" }` / `"infinity"` / `"-infinity"` |
| 循环引用 | `{ "@@type": "circular" }` |
| 函数 | `{ "@@type": "function", value: name }` |
| `TreeNode` | `{ "@@type": "TreeNode", tree: [层序数组] }` |
| `ListNode` | `{ "@@type": "ListNode", list: [值数组] }` |
| `Map` / `Set` / `Date` | `{ "@@type": "object", ctor, value }` |

主线程侧用 `deserializeValue()` 还原、`formatValue()` 格式化展示、`deepEqual()` 比对
（数字允许 `1e-9` 相对误差，`NaN === NaN` 视为相等）。

### 超时与并发

- 主线程 `setTimeout` 保护，默认 **3000ms**（题目详情页可在工具栏切换 1/3/5/10 秒）。
  超时后销毁该 iframe 并报「执行超时（超过 Nms，可能存在死循环）」。
- **每次运行创建独立的 iframe**，因此：
  - 多个测试用例可以并发跑，互不干扰
  - 某条用例死循环只影响它自己那个 iframe，页面不会卡死
  - 用户代码若修改了传入的树 / 链表，也不会污染下一条用例
- 每条消息都带 `runId`，旧的 / 迟到的消息无法污染新的运行结果
- runner 握手超时（2s）会被判定为「沙箱初始化失败」，iframe 立即回收

### 自测

```bash
npm run test:sandbox
```

用 `node:vm` 把 runner 源码跑起来（不需要浏览器），覆盖 21 条断言：
两种入口函数写法、入口名不匹配时的自动兜底、多候选歧义报错、找不到入口函数、
语法错误、运行时错误、`undefined` / `NaN` / `Infinity` 序列化、循环引用、函数返回值、
`TreeNode` / `ListNode` 注入与还原、`console.log` 捕获、`runId` 隔离、
`mutate` 模式、`class` 模式的两种写法（class 声明 / 原型式）、方法缺失报错、
以及一道真实题目的代码。

## 6. 页面说明

| 路由 | 说明 |
|:---|:---|
| `#/` | 首页：11 个模式卡片（名称 / 核心思想 / 关键词 / 复杂度 / 题目数 / 阶段分布），顶栏全局搜索（搜题号 / 中文标题 / 关键词） |
| `#/pattern/:slug` | 模式页：按 stage1~4 分组列出题目，显示题号 / 标题 / 难度 / 有无测试用例 |
| `#/problem/:id(.*)` | 题目详情页（三栏） |
| `#/handbook` | 手册页：左侧是 11 个模式的目录（可搜索、可点题号定位），右侧按模式分组列出全部 73 道题 —— 题号 / 标题 / 难度 / 阶段、题目描述、示例与提示（可折叠）、以及「查看答案」（Monaco 只读，懒加载，JavaScript / Java 两个语言 tab）和「在题目页打开」。手机上目录变成从左边滑出的抽屉 |

题目详情页三栏：

- **左栏**：题目描述、示例、提示约束、用例模式说明、LeetCode 链接
- **中栏**：Monaco 编辑器 + 「运行」「重置为参考答案」「显示/隐藏参考答案」+「练习模式」开关 + 超时时间选择
- **右栏**：「测试结果」tab（输入 / 期望 / 实际 / ✓✗ / 耗时 / console 输出；class 模式逐步列出每个 op 的比对）
  与「代码对比」tab（行级 diff）

### 练习模式

打开「练习模式」开关后，编辑器里显示的是 `problems[].skeleton`（TODO 骨架）而不是参考答案；
「参考答案」仍可在中栏下方的只读 Monaco 面板里查看，方便对照。
- 练习模式和普通模式**各自保存一份草稿**（localStorage），来回切换不会互相覆盖
- `skeleton` 为空的题，开关会被禁用并提示「该题未提供 TODO 骨架，练习模式不可用。」

## 7. 技术选型

- **Vite 5 + Vue 3**（`<script setup>`，JavaScript，不用 TypeScript）
- **vue-router**（hash 模式，静态部署不需要服务端 rewrite）
- **Monaco Editor**（`vite-plugin-monaco-editor`）—— 全站唯一的代码高亮方案，
  只读展示（参考答案、手册代码块）也走 Monaco 的 readonly 模式，
  **没有**引入 highlight.js / shiki / prism 之类的第二套高亮
- **不使用 UI 框架**（无 Element Plus / Ant Design Vue / Naive UI）—— 手写 CSS + CSS 变量
- **状态管理**：composable + `localStorage`，**不装 Pinia**

## 8. 已知限制

- 路由用 hash 模式（`#/problem/...`），静态托管最省事；如需 history 模式，改 `src/router/index.js` 的
  `createWebHashHistory()` → `createWebHistory()`，并配置服务端 fallback 到 `index.html`
- Monaco 完整版体积较大（约 2MB gzip 后 800KB+），首次加载偏慢；如需瘦身可改成按需引入
  `monaco-editor/esm/vs/editor/editor.api` + 单个 language contribution
- `vite-plugin-monaco-editor` 是 2022 年的包，构建产物里的 worker 走 `writeBundle` 里的 esbuild 同步构建，
  首次 `npm run build` 会略慢
- 该插件内部用了 `fs.rmdirSync(dir, { recursive: true })`，新版 Node 已经移除了这个 API。
  `vite.config.js` 顶部做了一层等价 shim（换成 `fs.rmSync`），否则 Node ≥ 16 上第二次 `npm run dev` 会直接启动失败
- 沙箱不限制 CPU / 内存，只靠超时兜底；恶意代码理论上仍可能拖慢浏览器（但不会拖慢页面本身）
- `mutate` 模式只比较 `args[0]`；如果题目改成修改其它参数，需要扩展协议
