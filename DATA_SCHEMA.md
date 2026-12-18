# 数据契约（抽取脚本与前端必须严格对齐）

## 产物

`web/src/data/questions.json` —— 由 `web/scripts/extract.mjs` 生成，是前端唯一数据来源。
前端**不得**在运行时去读 `../src/main/java` 下的源文件。

## 结构

```jsonc
{
  "generatedAt": "2026-12-18T00:00:00.000Z",
  "patterns": [
    {
      "no": 1,
      "slug": "no1_slidingwindow",
      "name": "滑动窗口",
      "coreIdea": "维护一个窗口在数组/字符串上滑动，避免重复计算。",
      "keywords": ["连续子数组/子串", "窗口大小K"],
      "complexity": "O(n)",
      "problems": [
        {
          "id": "no1_slidingwindow/stage1/LeetCode_643",
          "pattern": "no1_slidingwindow",
          "patternNo": 1,
          "stage": 1,
          "difficulty": "Easy",
          "leetcodeNo": 643,
          "title": "子数组最大平均数 I",
          "leetcodeUrl": "https://leetcode.cn/problems/maximum-average-subarray-i/",
          "desc": "题目描述纯文本，不含「示例」「提示」段落",
          "examples": [
            { "label": "示例1", "input": "nums = [1,12,-5,-6,50,3], k = 4", "output": "6.75" }
          ],
          "constraints": ["1 <= nums.length <= 10^4"],
          "solution": "解法代码全文（不含文件头的 JSDoc 题目描述块）",
          "solutions": {
            "js": "JS 解法全文（与 solution 字段完全一致）",
            "java": "Java 解法全文（不含文件头的 JavaDoc 题目描述块）"
          },
          "entryFn": "findMaxAverage",
          "signature": "findMaxAverage(nums, k)",
          "helpers": [],
          "tests": [
            { "label": "示例1", "args": [[1, 12, -5, -6, 50, 3], 4], "expected": 6.75 }
          ],
          "needsManualTests": false
        }
      ]
    }
  ]
}
```

## 字段约定（务必照此实现）

| 字段 | 类型 | 规则 |
|:---|:---|:---|
| `id` | string | `<patternSlug>/<stage目录>/<不含扩展名的文件名>`，全局唯一 |
| `pattern` / `patternNo` | string / number | 目录名 `no1_slidingwindow` / 数字 1 |
| `stage` | number | 1~4，取自目录 `stage<N>` |
| `difficulty` | string | `Easy` / `Medium` / `Hard`，由 README.md 索引表取；取不到按 stage 兜底：1→Easy, 2→Medium, 3→Hard, 4→Hard |
| `leetcodeNo` | number | 文件名 `LeetCode_643.js` 中的数字 |
| `title` | string | **中文标题**，来自根目录 `README.md` 的题目索引表；取不到则退化为 `LeetCode 643` |
| `leetcodeUrl` | string | 来自 README.md 索引表；取不到用 `https://leetcode.cn/problems/<slug>/` 无法构造则置 `null` |
| `desc` | string | 题面正文。来源：JS 文件头 JSDoc 里的 `@Description` 及其后、到「示例1」之前的自然语言描述 |
| `examples` | array | 来自 JSDoc 的「示例1/示例2」段落。每项 `{label,input,output}`，`input`/`output` 保留原文 |
| `constraints` | string[] | 来自 JSDoc「提示:」下的各条约束，逐行拆成数组 |
| `solution` | string | 解法代码全文。**必须剔除文件头的题目描述 JSDoc 块**，只保留解法部分（含解法自己的注释） |
| `solutions` | object | 多语言解法。当前固定两个 key：`js` 与 `java` |
| `solutions.js` | string | JS 解法全文。**恒等于 `solution` 字段**（题目页沙箱跑的是 `solution`，两者必须一致） |
| `solutions.java` | string | Java 解法全文。**必须剔除文件头的题目描述 JavaDoc 块**，保留解法代码与解法自己的注释。允许 `import`；不保留 `package` 声明 |
| `entryFn` | string | LeetCode 主函数名（被评测的那一个） |
| `signature` | string | 主函数签名文本，形如 `findMaxAverage(nums, k)`，用于页面展示 |
| `helpers` | string[] | 该题运行所需的辅助定义，取值仅允许 `"TreeNode"`、`"ListNode"`，无则 `[]` |
| `tests` | array | 测试用例 `{label, args, expected}`。`args` 是真实 JS 值数组，可含数组/对象；`expected` 是期望输出值 |
| `needsManualTests` | boolean | `tests` 为空时为 `true`，前端据此提示「用例待补充」 |

## `solutions` 约定

`solution` 是**单语言**字段，历史上题目页 `/problem/:id` 的浏览器内沙箱直接跑它，**不能动**。
`solutions` 是**多语言**扩展字段，供「同一道题切换 JS / Java 解法」展示使用。

| key | 来源 | 说明 |
|:---|:---|:---|
| `js` | JS 解法文件 | 恒等于 `solution` |
| `java` | 题库仓库同目录的 `LeetCode_<题号>.java` | 抽取规则见下 |

### Java 解法的抽取规则（抽取脚本）

1. **剥文件头**：文件顶部的 `/** ... */` 里装的是 `@ClassName` / `@Description` / 示例 / 提示 —— 那是题面，**不属于解法**，必须整块剥掉（与 `javaSkeletonToJs()` 用的是同一套 `stripJavaDocHeader()` 逻辑）。
2. **保留** `import`（编译必需）、解法代码、解法自己的注释、方法内的 JavaDoc。
3. **去掉** `package` 声明（带仓库目录结构，展示时是噪音）。
4. **入口改名**：题库仓库的 Java 方法用的是模式模板名（`slidingWindow` / `twoPointer` / `dp` / `greedy` / `bfs` / `binarySearch` …），跟 LeetCode 官方名对不上。抽取脚本会把**入口方法**改名成 `entryFn`，让读者切换语言时能对上同一个函数名。
   - 入口方法的判定：取 `main` 里调用到的那个本类方法，并跳过「原始思路 / 错解」那批（名字含 `wrong` / `original` / `legacy` / `another` / `template` / `standard` / `print` 等）。
   - class 型题目（`MinStack` / `NumArray`）入口名与内部类名一致，**不改名**。
5. **内部类**：题库里的 `TreeNode` / `UnionFind` 等内部类**保留**（那是题目给的定义，读者要看）。它们跟解法类同处一个 `public class`，不做拆分。

### Java 解法的兜底

题库仓库里有 3 道题（`1004` / `209` / `239`）的 Java 类是**空的** —— 仓库作者只写了 JS 版。
这 3 份由本项目手写补齐，放在 `web/java/<patternSlug>/<stage>/LeetCode_<题号>.java`（目录结构与题库仓库一致），
抽取脚本在仓库版本为空时回退使用。抽取报告里的 `javaFromLocal` 会列出这些题。

### Java 解法的校验

`web/test/verify-java.mjs` 逐题校验 `solutions.java`：

1. 非空
2. 不含文件头题目描述的残留（`@Description` / `@ClassName` / `示例 1` / `输入：` / `输出：` / `提示：` …）
3. 大括号配平（先剥注释与字符串字面量再数）、`public class` 存在、类名与文件名一致
4. 入口名 `entryFn` 出现在 Java 解法里
5. `javac` 可用时逐个编译通过（`javac` 不可用时跳过第 5 项）

---

## `helpers` 约定

`TreeNode` / `ListNode` 在源 JS 文件里**只以注释形式出现**，不是可运行代码。沙箱运行器负责注入，抽取脚本只负责**标记该题需要哪个**。

判定规则（抽取脚本）：
- 解法代码或签名里出现 `TreeNode` → `helpers` 含 `"TreeNode"`
- 出现 `ListNode` → `helpers` 含 `"ListNode"`

沙箱注入的实现约定（前端负责，两边对得上即可）：

```js
function TreeNode(val, left, right) {
  this.val = (val === undefined ? 0 : val)
  this.left = (left === undefined ? null : left)
  this.right = (right === undefined ? null : right)
}
function ListNode(val, next) {
  this.val = (val === undefined ? 0 : val)
  this.next = (next === undefined ? null : next)
}
```

注入顺序：helpers 定义 → 用户代码 → 取 `entryFn`。

## `entryFn` 判定规则（抽取脚本）

源文件风格不统一（`function foo(){}` / `var foo = function(){}`），按优先级：

1. 文件里**最后一个**顶层 `var <name> = function` 或 `function <name>(` 之前的、与 LeetCode 题号对应的那个 —— 简化为：取所有顶层候选函数名，**若恰好 1 个则用它**。
2. 若有多个候选：优先取**非 dfs/helper 语义**的名字（排除 `dfs*`、`helper*`、`traverse`、`*Helper`、`solve`）。
3. 仍无法确定 → 置 `null` 并在抽取报告里列出，交给人工在 `web/scripts/manual-overrides.json` 里指定。

`web/scripts/manual-overrides.json` 是抽取脚本的**人工修正入口**，格式：

```json
{
  "no1_slidingwindow/stage1/LeetCode_643": {
    "entryFn": "findMaxAverage",
    "title": "子数组最大平均数 I",
    "helpers": [],
    "tests": [{ "label": "示例1", "args": [[1,12,-5,-6,50,3], 4], "expected": 6.75 }]
  }
}
```

overrides 里出现的键**覆盖**自动抽取结果。抽取脚本每次运行都要重新应用 overrides。

## 抽取脚本的行为要求

- 输入：`<repoRoot>/algorithm-interview-patterns/src/main/java/no*/practice/stage*/LeetCode_*.js`
- 输出：`web/src/data/questions.json`
- **同时**输出报告 `web/scripts/extract-report.json`，列出：
  - `missingTitle`: 取不到中文标题的题
  - `missingEntryFn`: 判不出主函数的题
  - `noTests`: 没有测试用例的题（`needsManualTests: true`）
  - `noDescription`: 抽不出题面正文的题
  - 各 pattern 的题目数、总数统计
- 脚本必须**幂等**：连续跑两次产出完全一致的 JSON（时间戳除外）。
- 脚本用 **纯 Node ESM**，不引入任何第三方依赖（`node:fs` / `node:path` 即可），避免安装成本。
- 允许用 `git show practice:<path>` 读取 `practice` 分支的 TODO 骨架版本，写入 `problems[].skeleton`（可为空串），供前端「练习模式」使用。
