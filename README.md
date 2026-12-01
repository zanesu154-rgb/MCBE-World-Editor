# 基岩地图文字索引

阶段 1：在浏览器里只读打开基岩存档或结构，列出玩家能看见的文字和坐标。文件不会上传，也不会被改写。

## 打开

用本地静态服务器打开 `index.html`（页面用普通脚本，不需要构建）：

```bash
python3 -m http.server 8000
```

然后在浏览器里打开 http://127.0.0.1:8000 ，拖入 `.mcworld`、`.mctemplate` 或 `.mcstructure`。

```bash
npm test
```

## 这一阶段会列出

- 告示牌正反面（含旧的 `Text`，以及已经写成 `rawtext` 的句子）
- 成书的书名和每一页，书与笔的页面；箱子、讲台、物品栏里的都算
- NPC 的名字、正文和按钮；按钮上的命令单独列出
- 命令方块、命令方块矿车里的命令
- 容器名、物品名和物品描述
- 结构里的方块实体和实体，同时给出结构内坐标和世界坐标
- 世界名
- `map_` 键只计数。没有用真实存档核对过标记文字的字段，所以不摘那些句子

## 这一阶段不做

- 不写回、不下载改过的存档、不生成翻译键
- 不画地图，不解码地表
- 不改命令的含义
- 不读 Java 版 Anvil，不提供三维

读 LevelDB 的顺序（`CURRENT`、`MANIFEST`、`.ldb`、再重放 `.log`）按 [tianji-turn-addon](https://github.com/zanesu154-rgb/tianji-turn-addon) 的 MIT 实现重新写过，见 `NOTICE.md`。
