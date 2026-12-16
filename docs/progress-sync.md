# 可选设备同步

进度默认只在当前浏览器保存。启用后仅开放词库的 FSRS 状态、历史计数与有效复习事件会上传；打字、收藏、错题列表、原始作答、偏好、当前学习题组、学习时长和私人词库不上传。设备凭证为 HTTPS-only HttpOnly Cookie；配对二维码的秘密在 URL fragment，服务端只保存凭证、配对及恢复码的哈希。配对码 5 分钟且只能使用一次；恢复码可换新。解除设备只撤销凭证，删除云端进度才清理这份云端资料。

旧版本只有快照，没有可重放的完整历史。连接时自动保存一份本地备份；不同单词保留，同一单词优先最近一次复习的状态。旧统计每一天取作答记录更多的一份而非相加，不能从重叠快照精确恢复旧历史。开始同步后的有效作答按事件 ID 去重，按日期及固定顺序重放。默认不把另一台设备拉来的数据覆盖正在答的题组。

## 本地 Cloudflare 预览

1. `npm ci && npm run build`。
2. 安装或用 `npx` 调用 Wrangler，只对本地数据库执行 `migrations/0001_sync.sql`；绑定名 `WORD_ATLAS_SYNC`。例如在临时项目目录准备 `dist/`、`functions/`、`web/src/store/syncWire.ts` 和迁移 SQL，并创建名为 `wrangler.jsonc` 的配置，指定 `pages_build_output_dir: "./dist"`，在 `d1_databases` 配置本地测试用数据库。运行 `wrangler d1 execute <测试数据库名> --local --file <迁移 SQL 路径>`，再在这个目录运行 `wrangler pages dev`。不要把本地占位 UUID 提交到生产配置。
3. 用独立浏览器会话测试：一端已有数据，另一端也有不同词；开启 / 配对，比较两端；离线复习、关闭并重开、再上线；模拟上传重试、解除某一设备、恢复码恢复；检查未启用时不发同步请求。可在仓库根运行 `npm run test:sync-preview`；默认使用本地地址 `127.0.0.1:8788`，需要 Playwright Chromium。
4. 线上预览用独立的 D1 数据库和 Cloudflare Pages 预览绑定，先应用迁移再部署。生产需要单独设置 `SYNC_RATE_SECRET`（随机高熵秘密，用于每 10 分钟的匿名创建与入组限额）；生产缺少这项或数据库时 API 返回 503，本地学习正常。另可按实际站点流量设置 Cloudflare 入口限速。不要将预览库绑定到生产。
