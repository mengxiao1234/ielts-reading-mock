# IELTS Reading Mock 1.0.0

雅思阅读机考模拟练习工具（Windows 10/11 x64，绿色免安装）。
纯本地运行：不需要 Node.js、不需要安装、不联网也能用（只有「AI 出题」会访问你自己填的接口）。

## 下载哪个

| 文件 | 适合谁 |
| --- | --- |
| **`IELTS-Reading-Mock-1.0.0-win-x64.zip`（推荐）** | 所有人。解压一次，双击 `IELTS Reading Mock.exe` |
| `IELTS-Reading-Mock-1.0.0-portable.exe` | 想只要一个文件时用；首次启动会先自解压（较慢） |
| `SHA256SUMS.txt` | 想核对下载是否完整/是否被篡改时用 |

## 三步开始

1. **解压** zip（建议用 7-Zip / WinRAR 解压，见下面的「避免提示」）。
2. 进 `IELTS-Reading-Mock-1.0.0\` 文件夹，**双击 `IELTS Reading Mock.exe`**。
3. 如果 Windows 弹出提示，按下面处理一次即可；之后不再出现。

做过的题、文章库、历史成绩都在 `%APPDATA%\IELTS Reading Mock\storage.json`，
删掉这个文件夹就恢复出厂状态（记得先备份该文件即可迁移）。

## 关于「Windows 已保护你的电脑」/「打开这些文件可能会对你的计算机有害」

这是 Windows 对**所有从网上下载的未签名程序**的统一拦截，不是本程序特有，也不代表检测到了病毒：

- 点 **「更多信息」→「仍要运行」**（SmartScreen）；
- 或点 **「确定」**（Internet 区域提示）。

为什么可以放心点：

- 全部源码就在这个仓库里，可自行审阅、自行构建（`pnpm electron:build`）；
- 程序不装服务、不改注册表、不联外网做统计；唯一的网络请求是你在「Generate questions」里
  自己填的 API 地址（key 只在该窗口内存里，不落盘）；
- 数据只写入 `%APPDATA%\IELTS Reading Mock\`；
- 可用 `SHA256SUMS.txt` 核对文件哈希，确认真是这里发布的那份：

```powershell
Get-FileHash .\IELTS-Reading-Mock-1.0.0-win-x64.zip -Algorithm SHA256
# 与 SHA256SUMS.txt 中对应行比对
```

## 完全避免这两类提示（可选，一次性）

| 做法 | 说明 |
| --- | --- |
| 用 **7-Zip / WinRAR** 解压 | 不会把「来自网络」标记带到解压出来的文件，双击直接运行 |
| 解压后运行 `Unblock-Files.cmd` | 清掉整个文件夹的标记（脚本自身第一次可能提示一次） |
| PowerShell 一行 | 在解压目录执行 `Get-ChildItem -Recurse \| Unblock-File` |
| 单个文件 | 右键 exe → 属性 → 勾「解除锁定」→ 确定 |

启动器在成功启动一次后也会自动清掉整个文件夹的标记（`launcher.log` 里有
`zone identifiers cleared: N`），所以即使用户第一次点了「仍要运行」，以后也不会再弹。

> 想做到**陌生机器首次下载也零提示**，只有两条路：代码签名证书，或上架 Microsoft Store。
> 本仓库是个人工具，未购买证书，因此保留这一次系统提示。

## 系统要求

- Windows 10 / 11，x64；
- 约 300 MB 磁盘（解压后），运行时内存约 200–300 MB；
- 不需要安装 .NET/Node/Python 等任何运行时。

## 已知限制

- 未签名 → 首次运行会有一次系统提示（见上）。
- 单文件 `portable.exe` 首次启动需要自解压，慢于 zip 版；个别安全策略较严的机器可能拦截自解压，
  此时请改用 zip 版。
- AI 出题需要你自己准备一个 OpenAI 兼容接口（默认 DeepSeek）和 API key。
