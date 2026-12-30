/** Keys under `inventory.*` → `bin` — keep zh-CN / en in sync. */
export const inventoryBinMessages = {
  'inventory.bin.cannotDeleteDefault': '不能删除 DEFAULT 库位',
  'inventory.bin.cannotDeleteWithStock': '库位仍有库存或预留时不能删除',
  'inventory.bin.cannotRenameDefault': '不能重命名 DEFAULT 库位编码',
  'inventory.bin.codeExists': '库位编码已存在：{code}',
  'inventory.bin.codeRequired': '库位编码为必填',
  'inventory.bin.notFound': '库位不存在',
  'inventory.bins.codeRequired': '请填写库位编码',
  'inventory.bins.create': '新建库位',
  'inventory.bins.created': '库位已创建',
  'inventory.bins.defaultCol': '默认',
  'inventory.bins.defaultSuffix': ' · 默认',
  'inventory.bins.deleted': '库位 {code} 已删除',
  'inventory.bins.empty': '暂无库位',
  'inventory.bins.lede': '建仓自动生成 DEFAULT 库位；水位按库位+批次切片。不可删除默认库位。',
  'inventory.bins.title': '库位',
} as const;
