/** Keys under `manufacturing.*` → `shell` — keep zh-CN / en in sync. */
export const manufacturingShellMessages = {
  'manufacturing.component': 'Component',
  'manufacturing.finished': 'Finished good',
  'manufacturing.loading': 'Loading manufacturing…',
  'manufacturing.pageLede': 'Multi-level BOM: default leaf flatten for issue; optional STOP_AT_MAKE stops on intermediates with an active BOM (complete child WOs first). Complete can backflush component shortfall. Lite MRP: buy net → DRAFT PO, make net → DRAFT WO (LEAF explode level-nets intermediates; warehouse open PO / planned WO supply counts that WH only). Issue/complete posts WIP (1403) and finished goods (1405) at last firm PO unit price. Work centers + routing steps snapshot onto WOs; reporting posts standard labor Dr 1403/Cr 2211; FG complete requires all operations DONE.',
  'manufacturing.pageLedeShort': 'Multi-level BOM, routing, work orders (incl. WIP GL), and lite MRP.',
  'manufacturing.pageTitle': 'Manufacturing',
  'manufacturing.tab.bom': 'BOM',
  'manufacturing.tab.mrp': 'MRP',
  'manufacturing.tab.resources': 'Resources',
  'manufacturing.tab.routing': 'Routing',
  'manufacturing.tab.subcontract': 'Subcontract',
  'manufacturing.tab.workOrders': 'Work orders',
  'manufacturing.validation.boolean': '{field} must be a boolean true/false',
} as const;
