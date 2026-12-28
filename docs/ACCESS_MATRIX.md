# 启用账号的权限与审计

|入口及动作|user|approver|admin|super_admin|服务端依据|
|---|---|---|---|---|---|
|样机查询、个人申请|本人申请|同左|同左|同左|列表按调用者 RLS，个人详情再次核对申请人|
|审批队列、工单审批|当前指定人|当前指定人|可查全部，限当前指定人办理|可查全部，当前步骤可代审|current_approval_rows 与 process_approval 再次锁定步骤|
|工单历史、运维、分类、审批链、记录清理、系统日志|无|无|有|有|运维与动作查询核对 active 和两类管理员，其余沿用既有策略|
|账号、地址簿、全局设置|无|无|无|有|管理菜单和路由，系统设置 RLS|
|代审|无|无|无|必填原因|原审批人保留，override_actor_id 和 override_actor_name 记录实际办理人|

管理员从工单历史进入详情，按需读取最近 100 条业务动作。按事务与工单分配动作 ID，同一资源的后续状态变更链接上一动作。跨事务关联用于排查，无法证明外部服务最终接收。应用日志仍按会话脱敏，业务记录仅存状态和标识，不复制自由文本。

验证范围见 tests/action-trace.test.ts、tests/super-admin-approval.test.ts、tests/system-settings-rls.test.ts 和 e2e/admin.spec.ts。菜单覆盖运维和设置，直接路由抽查运维；其它旧策略需要在隔离 Supabase 环境复核。
