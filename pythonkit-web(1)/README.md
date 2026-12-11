# PythonKit Web

一个纯静态的 Python 编辑器 + AI 编程助手，界面按 PythonKit 安卓版布局，面向 iPhone / 手机浏览器。
无后端、无构建步骤，直接部署静态文件即可。

## 文件清单

```
index.html   页面结构
app.css      主题、编辑器和聊天样式
app.js       编辑器、文件、Pyodide、AI 全在浏览器里
logo.png     Python 图标
README.md
```

部署时把这 5 个文件放在同一个目录，保持相对路径不变。

## 本地预览

浏览器会限制 `file://` 下的模块/网络行为，建议起一个本地静态服务：

```bash
cd pythonkit-web
python3 -m http.server 8000
```

打开 <http://localhost:8000/>。首次点「运行」时会从 CDN 加载 Pyodide（约 12MB），之后同一页面内复用。

## Cloudflare Pages（拖拽上传）

1. 登录 Cloudflare Dashboard，进入 **Workers & Pages**。
2. 选择 **Create** → **Pages** → **Upload assets**。
3. 把整个 `pythonkit-web` 文件夹拖进去（或上传包含这些文件的 zip）。
4. 不需要 Build command、Build output directory 或环境变量；直接 **Deploy**。
5. 部署完成后用 `*.pages.dev` 地址打开即可。

## GitHub Pages

1. 新建一个 GitHub 仓库，把 `index.html`、`app.css`、`app.js`、`logo.png` 放在仓库根目录。
2. 提交并推送。
3. 仓库 **Settings** → **Pages** → **Source** 选 **Deploy from a branch**，分支选 `main`，目录选 `/ (root)`。
4. 保存后等待 Pages 部署，打开 `https://<用户名>.github.io/<仓库名>/`。

## 说明

- **界面**：顶栏版本胶囊 + 底部「代码 / 输出 / 工具 / AI」四个 tab；代码页有文件 chip、行号/高亮编辑器、运行/检查/清空；工具页有环境信息、重置运行时、清空本地数据、导出全部文件。
- **AI 设置**：右上角齿轮里填 Base URL、模型、API Key；同一面板可选主题（跟随系统 / 浅色 / 深色）和编辑字号（70%～130%）。Key 只保存在本机浏览器 localStorage。
- **Pyodide CDN**：运行时会依次尝试 npmmirror → jsDelivr → unpkg；首次加载需要联网。
- **运行**：`input()` 优先消费输出页输入栏排队的值，队列为空时才用浏览器 `window.prompt`；阻塞代码（如 `time.sleep`）期间页面会卡住，用工具页「重置运行时」会丢弃当前实例，下次运行重新加载。
- **检查**：在 Pyodide 里 `compile(code)` 做语法校验，成功提示「语法 OK」。
- **主题**：设置里可选跟随系统、浅色、深色；已适配 iOS 安全区。
- **数据**：多文件、AI 历史、设置都在 localStorage，清浏览器站点数据会一并清除。
- 所有资源使用相对路径；除 AI API 与 Pyodide CDN 外没有外部依赖，也没有外链字体。
