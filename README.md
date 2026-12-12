# Codex Chats

[English](README.en.md) · [下载插件](https://github.com/lusunn111/agy-powertools-mods-codex-chats/releases/latest) · [反馈问题](https://github.com/lusunn111/agy-powertools-mods-codex-chats/issues)

在 **Antigravity** 里找到 Mac 上已有的 **Codex 对话**，查看它最后一次答复，或把下一条消息发回原对话。需要长期跟进的新事项，可以沿用工作目录，另开一个有独立标题和历史的 Codex 对话。

![从分区与项目、续聊到同目录新建的三个面板状态，使用模拟数据](docs/zh-CN.png)

## 安装

需要 macOS、支持 MCP Apps 的 Antigravity App、`agy`、Node.js 20+ 和已登录的本机 Codex。打开对话还需要能够处理 `codex://` 链接的桌面端。插件没有第三方运行时依赖。

从 GitHub 安装主分支，安装前请检查来源和权限。

```sh
agy plugin install https://github.com/lusunn111/agy-powertools-mods-codex-chats
```

也可以从 [Releases](https://github.com/lusunn111/agy-powertools-mods-codex-chats/releases/latest) 下载指定版本的插件 ZIP 和 `SHA256SUMS`。以下命令在同时存有两个文件的目录执行。

```sh
shasum -a 256 -c SHA256SUMS
unzip agy-powertools-mods-codex-chats-v0.4.0.zip
agy plugin validate --strict ./agy-powertools-mods-codex-chats
agy plugin install ./agy-powertools-mods-codex-chats
```

**打开面板**　从 Antigravity 的「概览 → 插件」或左侧「插件」打开 **Codex Chats**。如果入口还没有出现，先运行 `agy plugin list` 检查启用状态，再重新加载 Antigravity。CLI 只提供工具调用。

这是独立维护的 [Agy Powertools 社区伴生插件](https://github.com/WhiteBr1ck/agy-powertools/blob/main/docs/COMPANION_PLUGINS.md)。安装了 Powertools 时，在「设置 → 高级功能 → 插件的插件」刷新即可检查本地扩展。工具和面板由 Antigravity 加载，无需修改 Powertools 或启用子智能体后端。Powertools 的临时工作器、等待和唤醒机制照常运行。这里新建的对话独立保存在 Codex 中，完成时不会自动唤醒 Powertools。

## 用法

打开「分区与项目」后，点击分区右侧的「全部对话」可以同时查看直属对话和分区内项目的对话。点击文件夹仅查看该项目。空项目也会列出。「最近」按更新时间展示对话，输入关键词可在当前范围内搜索标题。

可以直接在 Antigravity 里说「用 Codex Chats 找标题含『地图』的本机对话，先列出候选，等我选」。也可以直接操作面板。

| 操作 | 结果 | MCP 工具 |
| --- | --- | --- |
| 查看侧边栏 | 列出本机分区与项目名称、ID 和项目所在分区 | `list_sidebar` |
| 查找 | 按标题关键词、分区或项目查找，每页最多 24 条 | `find_chats` |
| 在 Codex 打开 | 跳转到指定 ID 的本机对话 | `open_chat` |
| 读取最近回复 | 读取最近一轮成功完成的最终文字，最多 4,000 个字符。末轮失败时显示状态 | `last_reply` |
| 在原对话中继续 | 将消息追加到同一 ID 的空闲对话，保留已有上下文 | `send_to_chat` |
| 新建对话 | 填入已有目录的绝对路径、标题和首条消息。也可从原对话复用目录，独立开始 | `create_chat` |

**发送之前**　核对目录、标题和 ID 尾号，特别是有同名对话时。新标题最多 60 字，消息最多 600 字和 12 行，面板计数按 UTF-16 计算。手动发送仍有面板内预览。是否弹出额外的 Mac 确认框取决于权限模式。

**发送之后**　收到回合 ID 表示已提交。保持插件运行，稍后主动刷新最近回复。Codex 完成一轮回复后，它启动的外部作业仍可能在运行。关闭面板无法撤回已经提交的消息。

## 本机权限

点击面板顶部的模式名称，选择「严格」「协作」或「信任」。新安装且没有本机偏好时默认为**严格**。每次通过面板更改权限都需要一次独立的 Mac 确认，默认取消，55 秒后失效。

| 模式 | 读取最近回复 | 续聊 | 新建 |
| --- | --- | --- | --- |
| 严格 | 确认 | 确认 | 确认 |
| 协作 | 免确认 | 确认 | 确认 |
| 信任 | 免确认 | 免确认 | 免确认 |

- 进入项目或对话即可单独设置。已有对话依次采用对话、所属项目、本机默认模式。选择「继承」可移除单项设置。新建对话没有项目归属，始终采用本机默认模式，即使复用某个目录也一样。
- 本机默认信任会允许调用该插件的宿主和智能体在所有未单独限制的本机对话中读取回复和提交消息，还能在已有目录新建对话。工具调用可以直接提交，可能消耗额度、运行命令或更改文件。请仅在信任所有相关工作区时启用。Codex 和 Antigravity 自身的权限检查不受影响。
- 设置仅保存到本机的 `~/.gemini/antigravity/plugin_data/agy-powertools-mods-codex-chats/permissions.json`，包含模式和例外条目的 ID。文件缺失或无效时采用严格模式。更新插件会沿用设置。若要彻底撤销所有信任，可删除这一个偏好文件，重新打开面板即可看到严格模式。已提交的消息不会被撤回。

## 边界与故障处理

- 插件使用 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 的本机标准输入输出接口，查询当前账号可见的非归档交互会话。桌面端可能需要刷新。云端聊天、远程主机、完整置顶顺序和正在运行的回合接管不在支持范围。新建时复用目录不会自动绑定原项目。
- 如果原对话仍由另一进程持有写锁，界面即使显示空闲也可能拒绝续聊。请点「在 Codex 打开」手动继续。插件不会强制解锁、另建替代会话或自动重发。遇到超时或新建后首条消息失败，先到 Codex 核对。
- 优先使用 ChatGPT.app 内置 Codex，然后检查 Homebrew 与 PATH。两个应用应使用同一账号和同一 Codex 配置目录。分区来自 `threadSection/list`，项目名称来自实验性 [project/list 接口](https://github.com/openai/codex/blob/rust-v0.177.1/codex-rs/app-server-protocol/src/protocol/v2/project.rs)。分区和项目之间的对应关系依赖桌面端的偏好格式，更新后可能变化。遇到不兼容时，可切换到「最近」按标题查找。
- 这是适用于 macOS 的社区项目。已核对 Powertools 2.20.3 的本机发现机制和 agy 1.5.20 的安装流程。Codex 0.177.1、0.177.3 通过隔离的真实 App Server 测试，模型由本地回环服务模拟。双语界面在模拟宿主中验证。系统确认、窗口切换和真实模型执行仍取决于桌面环境。

## 数据和权限

- 本插件注册一个 stdio MCP 服务和一个 [MCP Apps 面板](https://antigravity.google/docs/mcp-apps/)。插件自身无外部请求、网络监听、后台常驻服务、Hook、额外数据库或遥测。仅保存上文说明的本机权限设置。运行时读取自己的文件，检查本机 Codex 程序和用户选定的目录。Codex 自行访问其配置、登录状态、历史记录和工作区。插件不直接读写聊天数据库、密钥串、Powertools 设置或应用程序包。
- 为了显示桌面端的项目归属，插件通过系统 SQLite 工具以只读模式查询 `$CODEX_HOME/.codex-global-state.sqlite`（默认目录为 `~/.codex`）中的固定偏好键，仅用于定位当前侧边栏、读取分区排列、项目 ID 映射、顺序和对话归属。只有与本地 App Server 结果匹配的条目会显示。设置不可用或多个账号的布局无法区分时，跳过相应分区映射。插件不会根据目录名猜测归属。
- 全局启用后，Antigravity 可在各工作区调用侧边栏查询和搜索。这些操作无需附加的 Mac 确认，可返回本机项目名、对话标题、分区、目录末级名、更新时间及 ID。完整目录通过工具结果的 `_meta` 提供给宿主用于同目录新建。新建请求和结果也含完整路径。请把宿主视为能够看到这些数据的应用。
- 标题、消息、路径和获准读取的答复可能进入宿主记录或模型上下文。Codex 和 Antigravity 可能访问各自配置的模型服务与工具，域名由用户配置决定。发送会使用本机 Codex 的权限与额度，可能执行命令、修改文件或访问网络。插件拒绝需额外交互批准的工具请求。只在可信工作区和可信宿主使用。
- 反馈问题前请移除真实对话内容、路径、ID 和凭据。请勿公开粘贴原始日志。

## 卸载与开发

```sh
agy plugin uninstall agy-powertools-mods-codex-chats
```

请先等已提交的回合结束。卸载移除 `~/.gemini/config/plugins/agy-powertools-mods-codex-chats/` 下的插件，保留 Codex 对话、Antigravity 历史和 Powertools。如需清除保留的授权，请一并移除上文的权限文件。更新时可直接对新版本运行安装命令。

```sh
node --test tests/*.test.mjs
node tests/integration.mjs
agy plugin validate --strict .
```

集成测试需要本机 Codex CLI，使用临时 HOME、合成会话、模拟确认和本机回环服务。用 `--codex /absolute/path/to/codex` 指定 CLI。若已安装 Playwright 与 Chromium，可用 `node tests/panel.cjs` 检查中文、英文、深浅色、窄屏、草稿和重复提交。测试截图中只有虚构数据。

[MIT License](LICENSE) · [Antigravity 插件文档](https://antigravity.google/docs/plugins/) · [Codex 深链](https://learn.chatgpt.com/docs/reference/commands#chats)
