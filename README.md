# 雅思阅读机考模拟练习工具

> 把英文文章丢进去，用**接近真实雅思机考**的界面做题，交卷自动判分、记录成绩。
> 题目可以自己粘贴导入，也可以让 AI 按文章自动出题。

**Windows 10/11 桌面版，解压即用**：不用装 Node、不用命令行、不联网也能做题（只有 AI 出题时联网）。

![主界面](screenshots/01-main-menu.png)

---

## 下载

到 [Releases](https://github.com/mengxiao1234/ielts-reading-mock/releases/latest) 页面下载：

| 文件 | 用哪个 |
| --- | --- |
| **`IELTS-Reading-Mock-1.0.0-win-x64.zip`** | 首选。解压一次就能用 |
| `SHA256SUMS.txt` | 想核对文件是否完整 / 是否被改过 |

> 想要「单文件 exe」可以自己打包：`pnpm electron:build`（产物在 `release/`）。

> 只支持 Windows 10/11 x64。Mac / Linux 用户可以克隆源码自行打包（见文末）。

## 第一次打开（3 步）

1. **解压** zip 到一个文件夹（推荐用 **7-Zip / WinRAR** 解压，这样不会有下面那个提示）。
2. 进文件夹，**双击 `IELTS Reading Mock.exe`**。
3. 如果 Windows 弹「Windows 已保护你的电脑」：点 **更多信息 → 仍要运行**。

> **这个提示是正常的。** 所有从网上下载的、没有买代码签名证书的程序，Windows 都会拦一次，
> 不代表有病毒。本项目全部源码公开，你可以自己审查、自己构建；
> 也可以核对 `SHA256SUMS.txt`，确认下载的是这里发布的那份。
> 用 7-Zip 解压、或解压后运行包里的 `Unblock-Files.cmd`，可以完全不出现这个提示。

## 三分钟上手

1. 主界面点 **START** —— 自带一篇示例文章，不用准备任何东西。
2. **准备页**：改限时、勾要练的题型（0 个勾选 = 全部），点 **Begin Test**。
3. **做题**：
   - 左边读文章，选中文字可以用**高亮 / 下划线 / 记笔记**；
   - 右边作答，底部题号条能看已答 / 已标记 / 待审阅；
   - 右上角倒计时，可以暂停。
4. **交卷**：点 **Submit**（会提示还有几题没答）→ 结算页看总分、正确率、用时、按题型得分、
   逐题对错和解析。成绩自动记进「历史」。
5. **用自己的文章**：主界面 **Import article** 粘贴正文 → 然后在准备页
   **Import questions** 粘贴题目 JSON，或 **Generate questions** 让 AI 出题。

![机考界面](screenshots/03-exam-interface.png)

![结算页](screenshots/12-result.png)

## 它有什么

- **像真的机考**：左右分栏、段落 A–H 自动编号、倒计时、题号导航、Mark / Review、Submit。
- **文章库**：多篇文章、导入正文、按文章分别保存进度。
- **题目**：List of Headings / 选择 / 判断 / 填空；可以粘贴 JSON 导入，也可以 AI 生成。
- **AI 出题**：按「每种题型出几道」生成，结构校验 + 数量校验，不合格自动重试；
  预览默认折叠答案，先自己核对再保存。任何 OpenAI 兼容接口都行（默认 DeepSeek）。
- **判分与报告**：交卷自动判分，按题型统计，提供定位句和解析。
- **数据本地保存**：关掉再打开，作答、涂记、文章库、历史都还在。

## 数据存在哪

- 全部数据在 **`%APPDATA%\IELTS Reading Mock\storage.json`**（一个纯文本文件）。
- **备份 / 换电脑**：复制这个文件即可。
- **恢复出厂**：删掉这个文件夹（或应用内 设置 → 数据管理）。
- **API key 不保存**：只在你打开的那个窗口里，关掉窗口就没了。

## 常见问题

**双击后没反应？**
先看解压目录里的 `launcher.log`；如果那里什么都没有，多半是安全软件拦了解压或启动。
换用 zip 版 + 7-Zip 解压，或把整个文件夹加进杀毒软件白名单。

**会被杀毒软件报毒吗？**
未签名的 exe 偶尔会被误报。源码与构建脚本都在仓库里，可以自己构建一份。

**必须联网吗？**
不需要。只有点 **Generate questions** 时才会访问你填的那个 AI 接口。

**AI 出题要花钱吗？**
用你自己的 API key（DeepSeek / OpenAI / 本地 Ollama 都行），费用按各自平台计。

**判分准吗？**
选择题精确匹配；填空题忽略大小写和多余空格。AI 生成的题目质量取决于所用模型，
建议生成后在预览页先核对，或用正式出版的题目手动导入。

**能商用 / 二次修改吗？**
可以，MIT 许可。注意 IELTS 是相关机构的商标，本项目与官方无关，只是一个练习工具。

## 从源码运行 / 自己打包

需要 Node.js 18+ 和 pnpm：

```bash
git clone https://github.com/mengxiao1234/ielts-reading-mock.git
cd ielts-reading-mock
pnpm install

pnpm dev            # 浏览器里开发（热更新）
pnpm electron:zip   # 打包出解压即用的 Windows zip（产物在 release/）
```

更细的设计取舍、测试方法、打包踩坑记录在 **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**。

## 目录结构

```
electron/      桌面版外壳（窗口、本地存储、AI 请求转发）
src/           界面与业务逻辑（React + TypeScript）
scripts/       测试与打包脚本（无测试框架依赖）
screenshots/   界面截图
docs/          开发说明
```

## 许可

[MIT](LICENSE)
