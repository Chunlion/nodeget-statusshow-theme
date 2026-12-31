# 部署教程

## 准备配置

复制公开模板为本地开发配置，并替换占位值。

```bash
cp nodeget-theme.json nodeget-theme.dev.json
```

示例配置结构如下。真实 token 只应保存在部署平台的私有配置中。

```json
{
  "user_preferences": {
    "site_name": "My NodeGet Status",
    "site_logo": "",
    "footer": "Powered by NodeGet"
  },
  "site_tokens": [
    {
      "name": "edge-1",
      "backend_url": "wss://backend.example.com",
      "token": "REPLACE_WITH_TOKEN"
    }
  ]
}
```

生产环境也可以把同样结构保存为与 `index.html` 同目录的 `config.json`。这个文件不应提交到公开仓库。

## 本地预览

```bash
npm install
npx vite
```

开发模式会读取根目录的 `nodeget-theme.dev.json`。确认页面能够加载节点后再进行生产构建。

## 生产构建

```bash
npx tsc -p tsconfig.json && npx vite build
```

构建完成后，静态文件位于 `dist/`。如果部署脚本保留站点已有的 `config.json`、`custom.css` 和 `custom.js`，它们可以继续覆盖默认配置和样式。

## Cloudflare Pages

- 将仓库连接到 Cloudflare Pages
- 构建命令使用 `npx tsc -p tsconfig.json && npx vite build`
- 输出目录填写 `dist`
- 使用平台的私有环境变量或部署前步骤生成 `config.json`

## Vercel

- 将仓库导入 Vercel
- Framework Preset 选择 Vite
- Build Command 使用 `npx tsc -p tsconfig.json && npx vite build`
- Output Directory 填写 `dist`
- 在部署流程中注入私有的 `config.json`

## Nginx 或 Caddy

将 `dist/` 复制到静态站点目录，并为单页应用配置回退到 `index.html`。示例目录结构如下。

```text
site-root/
├── index.html
├── assets/
├── textures/
├── world.geo.json
├── nodeget-theme.json
└── config.json
```

`config.json` 只包含你自己的后端地址和 token。不要把它放入 GitHub 公共提交。

## 发布前检查

```bash
npx tsc -p tsconfig.json && npx vite build
find dist -type f | sort
```

确认纹理、`world.geo.json` 和主题配置都存在。生产部署建议先备份旧站点，再替换静态资源和 `index.html`。
