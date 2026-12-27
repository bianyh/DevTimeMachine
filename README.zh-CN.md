<div align="center">
  <a href="https://bianyh.github.io/DevTimeMachine/?lang=zh"><img width="56" height="56" src="assets/icon.svg" alt=""></a>
  <h1>DevTimeMachine</h1>
  <p><strong>回放编程会话，找到失败测试和修复它的修改，导出可以复盘的片段。</strong></p>
  <p><a href="https://bianyh.github.io/DevTimeMachine/?lang=zh"><strong>▶ 直接体验</strong></a>　·　<a href="https://github.com/bianyh/DevTimeMachine/archive/refs/heads/main.zip">下载源码</a>　·　<a href="https://bianyh.github.io/AgentTown/gallery/?lang=zh">项目馆</a>　·　<a href="README.md">English</a></p>
  <a href="https://bianyh.github.io/DevTimeMachine/?lang=zh"><img src="demo.gif" width="100%" alt="DevTimeMachine · 使用示例数据的实际运行画面"></a>
</div>

## 一分钟复盘

[打开播放器](https://bianyh.github.io/DevTimeMachine/?lang=zh)，按 **E** 定位失败测试，点击 **转到 Shell** 找到命令，用 **→** 查看后续修复。时间轴颜色对应事件类型，高度表示文本长度，底部的短线标出收藏。

| 目标 | 方法 |
| --- | --- |
| 回放自己的日志 | 拖入一份不超过 32 MB 的 Codex CLI 或 Claude Code JSONL 日志，无需上传或登录。 |
| 查找高消耗轮次 | 在 **费率** 中输入每百万 Token 的单价。**轮次** 从用户提问开始分组。 |
| 审查文件 | 在 **文件** 中筛选已记录的路径。结构化 Edit 记录显示逐行差异。 |
| 编写复盘 | 按 **B** 收藏，设置起点与终点后导出 Markdown 或 JSONL。 |
| 继续开发 | 选择交接文档，内容截止到当前事件或所选范围终点，以较早者为准。 |

**空格** 播放或暂停，**← / →** 单步移动，**E / Shift + E** 跳转错误，**/** 搜索。筛选只影响索引。按时间回放将间隔限制为 0.25–5 秒。

## 用主动快照恢复真实文件

日志通常只包含局部改动。修改前，在自己的工作目录运行仓库附带的工具，指定要保留的 UTF-8 文件。

```sh
node /path/to/DevTimeMachine/tools/checkpoint.cjs save before.dtm src/main.js README.md
# 修改后再保存一份
node /path/to/DevTimeMachine/tools/checkpoint.cjs save after.dtm src/main.js README.md
node /path/to/DevTimeMachine/tools/checkpoint.cjs restore before.dtm recovered-copy
```

在 **快照** 中选择两个 `.dtm` 文件，就能比较相邻版本，跳转到时间最接近的事件，或下载文件文本。恢复要求目标目录尚不存在，原工作区保持不变。每份快照最多 100 个可见文件，总计 2 MB，拒绝符号链接、隐藏路径和常见私密文件类型。

> [!IMPORTANT]
> 快照包含**明文源码**。请勿提交到版本库。播放器不会执行日志命令。恢复只针对所选文件，无法还原运行环境、账号或助手状态。

## 第 13 条事件发生时，代码是什么样？

[直接打开修改时间线](https://bianyh.github.io/DevTimeMachine/?lang=zh&tour=edit)，把滑块从 **12** 移到 **13**。第 12 条还是调用请求，直到第 13 条出现对应的成功回执，预览才会变化。点击修改记录可查看原始调用。

使用自己的数据时，先打开**原始 JSONL 会话**。在 **快照** 中载入修改前的快照，选择 **回放修改**，选中文件并拖动滑块。如果日志记录的是绝对路径，填入当时的项目根目录即可。该目录只用于字符串匹配。

```sh
# 预览播放器第 13 条事件之前及当时已确认的修改
node tools/rebuild.cjs before.dtm session.jsonl src/main.js --to 13
# 保存最后的候选版本，再还原到新目录中查看
node tools/rebuild.cjs before.dtm session.jsonl src/main.js --root /work/project --out review.dtm
node tools/checkpoint.cjs restore review.dtm review-folder
```

候选快照仅含一个未经脱敏的文件。支持上下文精确匹配的 Codex `Update File` 补丁和 Claude Code 的 `Edit`、`MultiEdit`、`Write`，要求有匹配且可识别的成功回执。失败和等待中的操作会跳过。多处匹配、编辑内容截断、补丁换行符混用、时间冲突或回执无法确认时会停止推算。

日志只记录一部分变化。手动修改、终端命令、被跳过的记录、改名、新建及删除都无法完整还原。候选版本可能和当时磁盘上的文件不同，请使用前核对差异。需要精确恢复时请直接选用当时保存的快照。

## 如何理解统计数据

解析器按 ID 配对调用与结果，支持 Codex 累计用量和 Claude 消息用量。缓存读写、普通输入和输出分别计费。费率统一应用于整份日志，缺失用量、混合模型和日志截断均会影响估算。

未知行和单独的推理块会跳过。每个事件正文最多保留 96,000 个字符，详情最多展示 1,800 行。导出的标准化 JSONL 可以在这里或 [AgentTown](https://github.com/bianyh/AgentTown) 重新播放。自动脱敏仅覆盖部分常见标识、主目录路径和赋值内容，分享前务必检查全文。收藏与费率只在当前页面生效。

## 本地运行

解压 ZIP 后在项目目录中运行内置启动器，需要 Node.js 22 或更新版本。它只在本机回环地址提供应用文件，无需安装 npm 依赖。 也可以运行 `node tools/portable.cjs` 生成独立的 `DevTimeMachine.html`，双击即可使用。内置演示和本地导入支持离线运行。

```sh
node tools/serve.cjs
```

访问 [127.0.0.1:8085](http://127.0.0.1:8085/?lang=zh). 按 **?** 查看帮助，顶部可以切换中英文。

## 测试与贡献

测试需要 Node.js 22 或更新版本。浏览器测试使用 Playwright Core，默认选择 Chromium。可设置 `BROWSER=firefox` 或 `BROWSER=webkit` 选择其他内核，用 `BROWSER_PATH` 指向对应的 Playwright 浏览器。

```sh
node --test tests/*.test.cjs
npm install --no-save --package-lock=false playwright-core
CHROME=/path/to/chromium node tests/browser.cjs
```

欢迎提交可复现的问题。请提供虚构的最小示例、浏览器版本和预期行为，避免将真实私密文件上传到 Issue 或 PR。

## 许可证

[MIT](LICENSE) · 通过 Fontsource 获取的本地字体 · [jetbrains-mono](assets/jetbrains-mono-LICENSE.txt) · [manrope](assets/manrope-LICENSE.txt)
