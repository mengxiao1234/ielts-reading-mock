# 开发与设计说明（工程细节）

> 这份文档面向**维护者**，记录设计取舍、实现细节、测试与打包时踩到的坑。
> 想了解怎么用，请看根目录的 [README.md](../README.md)。
# 雅思阅读机考模拟练习工具

一个本地运行、界面高度还原**雅思机考（Computer-Delivered IELTS）阅读部分**的练习工具。
导入英文文章即可加入文章库，在浏览器里按真实机考的交互方式阅读、涂记与作答，
并可以**直接调用大模型为任意一篇英文文章生成可作答的题目**。

流程：**主界面 → 准备页（Pre-Game Lobby）→ 机考答题界面**，各视图间有轻量过渡动画。
START 不会直接开考，而是先进准备页确认文章、调整限时与题型范围，再点 **Begin Test** 进入计时答题。
准备页另有 **Read passage only**（纯阅读 + 涂记）与 **Import questions / Generate questions** 两条支线。

![主界面](../screenshots/01-main-menu.png)

*主界面：深蓝主视觉、居中大标题、START 主按钮（显示当前选中文章），左侧文章库、右侧练习记录与统计。*

![准备页](../screenshots/02-prep-lobby.png)

*准备页：文章概览（段数 / 题数 / 本次题数 / 限时 / 上次成绩 / 最佳正确率）、
测试设置（限时输入框或 15/20/25/30 预设；题型范围用**复选框多选**，可同时练几类）、醒目的 Begin Test。*

![准备页：多选题型](../screenshots/11-prep-scope-multi.png)

*Questions to practise 现在是**多选**：同时勾选「Multiple choice」与「Sentence completion」，
右侧实时显示「8 of 13 questions selected」，`All questions` 是一键全选/清空的快捷按钮；
Begin Test 与「In this attempt」都只统计所选题型，0 个勾选按 All 处理（下方提示会说明）。*

![机考界面](../screenshots/03-exam-interface.png)

*机考界面：左侧原文 A–H 段自动编号 + 黄色高亮 + 下划线 + `N` 备注角标；
右侧题号与 List of Headings 参考栏；底部题号导航条显示已作答 / 已标记 / 审阅三种状态。*

![纯阅读模式](../screenshots/05-read-only.png)

*Read passage only：只有原文与涂记工具，没有题目、没有计时（顶栏标注 untimed），正文居中排版。*

![手动导入题目](../screenshots/06-import-questions.png)

*Import questions：粘贴 JSON 即时校验。图上示例第 2 题的 answer 不在自己的 options 里，
报错直接给到 `groups[0].questions[1].answer` 并列出可选值。*

![AI 出题：题型与数量配置](../screenshots/07-generate-questions.png)

*Generate questions 第一步：Base URL（默认 `https://api.deepseek.com`）、Model（默认 `deepseek-chat`）、
**Question mix**（每种题型一个数量，0 表示不出该题型）与 API key。
右上角的「8 questions in total」是三个数量的**实时合计**，它同时也决定发出去的请求；
表单下方直接显示由 Base URL 推导出的真实请求路径。*

![AI 出题：校验后的预览](../screenshots/08-generate-preview.png)

*第二步：模型输出先过结构校验、再过**题型数量命中校验**，两者都通过才渲染预览 ——
顶部「Matches your mix」表示 4/2/2 完全命中，下面是分组、题型与选项。
**答案与定位句默认折叠**（右上角 `Show answers` 点一下展开，正确项高亮也只在展开后出现），
避免核对时先看到答案；底部是保存 / 丢弃操作行。
（本图由端到端测试的可注入桩端点渲染，仓库里没有、也不需要提交真实 key。）*

![AI 出题：未按要求出题](../screenshots/10-generate-mix-mismatch.png)

*模型没按要求出题时：自动重试一次仍不命中，则**拒绝保存**，并逐题型列出
「Asked / Produced / Difference」，红色是少出、橙色是多出；同时保留原始输出便于排查。*

![答题下拉框](../screenshots/09-answer-list.png)

*List of Headings 的下拉展开：白底面板 + 深蓝描边 + 罗马数字键，选中/悬停行用主色浅蓝，
不再出现系统原生灰控件。*

![结算页](../screenshots/12-result.png)

*结算页（ResultView）：交卷后自动进入。顶部总分 / 正确率 / 用时 / 未答数，中间是「按题型」的
得分条，下面逐题列出 **Your answer vs Correct answer** 与对错标记；
点 `Show explanation` 展开该题的定位句（evidence）与解析。答案只在这一页出现，答题过程中看不到。*

![历史成绩](../screenshots/04-history.png)

*历史成绩：统计卡片 + 记录列表（文章、得分、正确率、用时、日期）。
交卷会自动写一条记录，重做会新增一条，旧记录不被覆盖。*

> **阶段状态**
> **第 1 阶段**：机考界面骨架 —— 分栏、倒计时、涂记工具、题号导航、标记/审阅。
> **第 2 阶段**：主界面入口、多文章库管理、文章导入、历史成绩、设置。
> **第 3 阶段**：准备页（Pre-Game Lobby）、无题文章的明确处理、跳转链路回归。
> **第 4 阶段**：视图切换过渡动画、手动导入 JSON 题目、Read passage only、Generate 视图壳。
> **第 5 阶段**：接入真实 AI 出题（OpenAI 兼容接口，默认 DeepSeek）、答题页下拉选择框视觉统一。
> **第 6 阶段**：**按题型配数量 + 出题结果命中校验** ——
> 把「勾选题型」升级为「每种题型各出几道」，prompt 明确到数量，
> 生成后再校验题型集合与数量，不命中自动重试并要求明确报告。
> **第 7 阶段**：**题型范围多选 + 答案全程隐藏** ——
> 准备页的「Questions to practise」由单选改多选（可同时勾填空题 + 判断题），
> `QuestionScope` 由单值改为集合（旧 storage 自动迁移），并显示「已选 N 题 / 总题数」；
> 生成的预览默认折叠答案与定位句，点 `Show answers` 才展开；
> 答题界面新增端到端断言，锁死"练习过程中 DOM 里没有任何 answer 值 / evidence 文本"。
> **第 8 阶段**：**判分引擎 + 结算页 + 交卷闭环** ——
> `lib/grading.ts` 纯函数判分（选择精确匹配、填空归一化匹配、未答计错），
> 新增 ResultView：总分 / 正确率 / 用时、按题型得分、逐题对错与可展开的定位句 + 解析；
> 答题页新增 **Submit**（确认时提示未答数）、时间到自动交卷、交卷即写历史；
> 离开结算页的两种出口都会清空本次作答，重做会新增一条记录而不是覆盖旧的。
> **第 9 阶段**：**双击即用的本地启动器** ——
> 新增零依赖 `serve.mjs`（`node:http`，只听 `127.0.0.1:5173`，正确 MIME + 缓存头 + `ETag/304`）与两个 VBS：
> **`启动雅思练习.vbs`** 以隐藏窗口起服务并自动开浏览器（无黑窗口、重复双击不复起），
> **`停止服务.vbs`** 经 `/__shutdown` 安全关闭（不猜 PID、不 taskkill）。
> 进度靠 http 的稳定 origin 保存在浏览器里，刷新/重开都还在。
> **第 10 阶段**（本次）：**Electron 桌面版 + 免安装 exe** ——
> 新增 `electron/`（主进程 / preload / 文件存储 / 请求转发）与打包脚本，
> 产出可分发给他人的 **`release/IELTS-Reading-Mock-1.0.0-win-x64.zip`（109.8 MB，解压即用）** 与单文件 `*-portable.exe`（79.9 MB）；
> 进度从 localStorage 换成 **`%APPDATA%\IELTS Reading Mock\storage.json`**（同一个 `localStorage` API，数据结构不变）；
> AI 出题改由**主进程转发**，不再受 CORS 限制；打包版由 `pnpm electron:check` 用真实 exe 端到端验收（31 项）。
> 分发包里还有一层**自愈启动器**：先按正常沙箱启动，若进程在出窗口前就退出，自动用 `--no-sandbox` 重试一次
> （本机这类受限会话的实测结论），并把启动日志写到 `%TEMP%\ielts-reading-mock-startup.log`。
> 详见 **第十一节「分发与使用」**。

---

## 一、快速开始

**前提**：装好 Node.js 18+，并且仓库已经执行过一次 `pnpm install`（本仓库已完成）。
之后就不需要再开任何终端。

> **不想装 Node、或者要把成品发给别人？** 用已打好的桌面版：
> 解压 **`release/IELTS-Reading-Mock-1.0.0-win-x64.zip`**（109.8 MB，绿色免安装，
> 对方机器上不需要 Node、不需要命令行）。完整说明见 **第十一节「分发与使用」**。
> 下面 1–6 小节是「本机 + 浏览器」的跑法，开发时用。

### 1. 双击就能用（推荐）

在项目目录里双击 **`启动雅思练习.vbs`**：

- 后台用**隐藏窗口**启动 `serve.mjs`，**不弹黑窗口、不闪命令行**；
- 等它就绪后，**自动用默认浏览器打开 <http://127.0.0.1:5173/>**；
- 做题进度存在浏览器里（localStorage），**刷新、关掉浏览器、明天再双击，进度都还在**；
- **重复双击不会起第二个服务**：5173 已经在跑时直接开浏览器，不再起新进程。

想关掉后台服务就双击 **`停止服务.vbs`**（它会告诉你"已停止 / 本来就没在跑 / 端口被别的程序占着"）。
不关也没关系：它只是一个本地静态文件服务，占用几 MB 内存，下次双击会直接复用。

> **第一次启动**如果 `dist/` 不存在（或你删掉了），启动器会让 `serve.mjs` 用项目自带的 Vite 构建一次
> （约 2–5 秒），之后每次都是秒开。构建/启动的任何问题都会写进同目录的 **`.serve.log`**。

### 2. 开发模式（要改代码时）

```powershell
cd D:\dsh_work\ielts-reading-mock
pnpm install          # 首次；已完成可跳过
pnpm dev              # 热更新；改完代码页面立刻刷新
```

### 3. 命令表

| 命令 | 作用 |
| --- | --- |
| 双击 `启动雅思练习.vbs` | **日常使用**：隐藏启动本地服务并打开浏览器 |
| 双击 `停止服务.vbs` | 关掉后台服务（不动浏览器里的进度） |
| `pnpm serve` | 同上，只是留在当前终端里（`Ctrl+C` 结束） |
| `pnpm serve:stop` | 同上停止，等价于 `node serve.mjs --stop` |
| `pnpm serve-check` | 本地服务自检（31 项：MIME、缓存头、304、404、防穿越、重复启动、停止、端口被占用） |
| `pnpm dev` | 启动本地开发服务器（默认 5173 端口，带热更新） |
| `pnpm build` | 类型检查 + 构建生产版本到 `dist/` |
| `pnpm preview` | 本地预览生产构建 |
| `pnpm typecheck` | 只做 TypeScript 类型检查 |
| `pnpm test` | 纯逻辑单元测试（151 项） |
| `pnpm smoke` | 对着正在运行的 `pnpm dev` 做 HTTP 冒烟测试（另开终端，18 项） |
| `pnpm live-check` | 起一个本地 OpenAI 兼容端点，跑**真实 fetch 链路**（21 项，不需要任何 key） |
| `pnpm ui-test` | 无头浏览器端到端交互测试（353 项）+ 生成截图（12 张） |
| `pnpm electron` | 用本地 Electron 跑 `dist/`（相当于桌面版开发模式，需先 `pnpm build`） |
| `pnpm electron:build` | 构建 + 打包出单文件便携版 exe（`release/`，79.9 MB，含自愈启动器） |
| `pnpm electron:zip` | 构建 + 打包出解压即用的 zip（`release/`，109.8 MB，**推荐分发**） |
| `pnpm electron:pack` | 只解包到 `release/win-unpacked/`（调试用，启动最快；`electron:build` 也用它当输入） |
| `pnpm electron:check` | 驱动**打包后的真实 exe**跑 31 项验收（见第六节第 6 小节） |

### 4. 为什么必须走 `http://127.0.0.1`，而不是双击 `dist/index.html`

`file://` 文档的 origin 是**不透明的**：localStorage 能不能用、存在哪里，由浏览器版本、
启动参数与安全策略决定（有的浏览器直接抛 `SecurityError`，同一台机器换个浏览器就是另一份存储）。
本项目的进度（作答、标记、涂记、历史）全在 localStorage 里，所以它需要一个**稳定 origin**：

| | `file://` 打开 | `http://127.0.0.1:5173` |
| --- | --- | --- |
| origin | 不透明，行为随浏览器/策略而变 | 固定不变 |
| 进度保存 | 可能被禁用，也可能换浏览器/换策略就"丢" | 每次启动都是同一份存储 |
| 构建产物更新 | 书签/快捷方式可能指向被删掉的旧 hash 资源 | `index.html` 强制协商，刷新即最新 |

> 实测说明（本机 Chrome）：`file://` 下 localStorage 目前**能**写、也能跨刷新保留，
> 所以"双击 index.html"在 Chrome 上看起来是正常的 —— 但它不是可移植的保证：
> Firefox 等浏览器对 `file://` 直接禁用存储，企业策略与无痕模式也会禁；
> 而 `http://127.0.0.1:5173` 在任何浏览器、任何一次启动都是同一个 origin。

这也是 `serve.mjs` 存在的唯一理由：给这个纯前端应用一个真正的 origin。

### 5. 启动器出问题怎么办

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 双击后什么都没发生 | Node.js 没装或不在 PATH | 打开 `.serve.log`；装 Node.js 后重试 |
| 弹窗说 25 秒没响应 | 首轮构建失败，或依赖被删了 | 在项目目录跑一次 `pnpm install` 再看日志 |
| 弹窗说 5173 被别的程序占用 | 多半是你还开着 `pnpm dev`（或另一个 5173 服务） | 关掉那个程序再双击（启动器**不会**去杀它） |
| 页面能开，但进度不保留 | 地址不是 `http://127.0.0.1:5173/`，或在无痕窗口里 | 用启动器打开的地址；别用无痕窗口 |
| 想确认后台还在不在 | —— | 双击 `停止服务.vbs`，它会明确告诉你 |

### 6. 启动器内部是怎么做的（维护者看）

只有三个文件，零依赖：

| 文件 | 作用 |
| --- | --- |
| `serve.mjs` | `node:http` 静态服务：只监听 `127.0.0.1:5173`，正确 MIME（html/js/css/json/svg/png/woff…），`assets/` 下 hash 文件 `immutable` 一年、`index.html` 强制协商（带 `ETag`/`304`），路径穿越会被拒绝；另有 `/__health`（给启动器判断"是不是本应用"）与 `/__shutdown`（只接受带 `x-ielts-stop` 头的 POST）；`dist/` 缺失时用项目自带 Vite 构建一次 |
| `启动雅思练习.vbs` | 先 `GET /__health`：是本应用就只开浏览器；没在跑就用 **窗口样式 0** 隐藏启动 `node serve.mjs`，每 250 ms 轮询最多 25 秒，就绪后用 `Shell.Application.ShellExecute` 打开默认浏览器（全程没有控制台窗口） |
| `停止服务.vbs` | 隐藏执行 `node serve.mjs --stop`：先探测端口，是本应用才发关闭请求并等到端口释放。**不猜 PID、不 taskkill**，所以不可能误杀别的程序；退出码 0/2/3/其他 分别对应 已停止/没在跑/端口被占用/停止失败 |

端口固定不变是刻意的：`localStorage` 按 origin 分区，换端口 = 换一份空的题库进度。
重复启动的三层保护：启动器先探测 → `serve.mjs` 监听失败时再探测一次（是自己就直接退出复用）→ 端口被别人占用时明确报错，绝不起第二个服务。

---

## 二、技术栈

| 项 | 选择 | 理由 |
| --- | --- | --- |
| 构建 | **Vite 5** | 启动秒级、配置极少、原生 ESM |
| 桌面壳 | **Electron 33 + electron-builder** | 同一个 `dist/` 直接装进原生窗口，产出免安装 exe；不需要为桌面版重写任何界面代码 |
| 界面 | **React 18 + TypeScript** | 多视图 + 大量交互状态；`strict` 模式保证数据结构不出错 |
| 样式 | **原生 CSS + 设计变量** | 不引入 UI 框架，配色/字体/间距全部可控，才能真正还原官方视觉 |
| 动画 | **CSS `@keyframes`** | 零依赖；按本阶段要求不用动画库 |
| 大模型 | **浏览器直调 / 桌面版由主进程转发 OpenAI 兼容接口** | 只有 `fetch` + `AbortController`，不需要 SDK；浏览器里直连，打包版走 IPC 由主进程发请求以绕开 CORS |
| 持久化 | **同一个 `localStorage` API，落点可换** | 浏览器里是 localStorage；桌面版是把同样的键值写进 `%APPDATA%\IELTS Reading Mock\storage.json` |
| 依赖 | 仅 react / react-dom（+ 开发期 electron） | 零运行时依赖，纯本地、可离线运行，无路由库（视图切换用一个 state） |

> 「零运行时依赖」仍然成立：真实调用只用浏览器内置的 `fetch`，没有 axios、没有 openai SDK。
> 唯一的「联网」动作发生在用户按下 Generate 且填了 key 之后。

---

## 三、项目结构

```
ielts-reading-mock/
├─ index.html                    # 页面入口（挂载点 #root）
├─ vite.config.ts                # Vite 配置（base: './' 支持 file:// 打开）
├─ tsconfig.json                 # TypeScript 严格模式配置
├─ package.json / .npmrc / pnpm-workspace.yaml
├─ electron-builder.yml          # ★ 打包配置（只装 dist/ + electron/ + package.json）
├─ serve.mjs                     # 零依赖静态服务（127.0.0.1:5173，给应用一个稳定 origin）
├─ 启动雅思练习.vbs              # 双击启动：隐藏窗口跑 serve.mjs，再打开默认浏览器
├─ 停止服务.vbs                  # 双击停止：经 /__shutdown 关闭服务，不猜 PID
│
├─ electron/                     # ★ 桌面版外壳（打包进 exe，不是网页的一部分）
│  ├─ main.cjs                   # ★ 主进程：原生窗口、app:// 协议、单实例、快捷键、菜单
│  ├─ preload.cjs                # ★ 唯一的特权边界：暴露 storage / chat 两个桥
│  ├─ store.cjs                  # ★ 文件存储：storage.json（写穿内存 + 120 ms 防抖 + 原子写）
│  └─ chat.cjs                   # ★ 请求转发：net.fetch 发 chat-completions（绕开 CORS，带超时/取消）
│
├─ build/                        # ★ 打包资源：icon.ico / icon.png（scripts/make-icon.py 生成）
├─ release/                      # ★ 打包产物：IELTS-Reading-Mock-1.0.0-portable.exe（79.9 MB）
├─ public/                       # 静态资源目录
├─ dist/                         # 生产构建产物（pnpm build 生成）
├─ screenshots/                  # pnpm ui-test 产出的截图（12 张）+ 打包版实拍（3 张）
│
├─ scripts/                      # 不依赖任何测试框架的验证脚本
│  ├─ unit-test.mjs              # 纯逻辑单元测试（node:test，151 项）
│  ├─ smoke-test.mjs             # 开发服务器 HTTP 冒烟测试（18 项）
│  ├─ live-check.mjs             # 本地假端点 + 真实 fetch 链路（21 项）
│  ├─ ui-test.mjs                # 无头浏览器端到端测试（353 项）+ 截图
│  ├─ serve-check.mjs            # 本地服务自检（31 项：MIME/缓存/停止/重复启动）
│  ├─ electron-check.mjs         # ★ 打包版验收：CDP 驱动真实 exe（31 项，无第三方依赖）
│  ├─ desktop-launcher.cs        # ★ 自愈启动器：8 秒内没窗口就用 --no-sandbox 重试一次
│  ├─ build-portable.ps1         # ★ win-unpacked + 启动器 → 单文件 silent exe（NSIS）
│  └─ make-icon.py               # ★ 生成应用图标（Pillow）
│
└─ src/
   ├─ main.tsx                   # React 挂载入口（★ 挂载前先装好文件存储）
   ├─ App.tsx                    # 应用外壳：视图路由 + 各弹窗编排（接上 AI 保存与退出）
   ├─ types.ts                   # 全部领域类型（LlmSettings.typeCounts / 命中偏差类型）
   │
   ├─ data/
   │  ├─ sampleExam.ts           # 内置示例文章 + 13 道占位题
   │  ├─ builtinArticle.ts       # 把示例文章包装成文章库条目（首启种子数据）
   │  └─ exampleQuestions.ts     # ★ 唯一一份示例题目 JSON（导入示例 + 出题 Prompt 共用）
   │
   ├─ lib/                       # 与 React 无关的纯逻辑（可单元测试）
   │  ├─ library.ts              # 文章库：存储键、导入分段、段落编号、题型范围过滤、
   │  │                          #   题目 JSON 校验与写回、模型输出提取、文章→试卷、历史与设置校验
   │  ├─ generate.ts             # Prompt（含每题型数量）、checkTypeCounts 命中校验、重试、transport
   │  ├─ desktop.ts              # ★ 桌面版适配：localStorage 影子存储 + IPC 请求转发（浏览器里是空操作）
   │  ├─ grading.ts              # 判分引擎：按题型分组、精确/归一化比对、未答计错、解析文案
   │  ├─ llmSettings.ts          # 非敏感生成配置：每题型数量、合计/归一化、endpoint → URL
   │  ├─ mockChat.ts             # 端到端测试桩：从 prompt 读出 mix 并造出命中/故意不命中的答案
   │  ├─ annotations.ts          # 涂记区间 → 可渲染分段（高亮/下划线/备注嵌套）
   │  ├─ domOffsets.ts           # 鼠标选中范围 → 段落字符偏移
   │  ├─ placement.ts            # 浮动工具条/弹窗的定位与防溢出翻转
   │  └─ format.ts               # 倒计时、日期、时长、相对时间格式化
   │
   ├─ hooks/
   │  ├─ useLibrary.ts           # 文章库 + 历史 + 设置 + 生成配置；setArticleQuestions 通用写回
   │  ├─ useExamTimer.ts         # 倒计时（基于时间戳，后台节流也准确）
   │  ├─ useAnnotations.ts       # 涂记增删改查 + 冲突处理
   │  ├─ usePersistentState.ts   # 持久化状态（浏览器 = localStorage，桌面版 = storage.json）
   │  └─ useDismiss.ts           # 点击外部 / Esc 关闭浮层
   │
   ├─ components/
   │  ├─ MainMenu.tsx            # 主界面（文章行含"导入题目"快捷入口）
   │  ├─ PrepView.tsx            # 准备页（Read / Import / Generate 入口；顶栏统一 view-header）
   │  ├─ ExamView.tsx            # 机考界面（分栏、倒计时、涂记、题号联动、Submit 交卷 + 时间到自动交卷）
   │  ├─ ReadView.tsx            # 纯阅读 + 涂记视图
   │  ├─ GenerateView.tsx        # AI 出题：每题型数量配置 → 生成 → 命中校验 → 预览 → 保存/丢弃
   │  ├─ ResultView.tsx          # 结算/得分报告（总分、按题型统计、逐题对错、可展开 evidence/解析）
   │  ├─ AnswerSelect.tsx        # 答题页下拉（自绘 listbox，替换系统原生 select）
   │  ├─ ImportQuestionsDialog.tsx # 粘贴 JSON 导入题目（带精确定位报错）
   │  ├─ ImportDialog.tsx        # 导入文章（粘贴正文 / 选择 .txt）
   │  ├─ HistoryView.tsx         # 历史成绩页（自动记录的成绩 + 手工录入表单）
   │  ├─ SettingsView.tsx        # 设置页（默认值 + 数据管理）
   │  ├─ ConfirmDialog.tsx       # 通用二次确认弹窗
   │  ├─ TopBar.tsx              # 顶部栏：Menu、品牌区、倒计时、开始/暂停/重置
   │  ├─ PassagePane.tsx         # 左侧原文区（段落编号、选中取词、涂记渲染）
   │  ├─ SelectionToolbar.tsx    # 选中文字后的浮动工具条
   │  ├─ NoteComposer.tsx        # 新建备注弹窗
   │  ├─ AnnotationPopover.tsx   # 点击已有标记：改色 / 改备注 / 删除
   │  ├─ AnswerPane.tsx          # 右侧答题区（三种题型 + 无题目空态兜底）
   │  ├─ QuestionNavigator.tsx   # 底部题号导航条
   │  └─ Icons.tsx               # 内联 SVG 图标（无文字节点，避免干扰取词偏移）
   │
   └─ styles/
      ├─ tokens.css              # 设计变量：官方配色、字体、尺寸
      ├─ base.css                # 重置与基础样式
      ├─ app.css                 # 机考界面样式（自绘下拉/选项面板）
      └─ views.css               # 视图过渡 + 主界面/准备页/只读/生成/历史/设置样式
```

★ = 第 10 阶段（Electron 桌面版）新增或改动的文件；其余为前几阶段成果。

---

## 四、功能说明

### 1. 视图切换过渡动画

所有顶层视图（主界面 / 准备页 / 阅读 / 生成 / 答题 / 历史 / 设置）根部都带 `.view-enter`：

```css
@keyframes view-enter {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}
.view-enter { animation: view-enter 200ms cubic-bezier(0.22, 0.61, 0.36, 1); }
```

- **淡入 + 8px 轻微上移，200ms**，克制不花哨；切换视图会卸载旧根节点，动画自然重播。
- **不使用 `animation-fill-mode`**：动画结束后不残留 `transform`。
  这点很关键 —— 机考界面的涂记工具条与弹窗是 `position: fixed`，
  若祖先元素长期带 `transform` 会改变它们的定位基准。
- **遵循 `prefers-reduced-motion`**：系统开启"减少动画"时 `animation: none`。
  这也让端到端测试可以把过渡完全排除在可见性断言之外（测试默认强制开启该偏好）。

### 2. 手动导入题目（仅 JSON 粘贴）

入口有两处：**准备页**（无题时的提示卡片里，或有题时 Begin Test 下方的次级按钮）与
**主界面文章库行内的 ➕ 按钮**（导入的文章与尚无题目的文章才有）。

粘贴 JSON，边输入边校验，**不合法就精确报错、不会崩溃**：

| 校验项 | 不合法时 |
| --- | --- |
| 是否合法 JSON | `Invalid JSON: …` |
| 顶层结构 | 只接受 `QuestionGroup[]` / `{ groups: [...] }` / 单个 group 对象 |
| `number` | 必须是正整数且全局唯一（重复会指出是第几题与谁冲突） |
| `type` | 必须是 `select` / `radio` / `text` |
| `prompt` | 必须非空 |
| `answer` | 必须非空；`select`/`radio` 还必须是选项之一 |
| `options` | `select`/`radio` 必须有非空选项；`text` 带 options 只给警告 |
| 选项 `value` | 必须非空 —— 例外是 `{value:"", label:"Select…"}` 这种**占位项**（见下） |

> **占位项**：`select` 题常用一个空的 `{"value":"","label":"Select…"}` 作为"还没选"的提示。
> 校验器接受它（内置示例就是这么写的），但 `answer` 必须非空且必须等于某个选项的 `value`，
> 所以占位项永远不可能被当作正确答案。

报错带 **JSON 路径**（例如 `groups[0].questions[0].answer`），一眼定位到具体题目。
可选的 `evidence`（定位句）为空只给**警告**不阻断，右上角会汇总
"Question N has no locating sentence"。

**支持的字段**

```jsonc
[
  {
    "rangeLabel": "Questions 1–5",     // 可省略 → 由题号自动推导
    "instruction": "Choose the correct heading…",  // 可省略 → 用默认说明
    "referenceList": {                 // 可选，题目上方的参考清单
      "title": "List of Headings",
      "items": [{ "value": "i", "label": "First heading" }]
    },
    "questions": [
      {
        "number": 1,                   // 必填，正整数，全局唯一
        "type": "radio",               // radio | select | text
        "prompt": "…",                 // 必填；text 用 {{blank}} 标出空格位置
        "options": [{ "value": "TRUE", "label": "TRUE" }],  // 也可直接写 ["TRUE","FALSE"]
        "answer": "TRUE",              // 必填，须是选项之一
        "inputHint": "NO MORE THAN TWO WORDS",  // text 题的占位提示
        "evidence": "…",               // 可选：定位句（缺失只给警告）
        "explanation": "…"             // 可选：解析，结算页展开后显示（缺失不警告）
      }
    ]
  }
]
```

对话框里点 **Load example** 可直接载入一份合法示例（2 组 4 题，含 2 处故意缺失的定位句以演示警告，第 1 题带一条 `explanation` 演示可选解析）。

**写入行为**：成功后写入该文章的 `groups`，准备页的题数与题型范围**立即刷新**、Begin Test 解锁。
题目集被替换时，按题号保存的**作答与标记会被清空**（旧题号已不对应同一批题目），
但**涂记（高亮/下划线/备注）与界面偏好保留**；若原有题型范围在新题集中不存在，自动回退为 `All questions`。

> 写回逻辑集中在 `useLibrary().setArticleQuestions(articleId, groups)` ——
> **AI 出题复用的就是这个函数**，所以界面刷新、作答清理、题型范围回退这些行为完全一致。

### 3. Read passage only（纯阅读）

准备页的次级入口，打开一个只有原文与涂记工具的视图：

- **不答题、不判分、不启动计时**（顶栏标注 `READ ONLY · UNTIMED`，页面里没有倒计时/答题区/题号条）；
- 段落编号、字号、高亮 / 下划线 / 备注工具与机考界面完全一致；
- 涂记与机考界面**共用同一份按文章存储的数据**，在这里标注的内容进入答题时依然在；
- 顶栏 **Prepare** 回准备页，**Menu** 回主界面。

这样即使一篇文章还没有题目，也能正常使用阅读与涂记。

### 4. Generate questions（AI 出题，真实调用）

准备页的 **Generate questions** 打开生成视图，四步走完：

```
配置 endpoint + key → Generate → 模型输出经同一套校验 → 预览 → 保存 / 丢弃
```

**1 · API configuration 与题型数量**

| 表单项 | 默认 | 是否持久化 |
| --- | --- | --- |
| Base URL | `https://api.deepseek.com` | 存 `ielts-reading:llm` |
| Model | `deepseek-chat` | 同上 |
| **Question mix**（每题型数量） | Headings 4 / Multiple choice 2 / Completion 2 | 同上（`typeCounts`） |
| **API key** | 空 | **只存在当前标签页的 `useState`，刷新即消失** |

- 每种题型一个数量输入：`0` 表示**不出该题型**，单个题型上限 20；
  同屏右上角显示**合计**（如「8 questions in total」），它由三个数量实时相加得到，
  **不存在独立的「总题数」字段**——这正是上一轮出现「说好 8 题、出来 4 题」的根因之一。
- 合计为 0 时 Generate 直接置灰并给出原因；合计超过 40 同样置灰并提示收窄（一次请求最多 40 题）。
- 前端直调 OpenAI 兼容的 `/chat/completions`（只用 `fetch`）。Base URL 写域名、写 `/v1`、
  甚至贴整条 `/chat/completions` 都能识别，`buildChatCompletionsUrl()` 负责拼路径；
  表单下方实时显示最终请求的 URL。
- 「真实调用 vs 测试桩」被抽成 `ChatFn` 这一个可注入函数，`GenerateView` 只依赖它，
  所以整条链路在没有 key、没有网络的情况下也能被端到端测试跑通（见第六节）。
- key 输入框是 `type="password"`、`autoComplete="off"`，代码里没有任何把它写进存储的路径；
  这条约定由单元测试与端到端测试双重守护（`localStorage` 全量扫描不得出现该串）。

**2 · 出题 Prompt（把数量写死）**

`buildSystemPrompt()` 把**输出契约**钉死（字段、题型语义、质量规则），
`buildUserPrompt()` 则把**这一次要出多少、每种类型各多少**写清楚：

```
Produce exactly 8 questions, in this exact breakdown by type:
- 4 × list / heading matching (`select`)
- 2 × multiple choice or TRUE / FALSE / NOT GIVEN (`radio`)
- 2 × sentence completion (`text`)
Do not produce a type that is not listed, and do not exceed or fall short of any number above: the counts are checked against this breakdown.
Group the questions by type — one group per type, and no group for a type that is not listed.
Number the questions 1–8 consecutively in reading order across all groups.

Question mix (must match exactly): select=4, radio=2, text=2. Total: 8 questions.
```

- **数量为 0 的题型完全不出现**在 prompt 里（既不在清单，也不在 `select=…` 那一行），
  模型没有理由去补一个没人要的题型；
- 最后那行 `select=4, radio=2, text=2` 既是给人看的复述，也是**测试桩读取请求的接口**
  （`mockChat` 用它造出「刚好命中」或「故意不命中」的答案），所以端到端测试跑的是真实的命中校验；
- 其余字段要求不变：`options`/`answer` 必须一致、`text` 必须含 `{{blank}}`、
  `evidence` 逐字来自原文、按题型分组、编号连续等。

Prompt 里嵌入的示例 JSON 与手动导入的 *Load example* **是同一份数据**
（`src/data/exampleQuestions.ts`），所以「模型被要求写成什么样」和「校验器接受什么样」不可能漂移。

**3 · 两道校验：结构 + 命中**

```
模型输出
  → extractQuestionGroupsJson()            剥围栏 / 去掉前后废话
  → parseQuestionGroups()                  ① 结构校验（与手动导入同一个函数）
  → checkTypeCounts(groups, typeCounts)    ② 命中校验（题型集合 + 每种数量）
  → ok 才渲染预览
```

`checkTypeCounts()` 按**每道题自己的 `type`** 统计（不看分组），与配置逐项比对：

| 偏差 | 报告 |
| --- | --- |
| 少出（如要 4 个 headings，只给了 3 个） | `-1 (too few)`，红色 |
| 多出（如只要 2 个 multiple choice，给了 3 个） | `+1 (too many)`，橙色 |
| 出了没要的题型 | `asked 0 / produced 3`，同样按「多出」处理 |

- 命中 → 预览顶部出现 **「Matches your mix」**，可以保存；
- 不命中 → **自动重试一次**，把偏差逐条拼进 prompt
  （`buildRetryPrompt()` + `byType.select: 4 select questions were requested, but 3 were produced.`），
  用的是与结构错误相同的那条重试通道，不新增机制；
- 重试仍不命中 → **拒绝保存**，显示「The model did not follow your question mix」
  与一张 **Asked / Produced / Difference** 偏差表，并保留**模型原始输出**（可展开 / 复制）便于排查。

结构错误与命中错误在界面上是**两块不同的面板**：JSON 不合法时不会假装是「题型不符」，
反之亦然（`validate()` 里结构先过，`mismatches` 只在结构合法的前提下才有值）。

**4 · 保存 / 丢弃**

- **Save to article** → `setArticleQuestions(articleId, groups)`（与手动导入同一个写回函数）
  → 自动回准备页：题数、题型范围刷新，**Begin Test 解锁**；
- **Discard** → 只清掉预览，文章库一个字节都不动；
- 生成过程中按钮置灰、显示加载态与 **Cancel**（AbortController，真正中断请求）。

**失败与健壮性一览**

| 情况 | 表现 |
| --- | --- |
| 没填 key | 立即提示，不发请求 |
| Base URL / Model 为空 | 立即提示，不发请求 |
| 所有题型数量都是 0 | Generate 置灰 + 提示「at least one question type above 0」 |
| 合计超过 40 | Generate 置灰 + 提示收窄到 40 以内 |
| 网络不可达 / 被 CORS 拦 | `Could not reach <url>…` + 原因 |
| 401 / 403 | `The endpoint rejected the API key (HTTP 401)…` + 服务商原话 |
| 404 | 提示检查 Base URL（OpenAI 需 `/v1`） |
| 429 | 提示限流/额度 + 服务商原话 |
| 返回不是 JSON / 没有 content | 说明具体看到什么，并给出原始片段 |
| JSON 合法但题目不合法 | 列出 JSON 路径级错误，附原始输出，可重试 |
| **JSON 合法但题型/数量不符** | 自动重试一次；仍不符则给出偏差表 + 原始输出，且不允许保存 |
| 点了 Cancel | `Generation cancelled. Nothing was sent to the library.` |

### 5. 答题页下拉选择框（视觉统一）

List of Headings 这类 `select` 题原来用原生 `<select>`：展开的列表是**操作系统画的**，
灰底、系统字体、系统滚动条，和深蓝机考主视觉完全不搭，也无法用 CSS 修（原生弹层不受样式控制）。

本阶段改为 `AnswerSelect.tsx` **自绘 listbox**，全部取自 `styles/tokens.css` 的既有变量：

- 触发按钮：白底 + `--c-line` 描边、聚焦用 `--focus-ring`、右侧 chevron 在展开时旋转 180°；
- 弹出面板：`--c-surface` 白底、`--c-navy-600` 描边、`--shadow-pop` 投影、圆角 `--radius`；
- 选项行：罗马数字键用 `--c-blue-600`，悬停/当前项 `--c-blue-100`，
  已选项再加 `inset` 主色左边条 + 加粗；`Select…` 占位行斜体弱化；
- 交互与机考一致：↑↓ 移动、Enter 选中、Esc 关闭、Home/End 跳首尾、点外部关闭；
  焦点始终留在触发按钮上（用 `aria-activedescendant`），不会把答题区滚走；
- 仍保留一个视觉隐藏的原生 `<select>` 作为表单语义兜底，`aria-*` 属性完整。

### 6. 跳转链路

```
主界面 ──START──▶ 准备页 ──Begin Test──▶ 机考答题界面 ──Submit / 时间到──▶ 结算页
   ▲            │  ├──Read passage only──▶ 纯阅读视图            │   │
   │            │  ├──Import questions──▶ JSON 导入弹窗          │   └──Try again──▶ 机考答题界面（重新计时）
   │            │  └──Generate questions▶ 生成视图 ──Save──▶ 准备页（题目已就绪）
   └──── Menu ──┴──────────────────────────────────────────────┴───（结算页 Prepare / Menu）
```

准备页依然是进入**计时答题**的唯一入口；无题时 Begin Test 置灰并给出四条去向。
交卷是进入结算页的唯一入口：`Submit` 要二次确认（并报出未答数），倒计时归零则自动交卷。
结算页的两个出口都会清空本次作答：`Try again` 直接重开同一篇（重新计时），`Prepare` 回准备页。

### 7. 题型范围：从单选到多选

准备页的「Questions to practise」现在是**复选框组**（`role="group"`，原生 `<input type="checkbox">`）：

- **可以同时勾多类**：例如「Multiple choice」+「Sentence completion」→ 只练这两类，题号仍是原来的 6–13；
- **实时计数**：标题右侧「8 of 13 questions selected」，`In this attempt` 与 Begin Test 的提示同步；
- **`All questions` 快捷键**：一下全勾（按钮变 `Clear all`），再一下全清；
- **0 个勾选 = All**：这是唯一合理的读法（从"全勾"再取消时，用户想要的是"全部"而不是"没有"），
  界面用一行提示把这条规则说出来，而不是让用户猜；
- **旧数据自动迁移**：单值 `'radio'` → `['radio']`，`'all'` → `[]`，用户看到的状态不变。

数据层只有一条规则：**`QuestionScope = QuestionType[]`，空数组就是"不筛选"**。
`filterGroupsByScope()` 因此不再需要 `'all'` 分支，也不会出现"忘了处理某个值 → 空考场"这类静默失败。

### 8. 答案不进考场

三处渲染路径分别处理，同一目标：**练习过程中看不到答案**。

| 位置 | 行为 |
| --- | --- |
| 机考答题界面 `ExamView` | 只渲染题干、选项、输入框；`answer` / `evidence` 仅存在于内存里的数据对象，**不进 DOM**。端到端测试用唯一 token 的题目集锁死（见第六节第 4 小节）。判分只在**交卷那一刻**读一次答案，交卷前页面上连"对/错"反馈都不存在 |
| 生成预览 `GenerateView` | 答案与定位句**默认折叠**（`hidden`），正确项绿色高亮也延后；点右上角 `Show answers` 展开，`Hide answers` 收回；新一次生成/丢弃后自动回到折叠 |
| 交卷结算 `ResultView` | **唯一**允许展示答案/定位句/解析的地方（第 9 小节）。它与 `ExamView` 是两个组件，互不复用渲染分支，所以"练习页不泄漏"这个约束不会因为结算页改动而被打破 |

### 9. 判分与结算页（ResultView）

**判分规则**（`src/lib/grading.ts`，纯函数、无 DOM、可单测）：

| 题型 | 比对方式 | 说明 |
| --- | --- | --- |
| `select` / `radio` | 字符串**精确**匹配 | 答案就是选项 `value`，控件只会产出它，所以不容错 |
| `text` | 归一化后匹配 | 去首尾空白、折叠连续空白（含 tab / 不换行空格）、忽略大小写；**不做拼写容错、不做同义词**——机考也不接受 |
| 未作答 | `verdict: 'blank'`，计错 | 与真实机考一致；报表里与 `incorrect` 分开统计 |

`gradeAttempt(groups, answers)` 输出 `correct / total / answered / blank / accuracy`、
按题型分组的 `sections`（每组带自己的 `correct/total` 和逐题 `GradedQuestion`）、
以及固定形状的 `byType`。题号不重排，所以报表与答题页的题号可以对读。

**交卷入口**：底部导航最右侧的琥珀色 `Submit`（`nav-submit`）。
点它先弹二次确认，并把「已答 x / 共 y」和「还有 n 题没答，会按错判」写清楚；
倒计时归零时不再弹提示，**直接自动交卷**（真实机考时间到就是收卷），
报表顶部会显示 "Time was up" 说明。

**结算页**：
- 顶部四张卡：总分 `3 / 5`、正确率、用时（墙钟）、未答数，右上角徽标显示同一分数；
- 「How the paper was marked」：逐题型得分条 + 合计条，并写明"未答计错"和填空的容错范围；
- 逐题一行：`Your answer` vs `Correct answer` + `Correct / Incorrect / Not answered` 徽标；
- **默认折叠**的 `Show explanation`：点开才显示该题定位句（evidence）与解析。
  解析优先用题目自带的 `Question.explanation`（新增的可选字段，导入与 AI 出题都支持），
  没有就用定位句组织一句 —— "The passage says … — which makes … the answer."；
- 出口：`Try again`（清空作答、重新计时进同一篇）、`Prepare`、`Menu`。

**交卷即入历史**：`App` 在收到交卷结果时调用 `createHistoryRecord()` + `addRecord()`，
所以历史页立刻能看到这一条（文章 / 得分 / 正确率 / 用时 / 日期）。
重做不会覆盖旧记录，而是新增一条 —— 端到端测试专门核对「同一篇两条记录都在」。

**离开结算页会清空本次作答**（`clearAttempt()` 只删 `<文章id>:answers` 与 `:marked`）：
涂记、字号、分栏比例都保留，但下一次 Begin 是一张干净的新卷子。

### 10. 其余既有功能

- **主界面**：文章库（标题 / 段数 / 题数 / 最近练习时间）、Enter 开始、删除二次确认、历史与设置入口、统计。
- **文章导入**：粘贴或 `.txt`；空行分段（无空行则按回车逐行）、`A…Z, AA` 编号、首行自动识别为标题、导入前预览。
- **机考界面**：分栏可拖拽、倒计时（自适应取准备页限时）、涂记工具（4 色高亮 / 下划线 / 备注，可叠加）、
  题号跳转 + 滚动同步、Mark、Review 审阅模式、Back/Next。
- **历史成绩**：空态可用、录入成绩（实时预览正确率）、统计卡片、单条删除。
- **设置**：默认限时 / 段落编号方式 / 正文字号，恢复内置示例，重置进度，清空历史。

---

## 五、如何换成自己的文章与题目

**文章**：主界面 → *Import article* → 粘贴正文或选 `.txt`。

**题目（AI 生成）**：准备页 → *Generate questions* → 填 Base URL / Model / API key →
*Generate questions* → 在预览里确认 → *Save to article*。这是本阶段新增的主路径。

**题目（手动）**：准备页或文章库行 → *Import questions* → 粘贴本文档第三节那份 JSON
（点 *Load example* 看示例）。

要改内置示例本身，只需改 `src/data/sampleExam.ts`（`Question` 与 `QuestionGroup` 的类型定义见 `src/types.ts`）；
要改「AI 被要求写成什么样」，改 `src/data/exampleQuestions.ts`（示例）与
`src/lib/generate.ts`（prompt 文本）。

---

## 六、验证与测试

项目不依赖 Jest / Vitest / Playwright，所有验证脚本只用 Node 内置能力。

### 1. 纯逻辑单元测试（151 项）

```powershell
pnpm test
```

覆盖：涂记区间切分、倒计时/日期/时长/相对时间格式化、段落编号（含 AA/AB 进位）、
导入分段与标题识别、正确率计算与钳制、历史记录构造与排序、题型范围过滤（保留原题号、不改动入参）、
范围选项与题号区间标签、多选题型范围（集合归一化、旧单值迁移、组合过滤、失效题型剪枝）、
**判分引擎**（归一化、逐题判定、按题型汇总、未答计错、解析文案），以及**题目 JSON 校验**：
顶层结构、必填字段、类型枚举、题号唯一性、答案必须在选项内、字符串选项简写、
默认说明、区间标签推导、referenceList 透传、警告与错误的路径定位，再加上从 localStorage
读回脏数据时的容错。

本阶段新增（15 项，共 151）——**判分引擎**：

- `normalizeAnswerText`：首尾空白、连续空白、`\t`、不换行空格、大小写全部归一，
  但拼写错误**不**被"纠正"（`absorbtion` 仍是 `absorbtion`）；
- `isBlankAnswer`：`''` / 空格 / `\t\n` / `undefined` 都算空，`' a '` 不算空；
- `isAnswerCorrect`：选择类必须**精确**（`TRUE` ✓ / `true` ✗ / ` TRUE` ✗），
  填空类归一化后比较（`  Absorbs  ` ✓、`sound   channel` ✓、`soundchannel` ✗），
  没有答案键的题**永远不算对**；
- `gradeQuestion`：三种 verdict、`given` 会 trim、答案/evidence 随题带走；
- `gradeAttempt`：总数/正确/已答/未答/正确率、按题型分组（`select,radio,text` 顺序）、
  组内保留原题号、缺题型时 `byType` 仍给出 0 形状、空卷与"多余答案"都安全；
- `verdictLabel` 三段文案；`explanationFor` 优先用作者解析、否则用定位句组织一句、
  两者都没有时明说没有；
- `parseQuestionGroups` 接受可选的 `explanation`，缺失时**不产生警告**；
- `displayPrompt` 把 `{{blank}}` 画成空格占位，并折掉两边多余空白
  （`driven by ______.` 而不是 `driven by  ______ .`），预览与结算页共用同一个渲染。

上一阶段新增（9 项）——**题型多选**：

- `normalizeQuestionScope` 的四种输入：集合（去重并按 `select/radio/text` 规范排序）、
  旧单值 `'radio'` → `['radio']`、`'all'` 与脏值 → `[]`（空集合本身就是 All）、非数组对象；
- `questionTypesPresent` 按首次出现顺序列出题型；
- `filterGroupsByScope` 接受**组合**（`['radio','text']` 保留 2 组 8 题、不因勾选顺序改变分组顺序）、
  混合分组内只保留所选题目、空集合/`undefined` 原样返回（同一引用）、旧单值仍然可用；
- `pruneQuestionScope` 在题目集被替换后剪掉已不存在的题型（无交集时回到 All）；
- `scopeStillAvailable` 对组合的判定（只要有一类还在就仍然有效）；
- `examFromArticle` 用组合范围组装试卷（8 题、类型顺序正确），显式入参仍优先于存储值。

上一阶段新增（17 项）：

- **每题型数量**：缺省补齐、越界钳制（0–20、取整）、合计恒等于求和、
  `requestedTypes` 的稳定顺序、`isGeneratableMix` 在 0 与 40 边界上的行为；
- **旧数据迁移**：`{types, questionCount}` → `typeCounts`（平均分配，余数给前面的类型），
  未知类型丢弃，完全读不懂时回落默认，但**显式全 0 仍然保留**（该由界面拦，不由归一化偷偷补）；
- **Prompt 数量**：`Produce exactly 9 questions` + 逐题型 `- 4 × … / - 2 × … / - 3 × …`、
  编号区间 `1–9`、机读行 `select=4, radio=2, text=3`、**0 数量题型在 prompt 里完全不出现**、
  单题时用 `1 question` 而非 `questions`；
- **命中校验**：完全命中 / 少出 / 多出 / 出了没要的题型 / 按每题自身 `type` 统计（不看分组）；
- **偏差文案**：`too few` 与 `too many` 两个方向的措辞、`byType.<type>` 路径；
- **重试闭环**：第一次题型不符→重试命中（且第二次 prompt 含 `byType.radio` 与具体数字）、
  两次都不符（`failure` 带 `radio 4/2` 之类的明细、`requested`/`actual`/`mismatches` 齐全）、
  全 0 的 mix 直接拒绝且不发请求、`validateGeneratedOutput(raw)` 仍是纯结构校验、
  传入 mix 时才判命中；
- **原有 31 项**（模型输出提取、endpoint 归一化、错误文案、结构校验、取消与 transport 失败）全部保留。

### 2. 开发服务器冒烟测试（18 项）

```powershell
# 终端 A
pnpm dev
# 终端 B
pnpm smoke
```

检查 `index.html` / `#root`，以及 `main.tsx`、`App.tsx`（含全部视图路由、AI 写回接线与交卷接线）、
`PrepView`、`ImportQuestionsDialog`、`ReadView`、`GenerateView`（含 `generateQuestions`、
`Save to article`、`llmMock`）、`lib/generate.ts`、`lib/llmSettings.ts`、`lib/grading.ts`、
`AnswerSelect.tsx`、`ExamView`、`ResultView.tsx`、`lib/library.ts` 与两个样式表
（含 `@keyframes view-enter` 与 `prefers-reduced-motion`）**确实被编译**。

### 3. 真实链路检查（21 项，不需要任何 key）

```powershell
pnpm live-check
```

脚本用 `node:http` 起一个本地 OpenAI 兼容端点，然后让**真的** `createChatCompletion` 打过去：

- 请求打到 `/chat/completions`、带 `Authorization: Bearer …`、body 里是配置的 model +
  system/user 两条 message + `stream: false`；
- 响应的 `choices[0].message.content` 被正确取出（含 usage 统计）；
- 整条 `generateQuestions` 在真实 HTTP 上通过校验（2 组 4 题、命中配置的 2/2、attempts=1、
  prompt 里既有文章也有 `select=…` 机读行）；
- **同一个端点返回的固定答案配一个对不上的 mix 时会被拒**，偏差按题型报出、
  重试 prompt 里含 `byType.select`——这验证了命中校验在真实 HTTP 链路上也生效；
- 401 被翻译成可读提示并附上服务商原话；
- 返回非 JSON 时会重试一次，重试 prompt 里含 `REJECTED BY THE VALIDATOR`，最终给出 raw。

这条脚本补上了 mock 天然覆盖不到的部分：**网络层与错误映射**。

### 4. 端到端交互测试（353 项，无头浏览器）

```powershell
pnpm ui-test
```

流程：构建生产版本 → 注入测试脚本 → 无头 Chrome 打开构建产物 →
**在真实页面里执行** 353 项断言（含「答题 → 交卷 → 结算 → 重做 → 历史」整条闭环）→
用同一浏览器配置**重新加载**验证留存 →
在**开启与关闭"减少动画"**两种设置下各跑一次过渡动画检查 →
**用同一 profile 写入旧版单值 scope 再开一次页面**验证老数据迁移 →
**跑一次一分钟的倒计时**（虚拟时间快进）验证时间到自动交卷 →
截图 12 张。

**AI 出题链路怎么在没有 key 的情况下被测到**：`GenerateView` 的 transport 是一个可注入函数
（类型 `ChatFn`），页面只有在 URL 带 `?llmMock=<场景>` 或测试运行时设置
`window.__IELTS_LLM_MOCK__` 时才会用 `lib/mockChat.ts` 里的桩，否则永远走真实 `fetch`。
于是端到端测试驱动的是**真实组件**：真的按钮、真的请求构建、真的校验、真的写回。

桩端点是**从 prompt 里读出 mix 再作答**的（读 `Question mix (must match exactly): select=4, …`），
而不是返回一份写死的数据，所以测试覆盖的是真实命中校验：

| 场景 | 桩的行为 | 断言重点 |
| --- | --- | --- |
| `success` | 按请求的 4/2/2 造 3 组 8 题 | 预览出现、`Matches your mix`、保存后准备页变 8 题 |
| `retry` | 第一次结构坏（题号 0），第二次正常 | 结构错误也会自动重试 |
| `fix-mix` | 第一次题型平均摊（3/3/2），第二次按 4/2/2 | 命中失败会重试，且重试后接受 |
| `wrong-mix` | 永远平均摊 | 重试仍不命中 → 偏差表、禁止保存 |
| `invalid` / `http-error` / `network-error` | 结构错 / HTTP 401 / 不可达 | 各自的错误面板，互不串台 |

key 仍然必须手填——「没 key 就不发请求」本身也是被测行为。

本阶段新增/改写的断言：

- **判分闭环**（本阶段新增）：同一套「答案/定位句都是唯一 token」的题目集，
  第一次交卷故意答成 **3 / 5**：填空用 `  zzkeyoneword  `（大小写 + 首尾空格 → 判对）、
  另一题用 `ZZKEYFIVE   WORD`（连续空格折叠 → 判对）、选错一个选项、留一题空着；
  确认框报出「answered 4 of 5 / 1 question is still blank」→ 交卷 →
  报表 `3 / 5`、`60%`、未答 1、按题型 `select 1/1 · radio 0/1 · text 2/3`、
  逐题徽标 Correct / Incorrect / **Not answered**（不是 Incorrect）、
  空题显示 `—` 而不是猜测值；定位句与解析**默认折叠**，点开才出现（解析由 evidence 组织）。
  重做 → 卷面**全空**且倒计时回到 20:00 → 全部答对（另一套大小写/空格写法）→ `5 / 5`、`100%`；
  回历史页看到 **3 条记录**（5/5、3/5、手工录入的 9/13），说明重做是新增而非覆盖。
- **时间到自动交卷**（本阶段新增，独立 dump + 240s 虚拟时间）：把限时改成 1 分钟 → Begin →
  Start → 等倒计时归零（虚拟时间快进，真实耗时几秒）→ **不需要点任何按钮**就落在结算页，
  报表顶部出现 "Time was up"、分数照常判出、历史里多一条该文章的记录；
  结束时把限时改回 17 分钟，不影响后面的截图。
- **题型多选**：三个题型各一个复选框（`role="group"`，不再有 `radiogroup`）；
  默认全不勾 = All（「13 of 13 questions selected」+ 提示明说「Nothing is checked」）；
  勾一个 → 存成 `["radio"]`、摘要「4 of 13」、In this attempt 变 4；
  **再勾第二个 → `["radio","text"]`、摘要「8 of 13」、两行同时高亮、Begin 只渲染 6–13 题且原题号不变**；
  取消勾选 → 回到 `["text"]`；`All questions` 一键全勾（`["select","radio","text"]`、按钮变 `Clear all`）；
  `Clear all` 一键清空（`[]`，仍是 13 题）；空选择进考场就是 13 题。
- **答案全程隐藏**：用一套答案/定位句都是唯一 token 的题目集（`ZZKEY…` / `ZZEVIDENCE…`）
  导入后进考场，断言 `#root` 的文本与 HTML **不含任何 text 题答案、不含任何定位句、
  不含 `[data-answer]`/`[data-correct]`/`.is-answer` 等标记**；选择题的三个选项
  **class / checked 完全一致**（没有"正确项"被挑出来）；heading 题停在下拉占位行；
  填了一题、选了一个选项之后再断言一次：仍然没有任何答案/定位句/判分反馈出现。
- **预览的答案默认折叠**：8 条 answer 与 8 条 evidence 都在 DOM 里但 `hidden`、
  没有任何 `.generate-option.is-answer`、没有布局盒（`getClientRects()` 为空）；
  点 `Show answers` → 全部展开、正确项高亮出现、能读到 `Answer:` 与 `TRUE`；
  再点 `Hide answers` → 又全部收起、高亮消失。
- **旧数据迁移**（两轮独立 dump）：先用 `seed-legacy` 把 `questionScope` 写回旧版的
  单值 `"radio"` 并退出，再用同一个浏览器 profile 重新加载页面 → 准备页里 **Multiple choice 那行是勾上的**、
  摘要「4 of 13」、Begin 只渲染 6–9 题；随后任何一次勾选写回的是**数组**（`[]`），
  旧值从此不再出现在 storage 里。
- **回归守护**：跳转到第 9 题后滚动稳定，当前题**仍是第 9 题**；JSON 导入的四种错误定位；
  17 分钟限时、题型范围、历史记录、删除与刷新留存。

上一阶段的断言（全部保留）：

- **过渡动画**：视图根节点带 `.view-enter`、`0.2s`、无延迟、无 `fill-mode`、
  任一时刻只有一个动画根节点；**开启"减少动画"后 `animation-name: none`**。
- **纯阅读**：无答题区 / 无题号条 / 无倒计时、顶栏 untimed、能落下高亮、Prepare 回准备页。
- **AI 配置**：三个字段齐全（Base URL / Model / API key）+ **每题型一个数量输入**；
  默认 4 / 2 / 2，合计显示「8 questions in total」；key 字段是 password；
  表单下方显示推导出的请求路径；**存储里只有非敏感半区**；
  Preview 初始为空、`Save to article` 置灰；**不填 key 点 Generate 不发请求且给出提示**；
  Paste JSON instead 仍可用；Prepare / Menu 两条退路都在。
- **数量联动**：把 headings 改成 1 → 合计立刻变 5；
  三个都改成 0 → 合计 0、出现「at least one…」提示、Generate 置灰、三行都不再高亮；
  改回 4/2/2 → 合计 8、提示消失、Generate 恢复可用。
- **配置持久化**：改 endpoint/model/每题型数量 → 立即写入 `ielts-reading:llm`
  （含 `typeCounts: {select:3, radio:1, text:0}` 这种带 0 的组合）；
  **localStorage 全量扫描不含 key**；真正的刷新留存放到第 2 轮（`restore`）验证：
  刷新后三个数量框回填 4/2/2、合计 8，**key 字段为空**。
- **生成 → 预览 → 保存 → Begin 解锁**（`success` 场景）：加载态出现且含 Cancel；
  围栏被剥掉后通过校验；预览摘要「3 groups · 8 questions · 4 matching · 2 multiple choice」；
  顶部出现 `Matches your mix`；8 条 answer/evidence 齐全、无缺定位句警告；
  raw 输出默认折叠、可展开；点 Save 回准备页、题数变 8、**Begin Test 解锁**；
  文章库写入 3 组 8 题、**逐组核对题型与数量就是 4/2/2**（含 answer/evidence）；
  Begin 后 8 题渲染、题号 1–8、第 5 题是 T/F/NG、第 7 题是填空、第 1 题是自绘下拉。
- **命中失败自动重试**（`fix-mix`）：第一次平均摊成 3/3/2 → 自动重问 →
  第二次 4/2/2 被接受，并提示「第一次被拒、已带上问题重问」。
- **命中失败最终报告**（`wrong-mix`）：两次都不命中 → 不出现预览、
  标题变成「The model did not follow your question mix」、
  文案说明「re-requested once, same result」与「nothing can be saved」、
  偏差表正好两行（`select 4→3 -1 (too few)`、`radio 2→3 +1 (too many)`、命中一致的 completion 不列出）、
  Save 仍置灰、raw 仍可取、文章库一个字节都没动。
- **结构失败与命中失败不串台**：结构错时只出现 `.generate-errors`（JSON 路径级），
  不出现偏差表；命中错时只出现偏差表，不出现「invalid JSON」字样。
- **重试**：第一次结构被拒→自动重试成功，界面明确说明「第一次没通过、已带上错误重问」。
- **丢弃**：预览清空、明确说「未保存」、已保存的题集不受影响。
- **两次都非法**：拒绝保存、错误定位到 `groups[0].questions[0].answer`、
  文案写明「both attempts」、给出 raw、Save 仍置灰、已保存题集不受影响。
- **网络失败**：`http-error`（HTTP 401）与 `network-error`（不可达）各自给出对应提示，
  界面保持可用、不崩溃。
- **下拉选择框**：用 `.answer-select` 而不是原生控件；展开得到 9 个自绘选项；
  `aria-expanded="true"`；面板白底 + 深蓝描边；已选项底色 = `--c-blue-100`；
  占位行斜体；点选后收起并把 `ii` 填进触发按钮、题号条变已作答；
  ↑ 打开、Esc 关闭；能清回 `Select…`。

### 5. 启动服务自检（31 项）

```powershell
pnpm serve-check
```

只跑在备用端口（5199/5200），所以**可以在正常使用的同时跑**。它把 `serve.mjs` 当真实子进程拉起来，
再用真实 HTTP 打它：

- **MIME**：`index.html` 是 `text/html; charset=utf-8`，bundle 是 `text/javascript`，
  样式表是 `text/css`，`.map` 是 `application/json`；
- **缓存头**：`assets/` 下带 hash 的文件 `public, max-age=31536000, immutable`，
  `index.html` 是 `no-cache, must-revalidate` 且带 `ETag`；带 `If-None-Match` 再请求得到 **304 空响应**；
- **路由**：`/` 返回应用外壳、无扩展名的深链回落到外壳、缺文件 404、路径穿越被拒（403）；
  非 GET/HEAD 返回 405；`HEAD` 只有头没有 body；
- **健康检查**：`/__health` 回 `{"app":"ielts-reading-mock"}` 且 `no-store` —— 启动器靠它区分
  "本应用" 与 "别的程序占着 5173"；
- **重复启动**：第二个实例在**同一端口**启动时退出码 0 并打印 `already running`，原实例继续服务；
- **端口被占用**：先起一个假服务占住端口 → `serve.mjs` 退出码 3、`--stop` 也退出码 3 且**不动那个假服务**；
- **停止**：`--stop` 退出码 0 且端口释放；再 `--stop` 退出码 2（本来就没在跑）；日志文件确实写出。

### 6. 打包版端到端自检（31 项，驱动真实 exe）

```powershell
pnpm electron:check                              # release/win-unpacked 里的 exe
pnpm electron:check:exe                          # 直接测要发给别人的 portable exe
node scripts/electron-check.mjs --no-sandbox     # 只给「绕过启动器、直接测内层 exe」用
```

> `--from-exe` 那次验证**故意不加任何开关**：分发包里的启动器会先按正常沙箱启动，
> 发现窗口没起来再自动用 `--no-sandbox` 重试——31 项就是走这条真实路径跑通的。

`scripts/electron-check.mjs` 不装 Playwright / Puppeteer：它用 Node 自带的 `fetch` 与
`WebSocket` 直接连 Electron 的 **DevTools 协议**，点真实按钮、读真实存储、拍真实截图。
它先起一个**故意不回任何 CORS 头**的本地假端点，然后：

- **窗口**：标题是机考风格标题；`#root` 真的渲染出主菜单；`window.__ieltsDesktopStorage.installed === true`；
  存储路径落在 user data 目录（不是安装目录）；`localStorage` 的读写/删除/`Object.keys` 行为与浏览器一致；
- **做题**：START → 准备页 → Begin Test，**三种题型各答一题**（headings 下拉 / 单选 / 填空），
  断言 `:answers` 真的写进了存储；点 **Mark** 后 `:marked` 有值；
- **持久化**：`window.close()` 关闭 → **重新启动 exe** → `:answers` 与关闭前**逐字节一致**，
  重新进考场能看到已选的答案；
- **AI 生成**：把 Base URL 指向那个无 CORS 头的假端点 → 点 Generate questions →
  预览渲染出 `Matches your mix`、2 组 4 题；假端点确实收到 **1 次** 请求，
  `authorization: Bearer sk-electron-check` 说明 key 是由**主进程**带上的（渲染进程根本没发这个请求）。
  如果这条链路还是浏览器直连，这一步会直接失败在 CORS 上。

### 已验证结论（本阶段实测）

| 验证项 | 结果 |
| --- | --- |
| `tsc --noEmit` 类型检查 | ✅ 0 错误 |
| 纯逻辑单元测试 | ✅ **151/151** 通过 |
| 生产构建 `vite build` | ✅ 成功 |
| 开发服务器 + 模块编译冒烟测试 | ✅ **18/18** 通过 |
| 真实 fetch 链路（本地假端点） | ✅ **21/21** 通过 |
| 无头浏览器端到端交互测试 | ✅ **353/353 通过** |
| 本地启动服务自检 | ✅ **31/31** 通过（MIME / 缓存 / 304 / 停止 / 重复启动 / 端口被占用） |
| **打包版 exe 端到端自检** | ✅ **31/31 通过**（窗口 / 存储文件 / 关掉再开进度还在 / 主进程转发 AI 请求） |
| **分发产物** | ✅ `release/IELTS-Reading-Mock-1.0.0-portable.exe`，**70.9 MB**，双击即启动、无黑窗口（PE 子系统 = 2 / GUI） |
| 双击启动器实测 | ✅ 隐藏启动 + 无黑窗口 + 自动开浏览器；重复双击只有 1 个 node 进程；`file://` 与 `http://` 的 localStorage 对比见第一节 |
| 截图 | ✅ `screenshots/` 下 12 张界面图 + 打包版实拍 `13/14/15-electron-*.png` |

> 「配好真实 API Key 即可用」这一点由三层保证：`live-check` 证明**网络层**（真实 HTTP、真实
> header/body/响应解析、真实错误映射、真实命中校验）可用；端到端测试证明**界面链路**
> （配置→生成→结构校验→命中校验→预览→保存→Begin 解锁）可用；单元测试证明
> **Prompt 与两道校验**一致。三者叠加后，剩下唯一的变量就是用户自己的 key 与模型输出质量。

### 本轮改动：判分引擎 + 结算页 + 交卷闭环

**问题**：答完题只能靠"去历史页手工录一个成绩"，既不能判分，也看不到对错与解析；
上一轮的规则"答案不进练习界面"让这件事必须先有一个专门承载答案的页面。

**改法（一条链路四个落点）**：

| 层 | 改动 |
| --- | --- |
| 判分 | 新增 `src/lib/grading.ts`：`normalizeAnswerText` / `isAnswerCorrect` / `gradeQuestion` / `gradeAttempt`，纯函数、可单测，规则见第四节第 9 小节 |
| 领域类型 | `GradedQuestion` / `GradedSection` / `GradingResult` / `Submission`；`Question` 增加可选的 `explanation`（导入与 AI 出题都可携带，不写不报错） |
| 交卷 | `ExamView` 底部新增 Submit（琥珀色、`nav-submit`）；点击先 `ConfirmDialog` 报出"已答 x / 共 y、还有 n 题会按错判"；倒计时归零则**自动交卷**（`timedOut` 带到报表） |
| 结算 | 新增 `ResultView`：总分 / 正确率 / 用时 / 未答四张卡 + 按题型得分条 + 逐题 `Your answer` vs `Correct answer` + 可展开的定位句与解析 |
| 归档 | 交卷时 `App` 调 `createHistoryRecord()` + `addRecord()`，历史页立刻可见；`leaveResult()` 用 `clearAttempt()` 只清 `:answers` / `:marked`，涂记与界面偏好保留 |
| 路由 | `ViewId` 增加 `'result'`；`Try again` = 清空后回 `'exam'`（重新计时），`Prepare` = 回 `'prep'`，`Menu` = 回主菜单 |

**为什么判分规则要写死在纯函数里**：端到端测试、结果页和历史记录必须用**同一个**"正确"定义。
只有一个 `isAnswerCorrect()` 时，"报表显示 60% 但历史写 69.2%"这种漂移在结构上就不可能发生。

**为什么未答单独统计**：`verdict` 区分 `blank` 与 `incorrect`。分数上两者都算错（和机考一致），
但报表要能回答"是没来得及做，还是做错了"——这是复习时最有用的一个区别。

**兼容性**：`Question.explanation` 是可选的，旧题目集、旧 storage、AI 不产出该字段都照常运行；
解析缺失时用定位句组织一句，再缺失就明说"没有定位句"，不编造理由。
### 上一轮改动：题型范围多选 + 答案全程隐藏

**问题一**：准备页的「Questions to practise」只能单选一个题型，想同时练「填空 + 判断」做不到。
**问题二**：AI 出题后的预览把答案、定位句、正确项高亮直接摊开，核对题干时必然先看到答案。

**改法**：

| 层 | 改动 |
| --- | --- |
| 类型 | `QuestionScope` 由 `'all' \| QuestionType` 改为 `QuestionType[]`：**空集合就是 All**，不再需要会与真实题型撞车的 `'all'` 哨兵值 |
| 归一化 | 新增 `normalizeQuestionScope()`：集合去重并按 `select/radio/text` 规范排序；旧 storage 的 `'radio'` 自动迁移成 `['radio']`，`'all'`/脏值 → `[]`，一次迁移不改 `normalizeLibrary` 的容错契约 |
| 过滤 | `filterGroupsByScope()` 接受组合（也仍接受旧的单值），保留原题号、不改动入参、丢弃空分组 |
| 剪枝 | 题目集被替换时用 `pruneQuestionScope()` 剪掉不再存在的题型（例如导入的新题集没有 select），避免留下勾不掉也过滤不中的幽灵选项 |
| 界面 | 单选 radiogroup → **复选框组**（原生 checkbox，label 包住输入，键盘可用）；`All questions` 变一键全选/清空快捷键；顶部实时显示「已选 N 题 / 总题数」，下方提示说明「0 个勾选 = All」 |
| 答案 | `GenerateView` 的答案/定位句默认 `hidden`，正确项高亮也一并延后，点 `Show answers` 才展开；`ExamView` 侧不动渲染逻辑，改用**端到端断言锁死**（唯一 token 的题目集 + 结构性检查） |

**为什么"空集合 = All"比保留 `'all'` 更好**：`'all'` 与三种题型同处一个联合类型，
任何"忘了处理 all 分支"的过滤代码都会静默返回空考场；空数组天然是"没有过滤条件"，
`filterGroupsByScope` 里 `types.length === 0` 直接返回原引用，不写分支也不会错。

**迁移的实际效果**：老用户 localStorage 里 `questionScope: "radio"` 下次打开就是"只勾 Multiple choice"，
`"all"` 则是"一个都不勾"（仍然是全部题目），用户看到的状态与之前完全一致。

**答案为什么"藏起来"而不是"删掉"**：预览里的答案保留在 DOM 中（`hidden` + `[hidden]{display:none!important}`）
是为了仍可选中、仍可被测试读取；而**答题界面**则是真的一个字节都不渲染——
端到端测试用 `ZZKEY… / ZZEVIDENCE…` 这套唯一 token 验证了这一点：
换成选择题时，三个选项的 class 与 checked 必须完全一致，也就是说"正确项"在 DOM 里没有任何差别。

### 更早的改动：从「勾选题型」到「按题型配数量」

**问题**：勾了三种题型，模型却自由分布，而且没法规定每种各出几道。

**根因是三个缺口叠在一起**：

1. prompt 只声明「允许哪些题型」，没说每种要几道 —— 模型当然自己分配；
2. `LlmSettings` 里只有「题型集合 + 一个总题数」，**没有每题型数量**这个信息，
   所以界面想配也配不出来；
3. 生成后只跑 `parseQuestionGroups()` 的**结构校验**，它只关心「每道题是否合法」，
   **完全不关心题型集合与数量**，所以「说好 4 个 headings 却给了 9 个 T/F/NG」也能一路通过。

**改法（三处对齐同一个事实源）**：

| 层 | 改动 |
| --- | --- |
| 数据 | `LlmSettings.types + questionCount` → `typeCounts: Record<QuestionType, number>`；总题数变成**派生值**（`totalRequestedQuestions()`），不再单独存 |
| 界面 | 勾选框 → **每题型一个数量输入**（0 = 不出），右上角实时合计；合计为 0 或超过 40 时禁用 Generate 并说明原因 |
| Prompt | `buildUserPrompt()` 逐题型列出数量，并附机读行 `select=4, radio=2, text=2`；数量为 0 的题型**完全不出现** |
| 校验 | 结构校验之后新增 `checkTypeCounts()`：按每题自身 `type` 统计并与配置逐项比对；不命中走**同一条重试通道**，仍不命中则拒绝保存并给出偏差表 |

**为什么不再可能「跑偏还静默通过」**：prompt 说的、界面显示的、校验用的，都是同一个
`typeCounts` 对象算出来的，三者没有各自独立的分支可以漂移。

**兼容性**：老 storage 里如果是 `{types: [...], questionCount: N}`，`normalizeLlmSettings()`
会把它**平均分配**到那几个题型（余数给靠前的类型），所以升级后老用户的配置不会丢；
新写入一律是 `typeCounts`。

### 上一轮修掉的三个真实缺陷（保留记录）

**1. 下拉选择框的「系统原生弹层」**

原生 `<select>` 的展开列表由操作系统绘制，CSS 管不到，所以它和深蓝主视觉永远对不上。
现在换成自绘 listbox（`AnswerSelect.tsx`），配色/字体/圆角/阴影全部取自
`styles/tokens.css` 与 `styles/app.css` 的既有变量，交互也补齐了键盘操作 ——
详见第四节第 5 小节与 `screenshots/09-answer-list.png`。

**2. Prompt 让模型写的东西，校验器反而不收**

写完 prompt 后先跑了一遍截图，发现生成的 set 被自己的校验器拒了：
`groups[1].questions[3].options[0].value  An option needs a non-empty "value"`。

原因是我在 prompt 里要求 `select` 题把一个 `{"value":"","label":"Select…"}` 占位项放在选项最前面
（内置样例题正是这个写法），而校验器当时要求「每个选项的 value 必须非空」。
也就是说：**连内置示例自己都过不了导入校验**，只要有人把示例改成 select 题就会发现。

修法不是删掉 prompt 的要求，而是让校验器认清「空 value + 有 label」是**占位项**而不是答案：

- 允许 `{value:"", label:"Select…"}` 通过，仍拒绝 `{value:"", label:""}` 这种彻底的空项；
- `answer` 依旧必须非空且必须是某个 `option.value`，所以占位项**永远不可能成为答案**；
- 补了单元测试（占位项通过 / 空 answer 仍被拒）与端到端断言（自绘下拉的占位行斜体弱化）。

**3.（回归记录）跳题后当前题被邻居抢走**

端到端测试里"跳题后当前题仍应是第 9 题"的断言一度偶发失败，诊断信息显示
`current=8 marked=false markedButtons=[9]`：跳到第 9 题后，导航条高亮跑到了第 8 题。

原因不是测试不稳定，而是**产品逻辑缺陷**：`jumpTo` 自己滚动答题区会触发 `scroll` 事件，
原先只用一个 550ms 的计时器屏蔽这个事件；当目标题靠下、滚动被最大值截断时，
事件可能在计时器结束后才到达，于是"离锚点最近的题"规则把当前题改成了邻居。
现已改为**按滚动终点识别自己的滚动**（瞬时滚动读回真实落点，平滑滚动记录目标值），
计时器只作为动画期间的兜底，并补上了断言。

### 测试脚本本身踩到的两个坑（留作备忘）

**1. 内联脚本必须是纯 ASCII**

测试 harness 是注入到 `dist/index.html` 里的内联 `<script type="module">`。这个页面**没有在注入点之前
声明 charset**，所以只要内联脚本里出现一个非 ASCII 字节（哪怕只是注释里的一个破折号），
Chrome 就可能把整页按 Windows-1252 解析，脚本直接语法错误 —— 现象是「页面正常、但一条断言结果都没有」。
现在 `writeHarness()` 会在注入前检查并**直接报错**，harness 源码里的非 ASCII 字符全部写成 `\uXXXX`。

**2. 不要从页面里 `location.reload()`**

「配置项刷新后还在吗」曾经写在同一轮流程里，用 `location.reload()` 触发。结果是：reload 后
harness 又从头跑一遍，再 reload …… 无限循环，Chrome 永远不会 idle，`--dump-dom` 一个字节都吐不出来。
现在刷新留存放在第二轮（`restore`：同一个浏览器 profile 再开一次页面）里验证，这本来也更接近真实场景。

---

## 七、数据持久化

作答、标记、涂记、分栏比例、字号、段落编号方式按**文章 id** 独立保存；
文章库、历史成绩与设置是全局的。

**键与结构没变，只是落点变了**：

| 运行方式 | 落点 |
| --- | --- |
| 浏览器（`启动雅思练习.vbs` / `pnpm dev`） | 浏览器 localStorage，origin = `http://127.0.0.1:5173` |
| **桌面版 exe** | **`%APPDATA%\IELTS Reading Mock\storage.json`**（同一批键、同一个 JSON 字符串） |

> **目录是应用自己先建好的**，这一步不是可有可无：Chromium 在 `whenReady()` 之前就按
> profile 目录去建单实例锁文件，目录不存在时整个进程直接以
> `Lock file can not be created! Error code: 3` 静默退出、一个窗口都不出——这正是
> 「双击后点仍要运行、然后什么都没发生」的根因。现在启动前会建目录并试写一次；
> 如果 `%APPDATA%` 不可写（受限账号、漫游配置异常），自动退到
> `%LOCALAPPDATA%\IELTS Reading Mock`，启动结果写进
> `%TEMP%\ielts-reading-mock-startup.log`（以及数据目录里的 `startup.log`），
> 里面包含选中的目录、是否走了兜底、以及任何未捕获异常。

* `storage.json` 的形状是 `{ schema, savedAt, keys, data: { "<键>": "<原来的 JSON 字符串>" } }`，
  `data` 里的键就是下表那些，值是原来要写进 localStorage 的那串 JSON —— 所以
  `normalizeLibrary` / `normalizeHistory` / `normalizeSettings` / `normalizeLlmSettings`
  这套校验和迁移逻辑**一行都不用改**，旧数据（含旧版 `questionScope` 单值）照样能被读进来。
* 渲染进程仍然只认 `window.localStorage`：`src/lib/desktop.ts` 在 React 挂载前把它换成
  「内存 Map + 同步 IPC」的实现，`getItem / setItem / removeItem / clear / key / length`
  以及 `Object.keys(localStorage)` 的行为都跟浏览器一致（`resetAllProgress()` 就是靠枚举键来清进度）。
* 写入是「写穿内存 + 120 ms 防抖 + 临时文件 rename 原子替换」，关窗/退出/刷新时都会**同步 flush**，
  所以刚点完选项就关掉也不会丢最后一次改动。
* 文件损坏（手改坏了、磁盘写一半）时不会覆盖它：会重命名成 `storage.json.corrupt-<时间戳>` 留证据，
  然后从空库启动。
* 第一次在桌面版启动且 `storage.json` 还不存在时，会把这个 profile 里**旧版本留下的
  `ielts-reading:*` / `<id>:answers` 一类键**一次性搬进文件（只搬白名单里的键，且只在文件不存在时发生）。

**为什么要文件而不是继续用 localStorage**：Electron 里 localStorage 其实是可靠的（Chromium 存在
userData 的 LevelDB 里，跨版本跨会话都在）。换成 JSON 不是为了修一个 bug，而是为了三件事：
① 它是一份**人可读、可直接备份/迁移**的文件（发给别人时连进度一起带走，出问题也能看一眼）；
② 它不依赖 Chromium 的存储实现与「清除站点数据」这类策略，升级 Electron 也不会动它；
③ 验收「关掉再打开进度还在」时，可以直接对比文件内容，而不是只能靠界面观察。
代价是要自己处理原子写、损坏恢复与 flush 时机 —— 这些都在 `electron/store.cjs` 里，约 200 行。

| 键 | 内容 |
| --- | --- |
| `ielts-reading:library` | 文章库（标题、段落、**题目 groups**、限时、**题型范围 `questionScope: []`**、最近练习时间） |
| `ielts-reading:history` | 历史成绩记录 |
| `ielts-reading:settings` | 测试默认值 |
| `ielts-reading:llm` | **AI 出题的非敏感配置**（Base URL / Model / **每题型数量 `typeCounts`**） |
| `ielts-reading:active-article` | 当前选中的文章 id |
| `<文章id>:answers` | 该文章的作答（导入 / AI 生成新题目集时会被清空） |
| `<文章id>:marked` | 该文章被标记的题号（同上） |
| `<文章id>:annotations` | 该文章的涂记（导入 / 生成题目时**保留**） |
| `<文章id>:labelStyle` / `:fontScale` / `:splitRatio` | 该文章的界面偏好（导入 / 生成题目时**保留**） |

**API Key 不在上表里，也不应该在**：它只活在 `GenerateView` 的 `useState` 里，
关掉标签页即消失。代码里没有任何 `localStorage.setItem` 会碰到它，端到端测试还会把整个
`localStorage` 扫一遍，确认搜不到测试时输入的 key 片段。桌面版同理：key 只在
「渲染进程 → 主进程 → 端点」这一条链路的**内存里**出现，`storage.json` 里没有它，
`electron/chat.cjs` 也不写日志。

所有键都会经过 `normalizeLibrary` / `normalizeHistory` / `normalizeSettings` /
`normalizeLlmSettings` 校验；`questionScope` 现在是**题型数组**（`[]` 表示全部），
旧版的单值 `all / select / radio / text` 由 `normalizeQuestionScope()` 迁移成 `[]` 或 `['radio']` 这类一项数组，
无法识别的成员逐个丢弃（非数组、未知字符串、数字一律不进结果），
`typeCounts` 每个题型都被钳制到 0–20（无法读出的整个 mix 才回落默认，
**显式全 0 会保留**——「能不能生成」由界面判断，不靠归一化偷偷补），
endpoint / model 为空时回落到默认值，因此存储被改坏或来自旧版本也不会导致页面崩溃。

清空方式：设置页的三个危险操作，或浏览器 DevTools → Application → Local Storage。

---

## 八、环境相关说明

### 1. pnpm 必须使用扁平依赖布局

`pnpm-workspace.yaml`：

```yaml
nodeLinker: hoisted
allowBuilds:
  esbuild: true
```

原因：本机文件系统的 `fs.realpathSync()` **不解析目录联结（junction）**，
而 pnpm 默认用软链接组织 `node_modules`，导致 Node 解析不到 vite 的间接依赖
（esbuild / rollup / postcss），`vite` 直接启动失败。改用 npm 风格的扁平布局后正常。
> pnpm 11 已不再读取 `package.json` 的 `pnpm` 字段和 `.npmrc` 的 `node-linker`，
> 这些设置必须写在 `pnpm-workspace.yaml` 里。

### 2. 界面语言为英文

为还原雅思官方机考界面，机考部分的按钮与提示全部使用官方英文原文
（`Start / Pause / Reset`、`Highlight / Underline / Note / Clear`、`Mark / Review`、`Back / Next`），
主界面、准备页、只读视图、生成视图、历史、设置也保持英文，整体一致。

### 3. 跳题滚动与"减少动画"

点击题号跳题默认使用平滑滚动；若系统开启了"减少动画"（`prefers-reduced-motion: reduce`），
则改为瞬时跳转，视图过渡动画也一并关闭。这既是无障碍要求，也让自动化测试可稳定断言。

### 4. 单元测试直接用 Node 跑 TypeScript

`scripts/unit-test.mjs` 通过 Node 原生的类型擦除直接 `import` `.ts` 文件，不需要构建步骤。
代价是：**纯逻辑模块之间的相对 import 必须带 `.ts` 扩展名**（Node 的 ESM 解析不会自动补后缀），
而 Vite 两种写法都接受。因此 `generate.ts` / `llmSettings.ts` / `mockChat.ts` 里写的是
`from './library.ts'`，`tsconfig.json` 也相应打开了 `allowImportingTsExtensions`。

### 5. 打包这台机器上的五个坑（都是环境问题，不是应用代码问题）

打 exe 时踩到的、值得写下来的五个：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `pnpm add electron` 报 `ERR_PNPM_UNEXPECTED_STORE`，`spawn EPERM`，`EPERM unlink node_modules/...` | 本次会话的文件策略把写入限制在工作区内，而 pnpm 的 store 在 `D:\.pnpm-store`；`node_modules` 上还有一条 `Everyone: DeleteSubdirectoriesAndFiles` 的拒绝项，pnpm 无法整目录重建 | 把 store 指到工作区内（`--store-dir D:\dsh_work\.pnpm-store`）；装包改用 `npm install --ignore-scripts`（沙箱下 npm 的 postinstall 会因管道 `spawn EPERM` 失败），再手动跑 `node node_modules/electron/install.js` 下载运行时 |
| `electron-builder` 首次运行卡在 `winCodeSign-2.6.0.7z`，报 `Cannot create symbolic link` | 该压缩包里含 macOS 的符号链接，非管理员令牌无法创建 | `electron-builder.yml` 里 `win.signAndEditExecutable: false`：不签名、也不改写 exe 资源，本来就不需要这套工具（代价：exe 的版本资源仍是 Electron 默认值，图标由 NSIS 外壳提供） |
| NSIS 编译报 `Internal compiler error #12345: error creating mmap the size of 90808006` | `%TEMP%` 指向的目录在这个受限会话里无法 mmap 大块内存 | 打包前把 `TMP`/`TEMP` 指到工作区内（如 `D:\dsh_work\.tmp`）就好了 |
| 打包时 `⨯ mkdir C:\Users\...\AppData\Local\electron: Access is denied` | `app-builder` 想往 `%LOCALAPPDATA%\electron` 解压运行时，本会话对未知程序的该目录写入被拒 | 先把 `electron-v33.4.11-win32-x64.zip` 落到工作区，用 7za 解压，然后 `electron-builder --config.electronDist=<解压目录>`，完全绕开 `%LOCALAPPDATA%` |
| `nsis-resources-3.4.1.7z` 下载 `wsarecv: connection attempt failed` | GitHub release 直连超时（`nsis-3.0.4.1` 那次却成功了，纯网络抖动） | 设 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`；Electron 运行时同理用 `ELECTRON_MIRROR` + `electron_config_cache` 指到可写目录 |

> 还有两个只在自动化里会遇到的：`ELECTRON_RUN_AS_NODE=1`（某些终端/CI 会设）会让 Electron
> 当纯 Node 跑，启动就退；`scripts/electron-check.mjs` 启动子进程时会把它删掉。

### 6. 双击没反应：两个真实原因，都已经在代码里兜住

这台机器上真的踩到了「双击 → SmartScreen → 仍要运行 → 什么都没有」，查到两个独立原因：

**① 数据目录不存在（应用 bug，已修）**。应用把 userData 指到
`%APPDATA%\IELTS Reading Mock`，但 Chromium 在 `whenReady()` 之前就要在该目录建单实例锁；
第一次运行目录还不存在时，进程以 `Lock file can not be created! Error code: 3` 直接退出，
连窗口都不画。现在启动前会 `mkdir` + 试写，`%APPDATA%` 不可写时退到 `%LOCALAPPDATA%`。

**② Chromium 沙箱在这种会话里起不来（环境问题）**。开启沙箱时 Electron 在应用代码执行前就退出
（`0x80000003` / `STATUS_BREAKPOINT`）；最小 Electron 应用、甚至 `electron.exe --version` 都一样，
加 `--no-sandbox` 全部正常，而同会话里 Edge（Chromium 内核、带沙箱）能跑。
分发包因此带一个**自愈启动器**（`scripts/desktop-launcher.cs`）：先按正常方式启动，
8 秒内没等到窗口就自动用 `--no-sandbox` 再启动一次。正常机器永远走第一条路，
沙箱保留；起不来的机器自动兜底，不需要用户改任何东西。

两条都有迹可查：`%TEMP%\ielts-reading-mock-startup.log` 里会写
`userData=… fallback=false/true`、以及任何未捕获异常。想手动绕过启动器直接验证：

```powershell
# 在 exe 所在目录打开 PowerShell（地址栏输入 powershell 回车），然后：
.\IELTS-Reading-Mock-1.0.0-portable.exe --no-sandbox
```

---

## 九、如何用自己的模型 / 端点

生成视图里直接改就行，不需要动代码：

| 想要 | Base URL | Model |
| --- | --- | --- |
| DeepSeek（默认） | `https://api.deepseek.com` | `deepseek-chat` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| 本地 Ollama | `http://localhost:11434/v1` | `qwen2.5:14b` |
| 自建网关 / 代理 | 任意 OpenAI 兼容根路径 | 网关里的模型名 |

两点需要知道：

1. **浏览器版是直连，所以端点必须允许 CORS**。自建网关要回
   `Access-Control-Allow-Origin`（以及 `Authorization` 预检头）；
   OpenAI / DeepSeek 官方接口都允许浏览器直连，但 key 会出现在浏览器里 ——
   这是「纯本地工具、无后端」这一取舍的必然结果，适合个人本机使用。
   **桌面版没有这个问题**：请求由主进程发出（`electron/chat.cjs`），不看 CORS，
   自建网关/本地 Ollama 这类不回 `Access-Control-Allow-Origin` 的端点也能直接用；
   key 只在这一条 IPC 链路上出现，不落盘。
2. **输出必须能被 `parseQuestionGroups()` 接受，并且题型数量要和配置一致**。
   小模型容易在这些地方翻车：题号不连续、`answer` 与 `option.value` 对不上、
   `text` 题忘了写 `{{blank}}`、把 JSON 泡在解释文字里、以及**不按数量出题**
   （比如把 8 题全出成 T/F/NG）。前三种会被结构校验拦下、第五种会被命中校验拦下，
   两者都会带上具体问题自动重问一次；第四种 `extractQuestionGroupsJson()` 会先把围栏和废话剥掉。

想换 prompt 风格，改 `src/lib/generate.ts` 的 `buildSystemPrompt()` / `TYPE_SPEC` / `buildUserPrompt()`；
示例 JSON 改 `src/data/exampleQuestions.ts` —— 手动导入的 *Load example*
和 prompt 里的契约会一起变。想加一种新题型（例如 Matching Features），除了
`QUESTION_TYPES` / `QUESTION_TYPE_LABELS` / `AnswerPane.renderControl()`，
还要在 `TYPE_SPEC` 与 `TYPE_PROMPT_NAME` 里给它一句给模型看的说明，
并把 `TYPE_CHOICES` 和 `TypeCounts` 的键补上 —— 数量配置、prompt、命中校验就会自动生效。

---

## 十、下一阶段建议

1. **错题回原文**（最高优先）：结算页已经有定位句，下一步是点一句就跳回原文并用高亮标出，
   把「为什么错」变成「回去看一眼」。这需要把 `evidence` 文本匹配回段落偏移，
   `lib/domOffsets` 与 `lib/annotations` 已有可复用的基础。
2. **判分容错的可配置化**：现在填空只忽略大小写/空白。可以给设置页加「接受拼写小错（1–2 个字符）」、
   「接受答案别名（`answer` 支持数组）」两个开关 —— 但默认必须仍是"严格"，
   否则分数会虚高。
3. **交卷前的自动检查**：交卷确认里已经报出未答数，可以再加「跳转到第一道未答题」，
   以及「这道答案看起来不像选项之一」之类的提示（不判对错，只提示格式）。
4. **流式生成**：`ChatFn` 已经是一个函数边界，把 `stream: false` 换成 SSE 读取即可
   边生成边渲染，预览可以逐组出现而不是等整包。
5. **生成时顺带出解析**：prompt 已把 `explanation` 列为可选字段，可以让它默认必出，
   结算页就能直接显示模型写的解析，而不是用定位句组织一句。
6. **多篇 Passage**：`Exam` 类型已预留 `groups`，扩展为 Passage 1/2/3 + 全局 40 题 + 60 分钟总计时。
7. **更多题型**：Multiple Choice 多选、Matching Features、Summary with word bank、
   Diagram Labelling —— 在 `AnswerPane.renderControl()` 加分支，
   并在 `QUESTION_TYPES` / `QUESTION_TYPE_LABELS` 登记，导入校验、数量配置、
   命中校验与 AI prompt 会自动支持。
8. **命中的部分补救**：现在命中失败只能整份重试；可以做成「保留命中的题型、只重问缺的那几道」，
   减少 token 与等待。
9. **生成历史**：把每次生成的 set 连同 model 名与配置的 mix 存一份，供「再生成一次 / 对比」使用。

---

## 十一、分发与使用（Windows 桌面版，给别人用）

### 1. 成品在哪、多大

| 文件 | 体积 | 说明 |
| --- | --- | --- |
| `release/IELTS-Reading-Mock-1.0.0-win-x64.zip` | **109.8 MB** | ★★ **首选**：解压一次，双击里面的 `IELTS Reading Mock.exe`。不经过自解压壳，启动最快、最不容易被拦 |
| `release/IELTS-Reading-Mock-1.0.0-portable.exe` | **79.9 MB** | 单文件版：双击后先自解压到 `%TEMP%`。体积小，但首次启动要先解压（个别机器上自解压壳会被安全软件拦住，所以 zip 才是首选） |
| `release/win-unpacked/` | 268 MB | 打包中间产物 + 调试用（免解压直接跑，别直接发） |

体积几乎全是 Electron 运行时：解包后 268 MB 里，`app.asar`（真正的应用代码）只有 **0.36 MB**，
其余是 Chromium/Node 的 dll、pak、icu 数据。单文件 exe 用 NSIS solid LZMA 压到 79.9 MB；
zip 用 deflate，109.8 MB——差 30 MB 换来「不用解压、不会被自解压壳拦」。
两个包的应用内容一样，都排除了 `src/`、`scripts/`、`screenshots/`、`node_modules/`、`*.map`、`*.ts`：

```yaml
files:
  - package.json
  - dist/**/*
  - electron/**/*
  - build/icon.ico
  - '!**/*.map'
  - '!node_modules/**'
```

### 2. 别人拿到后怎么打开

**推荐：zip 版**

1. 把 `IELTS-Reading-Mock-1.0.0-win-x64.zip` 发给对方。
2. 对方**右键 → 全部解压**（或双击 zip → 全部解压），得到 `IELTS-Reading-Mock-1.0.0\` 文件夹。
3. 进文件夹，**双击 `IELTS Reading Mock.exe`**。几秒内出现窗口；**全程没有黑窗口、没有命令行**。
   文件夹里另有 `README.txt`（同样的话，放在包内给不看文档的人）。
4. 对方机器上**不需要 Node、不需要 `pnpm install`、不需要联网**（只有点 Generate questions 时才联网）。

**备选：单文件 exe** —— 双击 `IELTS-Reading-Mock-1.0.0-portable.exe`，它会先把运行时解压到
`%TEMP%\IELTS-Reading-Mock\1.0.0`（几秒到几十秒，取决于磁盘），再调同一个启动器。

首次打开可能遇到的三件事：

| 现象 | 原因 | 怎么办 |
| --- | --- | --- |
| 蓝色「Windows 已保护你的电脑」(SmartScreen) | exe **没有代码签名证书**（个人工具，买证书不划算） | 点「更多信息」→「仍要运行」 |
| 双击后几秒内没反应 | 启动器正在做兜底：先用沙箱启动，失败后再用 `--no-sandbox` 重试 | 等 5–10 秒；仍无窗口就看下面一行 |
| 还是没有窗口 | 见 `IELTS-Reading-Mock-1.0.0\launcher.log`（启动器写的）与 `%TEMP%\ielts-reading-mock-startup.log`（应用写的） | 把这两个文件发回来就能定位；zip 版不会卡在自解压阶段 |

### 2.1 让 Windows 的两个提示不再出现（一次搞定）

Windows 会给「从网上下载的文件」加一个 Internet 标记（Mark-of-the-Web），于是双击时先问
「打开这些文件可能会对你的计算机有害」，再弹 SmartScreen「Windows 已保护你的电脑」。
两个弹窗都只检查这个标记，**和程序本身无关**。去掉标记就不会再弹：

| 做法 | 操作 | 说明 |
| --- | --- | --- |
| **一条命令（推荐，零弹窗）** | 解压后在文件夹里按住 Shift 右键 →「在此处打开 PowerShell 窗口」，执行 `Get-ChildItem -Recurse | Unblock-File` | 立刻清掉整个文件夹的标记；之后双击 exe 既不问也不弹 SmartScreen |
| 双击包里的 `Unblock-Files.cmd` | 包里自带 | 效果同上，但脚本自身第一次可能弹一次提示 |
| 单个文件 | 右键 exe → 属性 → 勾「解除锁定」→ 确定 | 只清这一个文件 |

另外，**启动器成功启动一次后会自动清掉整个文件夹的标记**（`launcher.log` 里有
`zone identifiers cleared: N`）——即使用户第一次点了「仍要运行」，以后也不会再弹。
若文件是通过 U 盘 / 局域网共享拷过去的，通常根本没有这个标记，什么都不会弹。

### 3. 首次使用注意什么

- **数据存在哪**：`%APPDATA%\IELTS Reading Mock\storage.json`（在资源管理器地址栏输入
  `%APPDATA%\IELTS Reading Mock` 就能打开）。这是**纯文本**，可以直接备份/拷到别的机器。
  目录由应用自己创建；若 `%APPDATA%` 被策略挡住，会退到 `%LOCALAPPDATA%\IELTS Reading Mock`
  （以 `startup.log` 里的 `userData=` 为准）。
- **运行时解压到哪**：`%TEMP%\IELTS-Reading-Mock\<版本>`（绿色，可随时删；删了下次启动会重新解压）。
- **换机器/重装**：把 `storage.json` 拷回同一位置，文章库、历史、作答、涂记全回来。
- **想清空**：应用内「设置 → 数据管理」；或者直接删掉这个文件夹（下次启动会重新生成）。
  注意：**删掉就没了**，没有云端。
- **AI 出题的 key 不落盘**：只在这个窗口的内存里，关掉窗口就清空；`storage.json` 里搜不到它。
- **同时只能开一个**：重复双击会把已经开着的窗口提到前面，不会启动第二个（避免两个进程抢同一个数据文件）。
- **快捷键**：`F12` / `Ctrl+Shift+I` 开发者工具，`Ctrl+R` 重新加载，`Alt` 显示菜单
  （`Help → Open data folder` 可以直接打开数据目录）。正常做题用不到。

### 4. 自己重新打包

```powershell
# 一次性：装 electron 运行时（体积大，第一次会下载 ~110 MB）
pnpm install

pnpm electron:build       # = pnpm build + electron-builder --dir + scripts/build-portable.ps1
                          #   -> release/IELTS-Reading-Mock-1.0.0-portable.exe（79.9 MB）
pnpm electron:check:exe   # 可选：用真实 exe 跑 31 项验收（会覆盖 screenshots/13..15）
```

`electron:build` 做三步：Vite 构建 → `electron-builder --dir` 得到 `release/win-unpacked/`
→ `scripts/build-portable.ps1` 把 `win-unpacked` 与 `scripts/desktop-launcher.cs` 编译出的
启动器一起打进一个 silent NSIS exe（需要 `makensis.exe`：electron-builder 会自动下载到它的缓存，
脚本也会去找 `%LOCALAPPDATA%\electron-builder\Cache`）。

本机打包时的五个环境坑（pnpm store / 符号链接 / NSIS mmap / GitHub 超时 / `%APPDATA%` 不可写），
具体报错与绕法在**第八节第 5 小节**，照抄那几行环境变量即可复现。

### 5. 桌面版的三处实现要点（维护者看）

| 主题 | 做法 | 为什么不那样做 |
| --- | --- | --- |
| 页面来源 | 自定义 `app://` 协议，把 `dist/` 当静态站点提供（`protocol.handle` + 手写 MIME） | `file://` 下 Chromium 会以 CORS 拒绝加载 ES module；`app://` 有稳定 origin，`dist/` 一行不用改 |
| 持久化 | preload 暴露同步 `storage` 桥 → 主进程写 `storage.json`；渲染进程在挂载前把 `window.localStorage` 换成同 API 的影子实现 | 直接改业务代码去调 IPC 会污染十几处 `usePersistentState`；换成影子存储后，**业务代码零改动**，浏览器里还照旧用 localStorage |
| AI 请求 | 渲染进程 `ipcRenderer.invoke` → 主进程 `net.fetch` 发请求，错误体原样回传，渲染进程仍用 `describeChatError()` 生成文案 | `fetch` 直连会因 `app://` 源被 CORS 拦；主进程 `net.fetch` 还能吃到系统代理与证书链，比 Node 的 `fetch` 更贴合桌面场景 |
| 启动 | 单文件 exe 先解压到 `%TEMP%`，再由 6 KB 的启动器拉起 Electron：正常启动等 8 秒窗口，没窗口就补 `--no-sandbox` 重试一次 | 沙箱初始化失败发生在任何应用代码之前（连 `--version` 都崩），只能靠外部启动器兜底；把开关写死进 exe 又会牺牲所有正常机器的沙箱 |

窗口本身：`1440×900`（按屏幕 92% 取，最小 1024×680）、`backgroundColor: #0b2545`（避免白闪）、
`ready-to-show` 才显示、`contextIsolation: true` / `nodeIntegration: false` / `sandbox: true`、
禁掉 `will-navigate` 与 `window.open`（外链走系统浏览器）、单实例锁。
数据目录在启动时 `mkdir` + 试写，`%APPDATA%` 不可写则退 `%LOCALAPPDATA%`，并把结论写进
`%TEMP%\ielts-reading-mock-startup.log`——「双击没反应」时先看这个文件。
---

## 十二、发布到 GitHub（给下载的人用）

仓库里已经准备好三样东西，发布时直接用：

| 文件 | 用途 |
| --- | --- |
| `release/IELTS-Reading-Mock-1.0.0-win-x64.zip` | Release 附件（推荐） |
| `release/SHA256SUMS.txt` | Release 附件，供别人核对下载完整性 |
| `RELEASE-NOTES.md` | 直接粘贴成 Release 正文：三步上手、为什么会有 SmartScreen、如何彻底避免、隐私说明 |

发布步骤：

1. 打 tag（如 `v1.0.0`）→ 新建 Release → 上传上面两个文件；
2. 正文粘贴 `RELEASE-NOTES.md`；
3. 需要自动构建就用 `.github/workflows/release.yml`：打 `v*` tag 时自动
   `pnpm install` → `pnpm electron:zip` → 生成 `SHA256SUMS.txt` → 挂到 Release
   （正文取 `RELEASE-NOTES.md`；手动 `workflow_dispatch` 只产出 artifact，不发布）。
4. `.gitignore` 已排除 `node_modules/`、`dist/`、`release/`、测试 profile 与日志，
   推 GitHub 不会把 260 MB 的运行时和本地产物带上去；`screenshots/` 保留（README 引用）。

**关于那一次系统提示**：未签名的 exe 从网上下载后，Windows 必然拦截一次
（SmartScreen 或 Internet 区域提示），这是系统策略，不买代码签名证书无法消除。
我们在不花钱的前提下做到的是：

- 只对启动器弹一次，包里其他文件不会触发；
- 启动器成功启动后会自动清掉整个文件夹的「来自网络」标记，之后不再弹；
- 解压改用 7-Zip / WinRAR，或解压后跑 `Unblock-Files.cmd`，可以连这一次都避免；
- Release 正文里写清楚「为什么可以放心点」+ SHA256 校验方法，降低别人的顾虑。

> 想做到陌生机器首次下载零提示，只有代码签名证书（OV 约 $200/年）或 Microsoft Store 两条路。
