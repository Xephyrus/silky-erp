/** Keys under `manufacturing.*` → `shell` — keep zh-CN / en in sync. */
export const manufacturingShellMessages = {
  'manufacturing.component': '组件',
  'manufacturing.finished': '成品',
  'manufacturing.loading': '加载制造…',
  'manufacturing.pageLede': '多层 BOM：默认压平叶子领料；可选 STOP_AT_MAKE 停在有活动 BOM 的中间件（需先子工单完工入库）；完工可倒冲补领组件缺口；简易 MRP 外购净需求→DRAFT PO、自制净需求→DRAFT 工单（LEAF 展开时按中间件库存/在途/计划工单分层净算；按仓供应仅计本仓）；领料/完工按最近已确认采购价过账在制品（1403）与产成品（1405）；工作中心 + 工艺路线工序快照到工单（报工按标准工时×时薪 Dr 1403/Cr 2211；有工序时须全部 DONE 才可成品完工）。',
  'manufacturing.pageLedeShort': '多层 BOM、工艺路线、工单（含在制总账）、简易 MRP（Phase-lite）。',
  'manufacturing.pageTitle': '制造',
  'manufacturing.tab.bom': 'BOM',
  'manufacturing.tab.mrp': 'MRP',
  'manufacturing.tab.resources': '资源产能',
  'manufacturing.tab.routing': '工艺路线',
  'manufacturing.tab.subcontract': '委外',
  'manufacturing.tab.workOrders': '工单',
  'manufacturing.validation.boolean': '{field} 必须是布尔值 true/false',
} as const;
