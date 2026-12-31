# NodeGet StatusShow Theme

一个面向 NodeGet StatusShow 的中文监控面板主题。项目保留了本地化字体、节点状态卡片、3D 卫星地球、BGP 互联视图、IPv4 / IPv6 质量面板和移动端布局。

截图使用脱敏的演示节点生成，仓库不包含生产节点、遥测数据或后端凭据。

## 界面预览

### 3D 地球与节点地图

![3D 地球与节点地图](docs/screenshots/world-map.png)

### IP 质量与平台解锁

![IP 质量与平台解锁](docs/screenshots/ip-quality.png)

### 节点详情与 TCP Ping

![节点详情与 TCP Ping](docs/screenshots/node-detail.png)

## 核心功能

- 真实卫星纹理的 3D 交互地球，支持旋转、缩放、国家高亮、国旗标记和网络弧线
- 节点卡片、表格视图、地区筛选、状态过滤和移动端布局
- BGP 互联视图，支持节点选择、运营商信息和互联关系展示
- 节点详情页，展示资源概况、TCP Ping、丢包、带宽和历史趋势
- IP 质量页，展示 IPv4 / IPv6、纯净度、多源风险、DNSBL 和平台解锁地区
- 深浅色主题、响应式布局、本地字体和可覆盖的 `custom.css` / `custom.js`

更完整的功能说明在 [`docs/FEATURES.md`](docs/FEATURES.md)。

## 本地开发

需要 Node.js 22 或更新版本。

```bash
npm install
cp nodeget-theme.json nodeget-theme.dev.json
# 编辑 nodeget-theme.dev.json，填入你自己的 NodeGet 后端配置
npx vite
```

不要把真实后端地址、token、遥测 JSON 或部署配置提交到仓库。`nodeget-theme.dev.json` 和 `public/config.json` 已加入 gitignore。

## 构建和部署

```bash
npx tsc -p tsconfig.json && npx vite build
```

构建产物在 `dist/`。可以部署到 Cloudflare Pages、Vercel 或任意静态 Web 服务器。完整步骤见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 项目边界

本主题依赖 NodeGet StatusShow 的数据接口和配置格式。后端服务、探针采集器、真实节点数据和生产配置不包含在本仓库中。

## 许可

本项目按仓库内的 GNU Affero General Public License v3 发布。
