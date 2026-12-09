# 设备借用系统发布和运维检查

## 发布前
- 在分支或隔离数据库运行 `npm test`（包含补审批、台账状态一致性和代审审计）和 `npm run test:e2e`（合成相机帧，不连接业务库）。合并门槛使用 Application regression 工作流。实际业务使用的手机浏览器仍需真机抽查。
- 审阅 schema 和 Edge Function 改动；只上线已验证且兼容当前 Pages 版本的后端。发布新通知版本不等于开启企微或邮件。
- 通过受控连接读取线上 migrations 和 functions，仅记录 version、slug、status，不保存 token、project URL、函数源码或业务数据。用 `node scripts/verify-release.mjs backend <只读元数据.json>` 与 `ops/release-contract.json` 对比：任何缺失、停用或低版本都未完成发版。版本要求是最低门槛，不代替同版本代码审核。
- 不要把实际元数据文件提交到仓库。不要跳过对版，也不要为了通过检查而自动执行生产迁移或把全权限密钥加进 Pages。

## 发布后
- Pages 流程先生成 release.json，再核验线上 commit、应用版本与 index.html 引用的 JavaScript 资源。此项只验证前端；后端单独核验。
- 催还日志查 `overdue_check_receipt`，区分 `no_recipients / disabled / settings_error / unconfigured / failed / delivered`。失败时不要重跑整个催还任务，否则可能重复产生站内通知；先核对回执和配置，再处理失败部分。
- `ops/health-readonly.sql` 可复查 Cron 触发和到期归档积压。Cron 成功不代表通知投递；只向维护者发送聚合数量、最近时间和类别。
- 归档容器若显示 healthy，但超时未领单，先核对容器是否仍连接部署所用的原 Compose 网络，并检查容器内到 Supabase 的 HTTPS。排除已公告的停电窗口。验收以线上记录 source/NAS 哈希一致、云端源仍在为准；不把 HTTP 健康页当成归档证明。

## 回滚
- 前端保留上一版对应的产物和 SHA。恢复前端不撤销数据库迁移；数据库变更优先采用向后兼容的修复。
- 通知函数只回滚代码，不重放历史通知，也不因回滚擅自更改业务开关。未通过真机的扫码版本不标记为真机验收。
