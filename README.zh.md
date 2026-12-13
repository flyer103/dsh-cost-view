# dsh-cost-view

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web GUI 加一个
**成本**页签：把当前会话的四个 token 桶乘上一张你自己维护的价目表，再用同一份 token 换别的
价目表重算一遍——「哪个模型便宜」于是变成一次减法，而不是一场争论。账单下面再答一个更尖的
问题：**这笔钱里哪一部分买了空气？**——缓存浪费按「TTL 过期」与「前缀变化」拆开、最贵的
五次未命中、以及背后的 harness 画像。

[English](README.md) | 中文

[![CI](https://github.com/flyer103/dsh-cost-view/actions/workflows/test.yml/badge.svg)](https://github.com/flyer103/dsh-cost-view/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/flyer103/dsh-cost-view)](https://github.com/flyer103/dsh-cost-view/releases)
[![npm](https://img.shields.io/npm/v/@flyer103/dsh-cost-view)](https://www.npmjs.com/package/@flyer103/dsh-cost-view)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## 快速开始

```bash
# npm（推荐）
dsh plugin --profile desktop add @flyer103/dsh-cost-view

# GitHub：默认分支，或固定到 tag
dsh plugin --profile desktop add github:flyer103/dsh-cost-view
dsh plugin --profile desktop add github:flyer103/dsh-cost-view#v0.4.0

# 本地路径（记录为 link: 依赖）
cd /path/to/dsh-cost-view
dsh plugin --profile desktop add "$(pwd)"

# 用 npm pack 打出的 tarball
dsh plugin --profile desktop add /absolute/path/flyer103-dsh-cost-view-0.4.0.tgz
```

`--profile` 用你实际运行的那个：Desktop 应用用 `desktop`，自己起的 web 进程用 `web` 或你的
profile 名。装进 `desktop` 时建议先退出 Desktop 应用（CLI 会等 profile 写锁），装完再打开；
无论如何都要重启才生效。`add` 会自动把包追加进 profile 的 `dsh.profile.bundles`，**不需要**
手工编辑 profile 的 `cordis.patch.yml`；重复执行是安全的。

也可以从本地仓库跑安装脚本：

```bash
node scripts/install.mjs --profile desktop            # 幂等；不会重启 DSH
node scripts/install.mjs --profile desktop --dry-run  # 只打印计划
```

然后**重启 DSH**，打开任意会话，在视图页签里选 **成本**（紧跟「统计」之后）。

## 它做什么

- **给 DSH 已经算好的四个桶定价**——未命中输入、命中输入、缓存写入、输出——价目表在你手里
  （`prices.json`）。不重算一遍账，也不产生第二套口径：token 那一列就是「统计」页签的同一份。
- **四张卡 + 环形图**：总成本、每步成本、每轮成本、prompt 缓存命中率；环形图把同一组四桶按比例画出来，先看形状，再看数字。
- **分桶表**：每个桶的 token、单价、金额和占比条——一眼看出账单是被「重读历史」还是被
  「输出」撑起来的。
- **同用量对照**：把这一份真实 token 依次乘上表里每一家的单价，最便宜的一行标为基准，其余
  显示 `N.N×`。工作量固定，只变价目。
- **拐点提示**：每一行还会给出「命中率高到多少时，这一家才会反超基准」——它说的不是今天贵多少，
  而是你需要多好的缓存才轮得到它。
- **价目表**：每个模型 × 档位一行，列出单价与命中折扣，上面每个 `N.N×` 都有可见的分母；
  当前生效的那一行会高亮。 **有效输入**一列把未命中价与命中价按本会话的命中率混合，是账单真正付出的每百万
  prompt token 单价。
- **高峰档自动判定**：DeepSeek 的闲置时段（周一至周五 09:00–12:00、14:00–18:00 之外，
  Asia/Shanghai）自动命中，也可以手动钉死某一档。
- **缓存写入分档**：Kimi 的 5m / 1h 写入价只影响「缓存写入」这一行，看长 TTL 值不值，不用
  重跑任何东西。
- **反事实实验台**：拿同一段轨迹，换一张价目表、换一个缓存寿命、或加一个上下文上限，
  直接给出相对实测账单的 ¥ 差值。
- **记分卡**：把工作量归一化成可比的几个数（每一步多少钱、每一轮多少钱、每轮多少步、
  每步上下文、未命中集中度、前缀中断频率），并给出「每完成一个任务多少钱」的网格
  （4 / 8 / 16 轮 × 100% / 90% / 75% 成功率），换 harness 对比时不用再争总量。
- **报告导出**：一个 Markdown 文件，含账单、浪费、间隔账本、反事实场景与记分卡。
- **改价不用重新构建**：`prices.json` 由 host 侧实时读取，改完点一下「刷新」。

### 洞察卡

下面这些卡读会话日志（走 `GET /cost-view/api/ledger`），只对日志能证明的东西计价。日志不在
本机时，这一块会明说，账单不受影响。

- **缓存浪费**：本可以被命中、却按未命中重发的 prompt token 折成钱。某一步的「新增内容」是它
  的 prompt 减去上一步的 prompt 与输出；超出这部分的未命中才算浪费。按原因拆两半：**TTL
  过期**（停顿超过了缓存寿命）与**前缀变化**（间隔很短仍然未命中——工具 schema、cwd、时间戳、
  历史被改、压缩重写）。
- **间隔账本**：每一次「上一步结束 → 这一步开始」的间隔，按 `< 30 秒`、`30 秒–5 分`、
  `5–30 分`、`> 30 分` 四桶统计，并给出该桶重建的 token 与金额（不分原因）。命中率 99% 的
  会话，浪费也可能几乎全落在「不到 30 秒」这一桶——那是前缀在变，不是人在发呆；这张表就是
  用来区分两者的。上面的 TTL 下拉（5 分钟 / 15 分钟 / 1 小时 / 不过期）只重新划分「停顿 vs
  前缀变化」并重算汇总行。
- **混合模型**：会话中途换过模型时，按每一步当时的模型分别计价，给出逐跳总额、按当前单表的
  总额与差额；不在价目表里的模型会标「未入表」，不会被静默丢弃。
- **最贵的几次未命中**：浪费金额最大的五个步骤，带轮次、步号、时钟时间、之前的间隔、未命中
  token 与原因标签。要动手改的时候，看这张表，不看去敏的百分比。
- **效率画像**：首步 prompt 规模 `F`、每步增长中位数 `g`、上下文指数 `α`、工具 schema 字节数、
  每步工具结果字符数、每步工具调用与重试次数、压缩次数与被折叠的 token。这是账单背后的
  harness 指纹。
- **反事实实验台**：`实测` 一列是 provider 自己报的账；`场景` 一列是把同一份 ledger 重新
  计价后的结果，三个杠杆互相独立：换价目表（精确）、换缓存寿命（只改动跨过两个寿命之间的
  那些间隔）、加上下文上限（把每一步的 prompt 截到 N token——这是**计费下限**，不是行为
  预测：真的加上限会改变 agent 下一步做什么）。Δ 一列回答的就是「如果当时……会花多少」。
- **记分卡**：把 workload 的形状归一化，好让两个 harness 可比：$/步、$/轮、每轮步数、
  每步上下文、每步增长、未命中集中度（最贵的 5% 步承载了多大比例的未命中）、每 100 步的
  前缀中断次数、停顿在浪费中的占比、输出在账单中的占比，以及「每完成一个任务多少钱」的
  网格（`每轮成本 × 轮数 ÷ 成功率`）。成功率是输入，不是假设：失败重试已经含在成功率里。

## 档位

档位是**计费时段**，不是模型能力档，也不是缓存 TTL。

| 显示名 | 含义 | 谁有 |
|---|---|---|
| Off-peak（空闲） | 非高峰时段的单价 | DeepSeek-Flash、DeepSeek-V4-Pro |
| Peak（高峰） | 高峰时段单价，正好是空闲的 2 倍 | 同上 |
| Standard（标准） | 全天一套价，不分时段 | Kimi-K3.1-Pro、Kimi-K3 |

高峰时段为周一至周五 09:00–12:00、14:00–18:00（Asia/Shanghai）；周末与其余时间算空闲。
法定节假日没有建模，节假日会被按高峰计价（偏高）。工具栏的「自动」按当前时间解析档位；
手动选一档就是把它钉死，用来做假设。显示名来自 `prices.json` 的 `tiers[].label`，改表即可
改名；缺 label 时回退到档位 id（`offpeak` / `peak` / `standard`）。

## 它不做什么

- **没有逐轮拆分账单**：金额卡都是整个会话的，DSH 的 projection 本身没有按轮分组的账。
  洞察卡另读会话日志里的逐步时间戳，来源不同，界面上也标明了。
- **金额卡不处理混用模型**：四张卡仍按当前选中的价目表统一定价；混用模型另有一张「混合模型」卡，
  按日志逐步计价，属于洞察而非另一份账单。
- **不算订阅制**：按配额窗口计费的套餐没有「每 token 多少钱」这个概念。
- **没有预算门限、没有保活、没有 TTL 自动选档**：这些都会改变「发出去什么」，必须落在
  provider 中间件里，插件够不到。插件能做的——给轨迹定价、归因浪费、回放一个反事实 TTL——
  都在洞察卡里。详见 [docs/DESIGN.md](docs/DESIGN.md)。

## 改价目

`prices.json` 是仓库里唯一的价目表。加一个模型、加一档、改一个数字、把 `version` 往上
推；页签上会显示版本 chip 和来源行，表陈旧了一眼就能看出来。文件写坏了不会显示成 ¥0，而是
一张带校验信息的错误卡。

```jsonc
{
  "version": "2026-12-05",
  "defaultModel": "deepseek-flash",
  "models": [
    {
      "id": "deepseek-flash",
      "label": { "zh": "DeepSeek-Flash", "en": "DeepSeek-Flash" },
      "peak": {
        "timezone": "Asia/Shanghai",
        "weekdaysOnly": true,
        "windows": [["09:00", "12:00"], ["14:00", "18:00"]]
      },
      "cache": { "ttlMinutes": 60 },
      "tiers": [
        { "id": "offpeak", "prices": { "input": 1, "cacheRead": 0.02, "cacheWrite": 1, "output": 4 } },
        { "id": "peak",    "prices": { "input": 2, "cacheRead": 0.04, "cacheWrite": 2, "output": 8 } }
      ]
    },
    {
      "id": "kimi-k3.1-pro",
      "tiers": [
        { "id": "standard", "prices": { "input": 13, "cacheRead": 1.3, "cacheWrite": 13, "output": 68 } }
      ],
      "writeTiers": [
        { "id": "5m", "cacheWrite": 13, "ttlMinutes": 5 },
        { "id": "1h", "cacheWrite": 26, "ttlMinutes": 60 }
      ]
    }
  ]
}
```

`cache.ttlMinutes` 是这个模型 prompt 缓存能活多久（DeepSeek 官方没有 TTL 旋钮、几小时后自动
清空，这里保守按 60 分钟建模）；`writeTiers[].ttlMinutes` 是某一档写入价买到的寿命。两者都可
省略：洞察卡优先取模型值，其次取当前写入档，最后回退到 1 小时。

## 方法与本篇理论

这里没有第二套记账：四个桶是 DSH 自己算的，价目表是唯一输入，每个派生数字都在
[docs/CONTRACT.md](docs/CONTRACT.md#insight-arithmetic) 里有公式（`avoidable rebuild` = 本该由活缓存承接的未命中；`regret` = 这些 token 相对命中价的溢价；`ceiling` = 全命中时的账单；TTL 变化只移动落在两个寿命之间的停顿，因此不预测行为）。

这些公式背后的「为什么」——命中率为什么是二阶指标、账单为什么随步数而不是轮数增长、5 分钟 TTL 对一次编码会话意味着什么、两个 harness 怎么比才不用吵架——写在《Agent 的 token 账单》：
[理论篇（飞书）](https://my.feishu.cn/wiki/RDdawoysHiHajPk6EESc1Dvunad)。
其中 §4.5 就用一个真实会话、开着这个页签逐项对账，文档与插件可以互读；文档的 234 会话语料是跨会话证据，这个页签是单会话收据。

## 当前状态

| 级别 | 已验证内容 |
|---|---|
| L1 单元 / 契约 | `npm test` 55 项（client 36 + host 19）：价目校验（含 `cache.ttlMinutes` 与 `writeTiers[].ttlMinutes`）、成本算术、档位与高峰判定、写入档覆盖、槽注册、bundle 标识、环形图几何、条形比例、token 求和、金额格式化、双语标签、价目记忆；洞察算术（新增量、可避免重读、间隔分桶、regret 归因、5m/60m/不过期下的停损、top leaks、画像、TTL 优先级）；反事实算术（截断后重算、TTL 区间双向移动与 `never`、换模型、Δ 符号）、记分卡（每步/每轮、未命中集中度、中断频率、任务网格）与导出报告的段落；ledger 路由的 id 校验 / 错误码 |
| L2 host | `npm run check`；两条路由都是普通 `webServer` 注册——价目无状态，ledger 按 `mtime` + size 缓存解析结果 |
| L3 端到端 | **2026-12-05 已实测**：DSH `0.2.2-rc.5` 桌面版（`desktop` profile，深色主题、英文界面）按 `Cmd+R` 后，**成本**页签用真实的 `tokenUsage` / `sessionStats` 渲染出四张卡、环形图、分桶表、同用量对照与价目表；用原生下拉把价目切到 Kimi-K3.1-Pro 后，同一会话重算为 ¥129.28，并出现写入档下拉；写坏 `prices.json` 会显示错误卡而不是 ¥0。**洞察卡在 host 完整重启后已在应用内渲染**：同一页签显示「可避免的重建」（¥0.647，占账单 9%，上限 ¥1.32）、「间隔账本」（假设 `1 h`）、「最贵的几次未命中」与「效率画像」，数字与 `curl /cost-view/api/ledger` 对同一会话的结果一致（24 轮 / 890 步 / 未命中 1.36M / 命中 138M）。**反事实实验台与记分卡 2026-12-05 已实测**：同一页签里 `实测` ¥7.47、`场景 · 1 h` Δ ¥0（25 轮 / 943 步）；用键盘焦点把 `上下文上限` 填成 `120000`（此窗口位置下点击只到页签、到不了卡片里的表单控件）后，场景实时重算为 ¥6.30、Δ −¥1.34，每步 ¥0.0078 → ¥0.0064，每轮 ¥0.306 → ¥0.252；点「导出报告」下载 `cost-report-session-cf543.md`（2 KB），账单、浪费、间隔账本、场景与记分卡各段与页面一致；记分卡渲染出 8 个指标和 3 × 3 的任务网格（4 轮 ¥1.18 / ¥1.31 / ¥1.57，对应 100% / 90% / 75%）。仍未被点过：卡片里的模型与 TTL 原生下拉（与页首下拉同样的系统弹层限制，接线由单测覆盖；页首下拉在更早一轮里曾被成功切换）、缓存写入 `1h` 档（本次 cacheWrite=0）与手动切 `Peak` |

## 仓库结构

| 路径 | 作用 |
|---|---|
| `lib/index.js` | host 半侧：`GET /cost-view/api/prices`、`GET /cost-view/api/ledger` + `prices.json` 校验 |
| `lib/ledger.js` | host 半侧：zstd 分帧读取 + 会话日志解析（列式、带缓存） |
| `lib/client.js` | client 半侧：手写 ModuleLoader bundle，即那个 `conversation.view` 页签 |
| `prices.json` | 价目表（唯一来源） |
| `tests/host.test.mjs`、`tests/client.test.mjs` | `node --test`；client 套件用桩 React / fetch 加载真实 bundle |
| `docs/CONTRACT.md` | 路由、`prices.json` 结构、算术、状态 |
| `docs/DESIGN.md` | 范围（L0/L1/L2）、被否掉的方案、对抗性推演 |
| `docs/USAGE.md` | 每个数字怎么读、在哪里开始不成立 |
| `scripts/install.mjs` | 幂等本地安装脚本 |

## 兼容性

目标 DSH `0.2.2-rc.5`。插件不 import 任何 `@deepseek-ai/*`，没有运行时依赖，也没有构建
步骤；它依赖的是两个 projection 名字（`tokenUsage`、`sessionStats`）和 `conversation.view`
槽契约。将来 DSH 改名，页签会退化成空状态，而不是显示错误数字。

## License

MIT。
