# dsh-cost-view

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web GUI 加一个
**成本**页签：把当前会话的四个 token 桶乘上一张你自己维护的价目表，再用同一份 token 换别的
价目表重算一遍——「哪个模型便宜」于是变成一次减法，而不是一场争论。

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
dsh plugin --profile desktop add github:flyer103/dsh-cost-view#v0.1.1

# 本地路径（记录为 link: 依赖）
cd /path/to/dsh-cost-view
dsh plugin --profile desktop add "$(pwd)"

# 用 npm pack 打出的 tarball
dsh plugin --profile desktop add /absolute/path/flyer103-dsh-cost-view-0.1.1.tgz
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
- **价目表**：每个模型 × 档位一行，列出单价与命中折扣，上面每个 `N.N×` 都有可见的分母；
  当前生效的那一行会高亮。
- **高峰档自动判定**：DeepSeek 的闲置时段（周一至周五 09:00–12:00、14:00–18:00 之外，
  Asia/Shanghai）自动命中，也可以手动钉死某一档。
- **缓存写入分档**：Kimi 的 5m / 1h 写入价只影响「缓存写入」这一行，看长 TTL 值不值，不用
  重跑任何东西。
- **改价不用重新构建**：`prices.json` 由 host 侧实时读取，改完点一下「刷新」。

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

- **没有逐轮 / 逐段拆分**：所有数字都是整个会话的；DSH 的 projection 本身没有按轮分组的账。
- **不处理混用模型**：一个会话里用过多个模型时，只会按当前选中的价目表统一定价。
- **不算订阅制**：按配额窗口计费的套餐没有「每 token 多少钱」这个概念。
- **没有预算门限、没有 TTL 自动选档**：要在请求发出前拦截，必须落在 provider 中间件里，
  插件够不到。详见 [docs/DESIGN.md](docs/DESIGN.md)。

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
      "tiers": [
        { "id": "offpeak", "prices": { "input": 1, "cacheRead": 0.02, "cacheWrite": 1, "output": 4 } },
        { "id": "peak",    "prices": { "input": 2, "cacheRead": 0.04, "cacheWrite": 2, "output": 8 } }
      ]
    }
  ]
}
```

## 当前状态

| 级别 | 已验证内容 |
|---|---|
| L1 单元 / 契约 | `npm test` 29 项（client 18 + host 11）：价目校验、成本算术、档位与高峰判定、写入档覆盖、槽注册、bundle 标识、环形图几何、条形比例、token 求和、金额格式化、双语标签、价目记忆 |
| L2 host | `npm run check`；host 侧只是一条 `webServer` 路由，无状态 |
| L3 端到端 | **2026-12-05 已实测**：DSH `0.2.2-rc.5` 桌面版（`desktop` profile，深色主题、英文界面）按 `Cmd+R` 后，**成本**页签用真实的 `tokenUsage` / `sessionStats` 渲染出四张卡、环形图、分桶表、同用量对照与价目表；用原生下拉把价目切到 Kimi-K3.1-Pro 后，同一会话重算为 ¥129.28，并出现写入档下拉。仍未被点过：缓存写入 `1h` 档（本次 cacheWrite=0）与手动切 `Peak` |

## 仓库结构

| 路径 | 作用 |
|---|---|
| `lib/index.js` | host 半侧：`GET /cost-view/api/prices` + `prices.json` 校验 |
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
