# FloatPad

> 贴着屏幕边缘住着的一条 AI 浮窗。平时收成一枚 10px 的把柄，鼠标一碰就滑出来；问完、说完，它自己缩回去。

Windows 桌面 Electron 应用，主体是一个 **屏宽 1/8 × 屏高 1/16** 的横向长条（1920×1080 @125% 缩放下为 192×54），里面只有输入框、浏览历史、设置三样东西。接口走 OpenAI 兼容协议，本地 Ollama / LM Studio 和云端 DeepSeek / OpenAI 都能接。

![Electron](https://img.shields.io/badge/Electron-41-47848F?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

---

## 界面

| 悬浮长条（聚焦状态） | 浏览历史面板 |
| :---: | :---: |
| <img src="assets/preview-bar.png" width="440" alt="FloatPad 长条"> | <img src="assets/preview-panel.png" width="230" alt="FloatPad 历史面板"> |

主体矩形下方还挂着一块独立的小矩形「截图」按钮，灵感来自 Snipaste。两块都贴着屏幕边缘，外侧无边框。

---

## 目录

- [特性](#特性)
- [快速开始](#快速开始)
- [配置 API](#配置-api)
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
config.json               主题、边框、API、自启、尺寸、dock（停靠边 + 高度比例）
records\YYYY-MM-DD.json   每天的对话，含图片 base64
```

- **API Key 以明文保存在 `config.json`**，没有加密，也没有上传。请勿把该文件提交到任何仓库；本仓库的 `.gitignore` 也已排除常见日志。
- 图片附件以 data URL 形式存在记录里，体积会随截图数量增长，定期清理 `records\` 即可。
- 除你配置的 API 服务外，程序不向任何第三方发送数据。

---

## 打包成 exe

```bash
npm run build
```

产物在 `dist\FloatPad-win32-x64\`，用 `@electron/packager` 打包，asar 开启，图标取 `assets/icon.ico`，版本信息与 exe 资源在 `build.mjs` 里配置。

- `FloatPad.exe` 连同同目录的 dll / `resources\` 是一个整体，**不能只拷 exe**。
- 想换图标：改 `assets/make-icon.js` 里的配色/形状后 `node assets/make-icon.js`，会重出 `icon.png` 与 `icon.ico`。
- 自启项记的是绝对路径，整个文件夹搬家后自启会失效——在设置里关一次再开一次即可重新登记。

---

## 项目结构

```
floatpad/
  main.js                 主进程：窗口停靠/折叠、看门狗、拖拽、托盘、自启、截图浮层、IPC
  preload.js              contextBridge 暴露 window.fp（隔离开启，无 nodeIntegration）
  src/store.js            配置读写 + 按日期落盘的聊天记录
  src/api.js              接口地址归一化、连通性测试、流式 SSE 转发（支持中断）
  src/context.js          #日期 解析 + 提示词与上下文装配（纯函数，可单测）
  renderer/widget.*       悬浮长条 / 面板 / 设置 / 附件 chip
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
- **中文输入与编码**：源码 UTF-8 with BOM，`-webkit-user-select` 按区域放行（输入框、消息、历史正文可选，其余不可选），防止拖拽时选中文字。

---

## 已知限制

- 只吸附左右两侧。浮窗是横向长条、面板向下生长，贴上下边会让标题栏和面板一起跳。
- 单屏（主显示器）。多显示器场景下 `metrics()` 只取 `primaryDisplay`，需要按光标所在屏扩展。
- 主题只管颜色，不改布局密度；极窄分辨率下长条会显得拥挤。
- 没有会话管理（新建 / 删除某个会话），只有按天归档。
- 未做代码签名，SmartScreen 首次运行会提示「未知发布者」。

---

## License

[MIT](LICENSE)
