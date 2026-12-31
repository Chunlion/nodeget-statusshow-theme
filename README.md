# NodeGet StatusShow Theme

一个面向 NodeGet StatusShow 的中文监控面板主题。项目保留了本地化字体、节点状态卡片、3D 卫星地球、BGP 互联视图、IPv4 / IPv6 质量面板和移动端布局。

## 特性

- 真实卫星纹理的 3D 交互地球
- 节点国家高亮、国旗标记、悬停状态卡片和网络弧线
- BGP 互联视图与节点详情页
- IP 纯净度、多源风险和平台解锁展示
- 深浅色主题、响应式布局和本地字体资源

## 本地开发

需要 Node.js 22 或更新版本。

```bash
npm install
cp nodeget-theme.json nodeget-theme.dev.json
# 编辑 nodeget-theme.dev.json，填入你自己的 NodeGet 后端配置
npx vite
```

不要把真实后端地址、token、遥测 JSON 或部署配置提交到仓库。`nodeget-theme.dev.json` 和 `public/config.json` 已加入 gitignore。

## 构建

```bash
npx tsc -p tsconfig.json && npx vite build
```

构建产物是纯静态文件，可以部署到 Cloudflare Pages、Vercel 或任意静态 Web 服务器。

## 许可

本项目按仓库内的 GNU Affero General Public License v3 发布。

## 说明

本主题依赖 NodeGet StatusShow 的数据接口和配置格式。后端服务、探针采集器、真实节点数据和生产配置不包含在本仓库中。
