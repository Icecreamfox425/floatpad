# FloatPad

> 贴着屏幕边缘住着的一条 AI 浮窗。平时收成一枚 10px 的把柄，鼠标一碰就滑出来；问完、说完，它自己缩回去。

Windows 桌面 Electron 应用，主体是一个 **屏宽 1/8 × 屏高 1/16** 的横向长条（1920×1080 @125% 缩放下为 192×54），里面是输入框、浏览历史、设置，另挂两个可展开面板：**AI 趋势**（七源热点采集 + 关键词）与 **AI 简报**（联网自动生成当日简报，落到本地文件夹）。接口走 OpenAI 兼容协议，本地 Ollama / LM Studio 和云端 DeepSeek / OpenAI 都能接。

![Electron](https://img.shields.io/badge/Electron-41-47848F?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)
![Version](https://img.shields.io/badge/version-2.0-5ad2ff)

---

## 界面

| 悬浮长条（聚焦状态） | 浏览历史面板 |
| :---: | :---: |
| <img src="assets/preview-bar.png" width="440" alt="FloatPad 长条"> | <img src="assets/preview-panel.png" width="230" alt="FloatPad 历史面板"> |

| AI 趋势 | AI 简报 |
| :---: | :---: |
| <img src="assets/preview-trend.png" width="230" alt="AI 趋势面板"> | <img src="assets/preview-news.png" width="230" alt="AI 简报面板"> |

主体矩形下方还挂着一块独立的小矩形「截图 / 趋势 / 简报」按钮组，灵感来自 Snipaste。全部贴着屏幕边缘，外侧无边框，主题色一改全亮。

---

## 目录

- [特性](#特性)
- [快速开始](#快速开始)
- [配置 API](#配置-api)
- [AI 趋势](#ai-趋势)
- [AI 简报](#ai-简报)
- [上下文规则](#上下文规则)
- [快捷键](#快捷键)
- [数据与隐私](#数据与隐私)
- [打包成 exe](#打包成-exe)
- [项目结构](#项目结构)
- [实现要点](#实现要点)
- [已知限制](#已知限制)
- [License](#license)

---

## 特性

**贴边与唤起**

- 停靠屏幕左/右边缘，收起时只露 10px 把柄；鼠标进入把柄区域滑出，离开后自动缩回。
- 拖动长条顶部那排极短横线，可以把浮窗拖到左/右侧的任意高度，松手按窗口中心吸附到更近的一侧，位置写进配置，重启后原位复位。
- 停靠左侧时整块 UI 镜像：圆角、边框、辉光方向、收起把柄、截图按钮全部翻到另一边。

**输入**

- 文字超过宽度自动软换行，行数增加时输入框与浮窗一起长高（约 6 行后内部滚动）。
- 聚焦时白边荧光 + 轻微放大（1.035）；悬停按钮发白光，颜色跟随主题色。
- 输入框右侧内嵌 180° 回转箭头发送键；请求中变成红色方块，点一下取消本轮。

**面板**

- 点「历史 / 设置」时，输入区整体上移压成一条线，被点的按钮飞向右上角变成标题，右侧长出返回键，内容随后淡入。返回时倒放。
- 历史面板：今天全部对话，菱形/方点标记，点击展开全文，底部「浏览更多历史 →」打开独立网页版（按日期分组、搜索、导出单文件 HTML）。
- 设置面板：主题色（调色盘 + HEX + 预设色，全局即时生效）、边框样式（标准矩形 / 平滑圆角）、API 三项、连通性测试、开机自启开关。

**截图**

- 点截图按钮或 `Alt+Shift+A`：全屏变暗，拖拽出带发光边框和尺寸标注的选区；松手后选区缩小飞进输入框，落成「图1 / 图2」缩略图 chip，可单张删除。
- 带图提问走多模态 `image_url`，需模型支持视觉。

**AI 趋势**

- 四个默认来源（GitHub、Hacker News、arXiv、掘金）定时采集，另可开 CSDN、InfoQ、Reddit，共七源。
- 面板顶部给在线状态与「刷新」；中部是加权关键词条（中文 2~3 字 n-gram + 英文 token，去虚词与黑名单），柱长按出现次数归一，和右侧数字对得上；下部是可切换来源的条目列表，点击条目直接在浏览器打开原文。
- 卡片状态用 CSS 变量驱动，主题色改了立刻跟着变；采集进行中显示骨架屏，失败时面板给原因而不是空白。

**AI 简报**

- 联网后按间隔自动生成：取当前趋势条目 → 一遍出结构稿 → 二遍用 Humanizer 规则去 AI 味 → 落盘 Markdown。
- 落到本地文件夹（默认 `E:\News`，可在设置里改），文件名 `YYYY-MM-DD_HHmm.md`，带 frontmatter（素材数、来源、模型、是否润色）。
- 面板里列出历史简报，点击打开独立阅读窗（Markdown 渲染、主题色同步、一键在文件夹中显示）；也能手动「生成今天的简报」。

**其他**

- 托盘菜单：展开 / 收起 / 截图 / 全部历史 / 开机自启 / 退出。
- 开机自启写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`，设置里可随时开关。
- 会话按天落盘，一天一个 JSON，历史页可导出成不依赖本程序的静态 HTML。

---

## 快速开始

**环境**：Windows 10/11、Node.js 18+（开发用 22）、npm。

```bash
git clone https://github.com/Icecreamfox425/floatpad.git
cd floatpad
npm install          # 会下载 Electron 41 二进制，约 100MB+
npm start            # 带控制台启动，方便看日志
```

国内网络装 Electron 慢的话，先设镜像再装：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install
```

不带黑窗启动（等价于双击 `启动浮窗.vbs`）：

```bash
npm run dev
```

跑单元测试（`#日期` 解析 + 上下文装配，11 项）：

```bash
npm test
```

> 首次启动没有 API 配置，浮窗能开但没有回复。先按下一节填好 API。

---

## 配置 API

设置面板 → **API** 一栏填三项，点「保存配置」即时生效；点「测试链接」会实测连通性与延迟（先探 `/models`，失败再退化为一次最小对话请求）。

| 项 | 示例 | 说明 |
| --- | --- | --- |
| 地址 | `https://api.deepseek.com` | 只写到域名也行，程序会依次尝试 `/chat/completions` 与 `/v1/chat/completions`，命中后记住 |
| 密钥 | `sk-...` | 本地模型随便填 |
| 模型 | `deepseek-chat` | 必须是该服务真实存在的模型名 |

常见服务：

| 服务 | BaseURL | 模型示例 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Ollama | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` |
| LM Studio | `http://127.0.0.1:1234/v1` | 本地已加载的模型名 |
| 任意中转 | 你的中转地址 | 按其文档 |

> 本地小模型的冷启动可能要一两分钟。请求进行中面板不会被窗口失去焦点逻辑关掉，发送键保持红色方块，随时可取消。

---

## AI 趋势

设置面板 → **趋势采集**。

| 项 | 说明 |
| --- | --- |
| 启用定时采集 | 总开关，关掉后只剩手动「立即采集」 |
| 来源 | GitHub / Hacker News / arXiv / 掘金默认开；CSDN / InfoQ / Reddit 需手动开（前两者有反爬与限流，成功率看网络） |
| 间隔（分钟） | 默认 30，最小 5 |

采集层做的事：先按来源并发取，单源失败只记进 `failed` 不影响其它源；再按 URL 与标题归一化去重，同一件事被多个源报道时合并成一条并记多个来源。条目统一结构：

```js
{ id, source, sourceLabel, title, summary, url, extra, ts }
```

关键词不是简单分词：英文按空白与符号切词并去停用词，中文取 2~3 字 n-gram 后过滤单字虚词与「一个 / 大家 / 使用 / 进行 / 项目」这类高频无主题词，AI 术语（agent / llm / diffusion / 大模型…）加权，最后做子串折叠（有「程序员」时不再单独留「程序」）。

> GitHub 那一源是双通道：先抓 `github.com/trending` 的 HTML，拿不到（502 / 被墙 / 限流）时自动退到官方搜索 API，取近 7 天新建且星标 > 50 的仓库按星排序，来源标注仍是 GitHub。

---

## AI 简报

设置面板 → **新闻简报**。

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 联网后自动生成 | 开 | 关掉就只手动生成 |
| 去 AI 味润色 | 开 | 第二遍过 Humanizer 规则 |
| 目录 | `E:\News` | 想换盘就改这里，目录不存在会自动创建 |
| 间隔（小时） | 6 | 距上一份不足该间隔就跳过，避免刷屏 |
| 素材数 | 20 | 送进模型的条目上限，多来源轮转取样，避免单源霸屏 |

**两遍式生成**：第一遍按固定五段结构出稿（`今天最值得知道的一件事 / 其余动态 / 数字与细节 / 值得跟进`，600~900 字，每条标来源）；第二遍把稿子交给润色提示词，硬约束是「不新增事实、不删独立信息、不改不确定性、术语原样、只改表达」，只清理那 12 类 AI 腔（三段式排比、「值得注意的是」、「总而言之」、无意义的破折号堆叠等）。

润色结果若短于原稿 55%，判定为模型偷工，回退第一版；润色请求失败也不阻断出稿。落盘格式：

```markdown
---
date: 2026-12-11
items: 20
sources: GitHub, Hacker News, arXiv, 掘金
model: deepseek-flash
humanized: true
---

# 2026-12-11 AI 简报
...
```

文件名严格匹配 `^\d{4}-\d{2}-\d{2}_\d{4}\.md$` 才允许读，读文件前先过白名单，避免路径穿越。

---

## 上下文规则

默认**只把当天的聊天记录**放进上下文，省 token。要检索别的日期，在消息里写 `#日期`：

```
#2026-12-01 那天我们聊了什么
#12-03 呢            省略年份按今年算
#昨天 / #前天 / #大前天
```

- 可以同时写多个日期。
- 标记会从正文里剥掉，不会发给模型；回复上方会提示「已检索：…」。
- 每天的记录截断到 `contextChars`（默认 6000 字符，从最新往前保留）。
- 系统提示固定为「短、准、可执行，默认不超过 120 字」，免得浮窗里蹦出一屏长文。

---

## 快捷键

| 键 | 作用 |
| --- | --- |
| `Alt+Shift+A` | 开始截图 |
| `Alt+Shift+E` | 展开 / 收起 |
| `Enter` | 发送 |
| `Shift+Enter` | 换行 |
| `Esc` | 面板 → 收起，逐级退出 |

---

## 数据与隐私

全部落在 `%APPDATA%\floatpad\`：

```
config.json               主题、边框、API、自启、尺寸、dock（停靠边 + 高度比例）、趋势/简报设置
trend.json                最近一次采集结果与关键词缓存
records\YYYY-MM-DD.json   每天的对话，含图片 base64
```

简报单独落到你在设置里指定的目录（默认 `E:\News`），不放在 `%APPDATA%`，方便直接当文档用。

- **API Key 以明文保存在 `config.json`**，没有加密，也没有上传。请勿把该文件提交到任何仓库；本仓库的 `.gitignore` 也已排除常见日志。
- 图片附件以 data URL 形式存在记录里，体积会随截图数量增长，定期清理 `records\` 即可。
- 趋势采集会主动请求上表那几个公开站点（GitHub、Hacker News、arXiv、掘金、CSDN、InfoQ、Reddit），只发普通的 GET，不带任何个人信息。
- 除你配置的 API 服务与上面这些公开源外，程序不向任何第三方发送数据。

---

## 打包成 exe

```bash
npm run build
```

产物在 `dist\FloatPad-win32-x64\`，用 `@electron/packager` 打包，asar 开启，图标取 `assets/icon.ico`，版本信息与 exe 资源在 `build.mjs` 里配置。

- `FloatPad.exe` 连同同目录的 dll / `resources\` 是一个整体，**不能只拷 exe**。
- 想换图标：改 `assets/make-icon.js` 里的配色/形状后 `node assets/make-icon.js`，会重出 `icon.png` 与 `icon.ico`。
- 自启项记的是绝对路径，整个文件夹搬家后自启会失效——在设置里关一次再开一次即可重新登记。
- 打包时如果下载 Electron 二进制被卡住（公司网络 / 代理），把 `electron-v41.7.1-win32-x64.zip` 放到任意目录再指过去即可离线构建：

```bash
FP_ELECTRON_ZIP=/path/to/zipdir npm run build
```

---

## 项目结构

```
floatpad/
  main.js                 主进程：窗口停靠/折叠、看门狗、拖拽、托盘、自启、截图浮层、
                          趋势循环、简报调度、阅读窗、IPC
  preload.js              contextBridge 暴露 window.fp（隔离开启，无 nodeIntegration）
  src/store.js            配置读写 + 按日期落盘的聊天记录 + 趋势缓存
  src/api.js              接口地址归一化、连通性测试、流式 SSE 转发（支持中断）
  src/context.js          #日期 解析 + 提示词与上下文装配（纯函数，可单测）
  src/trend/collector.js  七源采集、去重合并（axios + cheerio）
  src/trend/analyzer.js   关键词抽取、来源统计、趋势报告
  src/trend/monitor.js    DNS 探测在线状态，只在翻转时发事件
  src/trend/translate.js  可选的 Ollama 翻译（默认不启用）
  src/news/brief.js       两遍式简报生成、轮转取样、落盘与文件名白名单
  src/news/humanize.js    去 AI 味提示词与简报结构提示词
  renderer/widget.*       悬浮长条 / 面板 / 设置 / 趋势 / 简报
  renderer/reader.html    简报阅读窗：轻量 Markdown 渲染，主题色同步
  renderer/overlay.html   截图遮罩：变暗、选区、飞入动画
  renderer/history.*      独立历史页：分组、展开、搜索、导出
  assets/                 图标与 README 预览图
  tools/                  验收脚本（截图/连拍/单测）与预览图生成，打包时被排除
  build.mjs               打包脚本（@electron/packager）
```

前端零框架：原生 DOM + CSS 变量，靠 `body` 上的 `mode-panel / collapsed / dragging / data-dock` 几个状态类驱动全部动画。

---

## 实现要点

几个不显然但踩过坑的地方，留作参考：

- **贴边停靠**：窗口用无边框 + 透明 + 置顶，收起时只把窗口留在屏幕内 10px，展开时用补间把 x 移到贴边内侧；`watchdog` 每 120ms 轮询光标是否落在窗口/把柄矩形内，兼顾「鼠标扫过」与「点开面板后移开」两种情形。
- **拖拽吸附**：`pointerdown` 记光标与窗口偏移，`pointermove` 跟随并夹紧，松手按窗口中心反算 `ratio = (y - minY) / (maxY - minY)` 存盘；`pointermove` 里额外判 `e.buttons === 0` 兜底结束，避免松手事件丢失后一直跟着鼠标跑。
- **面板动画时序**：先给 `body` 加 `mode-panel` 让底色铺上，再延迟加 `revealed` / `pbody.on`，否则会看到文字先于背景出现、桌面透出来。切换用 `settle()` 做最终状态校正，防止连点造成的状态竞争。
- **失焦策略**：失焦只关面板，不关窗口——窗口收不收由指针位置决定，否则一开截图或切窗口面板就没了。
- **截图链路**：`desktopCapturer` 取全屏图 → 遮罩窗口上拖拽选区 → 主进程裁剪 → 通过 `ov:fly-done { url }` 回传给主窗口 → 渲染层插 chip。飞入动画在遮罩层播完再做交接，避免两个窗口同时画同一张图。
- **面板变宽别让 `settle()` 拖回去**：`settle()` 每 200ms 校正一次贴边位置，早期用「长条宽」算 x，结果一开 380 宽的面板就被拉回 192 的位置。改成用 `win.getBounds().width`，宽度跟着当前状态走；`display-metrics-changed` 同理。
- **横向移动会触发失焦**：窗口从收起位滑到展开位时 Windows 会给一次 `blur`，面板刚开就被关掉。解法是打开面板前先调一次 `blurGuard()`，在 `suppressBlur` 窗口期内忽略这次失焦。
- **两遍式简报**：第一遍只求结构完整、来源标清；第二遍才管语气，且给硬约束（不新增事实、不删信息、术语原样）。润色稿短于原稿 55% 视为偷工回退，链路里任何一步失败都降级而不是抛错——宁可出一份朴素简报，也不要空面板。
- **中文输入与编码**：源码 UTF-8 with BOM，`-webkit-user-select` 按区域放行（输入框、消息、历史正文可选，其余不可选），防止拖拽时选中文字。

---

## 已知限制

- 只吸附左右两侧。浮窗是横向长条、面板向下生长，贴上下边会让标题栏和面板一起跳。
- 单屏（主显示器）。多显示器场景下 `metrics()` 只取 `primaryDisplay`，需要按光标所在屏扩展。
- 主题只管颜色，不改布局密度；极窄分辨率下长条会显得拥挤。
- 没有会话管理（新建 / 删除某个会话），只有按天归档。
- 简报质量取决于你接的模型：小模型容易只复述标题、丢掉「数字与细节」那段；建议用支持较长输出的模型，`deepseek-flash` 这类够用。
- 趋势采集靠公开页面的 HTML 结构，站点改版会导致某一源解析为空（不会崩，面板里能看到 `failed`）。GitHub 有 API 兜底，其它源暂只有一条通道。
- 未做代码签名，SmartScreen 首次运行会提示「未知发布者」。

---

## License

[MIT](LICENSE)
