# Obsidian GetNotes Sync

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A51.4.0-7c3aed.svg)](https://obsidian.md)
[![Release](https://img.shields.io/github/v/release/red0orange/obsidian-getnotes?include_prereleases&sort=semver)](https://github.com/red0orange/obsidian-getnotes/releases)

一个轻量的 Obsidian 插件，把 [GetNotes](https://getnotes.ai)（闪念笔记）中的笔记单向同步到你的 Obsidian 库。

A minimalist Obsidian plugin that pulls notes from [GetNotes](https://getnotes.ai) (闪念笔记) into your vault.

## Screenshots

| 设置面板 | 同步后的笔记 |
|:---:|:---:|
| ![Settings](assets/settings.png) | ![Synced note](assets/synced-note.png) |

## Features

- 单向拉取（GetNotes → Obsidian），不会修改 GetNotes 上的数据
- 增量同步（新增笔记）+ 全量刷新（含已有笔记的更新）
- 每条笔记一个 Markdown 文件，frontmatter 含 id / tags / 时间戳 / 来源 URL
- 支持三种 note_type：`plain_text` / `link`（附 AI 解析 excerpt）/ `img_text`（直接引用 OSS URL）
- 本地编辑保护：你在 Obsidian 里改过的文件不会被覆盖
- 幂等：内容未变时不 bump 文件 mtime，对 obsidian-git 等插件友好
- 可选定时自动同步

## Install

目前未上架社区插件市场，需手动安装：

```bash
git clone https://github.com/red0orange/obsidian-getnotes.git
cd obsidian-getnotes
npm install
npm run build
```

把整个文件夹放进（或 symlink 到）你 vault 的 `.obsidian/plugins/obsidian-getnotes/`，然后在 Obsidian 的 `Settings → Community plugins` 里启用。

推荐开发时用 symlink：

```bash
ln -s "$(pwd)" /path/to/your/vault/.obsidian/plugins/obsidian-getnotes
```

## Configure

启用插件后，打开 `Settings → GetNotes Sync`：

| 字段 | 说明 |
|---|---|
| Client ID | 发送在 `X-Client-ID` 请求头，默认 `getnote-cli` |
| API Key | 在 GetNotes 账户中生成的 `gk_live_...` 密钥 |
| Target folder | 同步目标文件夹，默认 `3-Resources/GetNotes` |
| Auto-sync interval | 0 = 关闭；>0 时按分钟定时触发增量同步 |

API Key 的申请请参考 [GetNotes Open API 文档](https://getnotes.ai)。

## Usage

- **Ribbon 图标** 或 `GetNotes: Sync now` 命令 — 增量同步（只拉取新笔记）
- `GetNotes: Full resync` 命令 — 全量遍历，按 `updated_at` 比对本地 `modified`，把远端更新同步过来

距离上次全量超过 24 小时时，下一次同步会自动升级为 full resync。

## File format

同步得到的文件名形如 `{YYYY-MM-DD} {title}__{id}.md`（日期取自笔记的 `created_at`，方便按日期排序），文件内容：

```markdown
---
id: "1907115629334550000"
source: getnotes
note_type: link
url: https://example.com/article
created: 2026-04-20T11:22:33+08:00
modified: 2026-04-21T09:15:00+08:00
synced_at: 2026-04-21T09:15:05+08:00
tags: [灵感, AI]
---
> [!NOTE] https://example.com/article
> 这是 GetNotes AI 自动解析出来的摘要

笔记正文内容
```

说明：
- `id` 是 GetNotes 笔记的唯一主键，同步通过它识别文件
- `modified` = 远端 `updated_at`，用于判断远端是否有更新
- `synced_at` = 本地写入时间，用于判断你是否在本地改过文件
- `__{id}` 后缀是同步锚点——**重命名文件去掉这个后缀，它就会被视为"你的私人文件"，后续同步不再触碰它**

## Local edit protection

当插件要覆盖一个已存在的文件时，会检查：

1. 如果 `file.mtime > synced_at + 2s`（你本地编辑过），**跳过覆盖**，状态栏显示 `N skipped (local edits)`
2. 否则比较 `remote.updated_at > local.modified`，远端更新则重写整个文件
3. 相同内容不写入磁盘（避免破坏 mtime）

如果你希望把某个文件彻底"私有化"，重命名去掉 `__{id}` 后缀即可。

## Development

```bash
npm run dev      # esbuild watch mode
npm run build    # production build
```

构建输出是根目录的 `main.js`，Obsidian 通过 symlink 或直接拷贝读取。

项目结构：

```
src/
├── main.ts        # 插件入口
├── api.ts         # GetNotes API 客户端
├── sync.ts        # 同步编排
├── formatter.ts   # Note → markdown 纯函数
└── settings.ts    # 设置界面
```

## Known limitations / Not in scope

- 反向同步（Obsidian → GetNotes）尚未支持
- 不检测 GetNotes 端已删除的笔记（本地保留为 orphan）
- 图片仅以 OSS URL 方式引用，不下载到 vault
- 知识库（Knowledge Base）同步、语义检索未实现

## Credits

API 形态与 auth/backoff 逻辑参考了官方 [getnote-cli](https://github.com/iswalle/getnote-cli)。

## License

MIT
