# 六项主要改动质量校验报告清单

- 校验日期：2026-12-29（Asia/Shanghai）
- 校验范围：预收/预付订金、付款条件与到期账龄、贷借项对发票核销、银行对账建议、AP 三单匹配、班次异常进薪资
- 代码基线：`c6ffd6b`；`origin/master` 仍为 `48d1113`（本地领先 11 个提交）
- 工作区状态：校验前有 77 项未提交改动；班次异常核心文件仍未提交（`shift-anomaly-payroll.util.ts`、其单测、`1734390000000-ShiftAnomalyPayroll.ts`）
- 校验方式：静态代码审查、全量 typecheck/单测、本地 SQLite 全量冒烟、全新 PostgreSQL 迁移升级/回滚/重升、针对性 API 复现、无头 Chrome 控制台页面运行检查
- 全程未使用子代理；未修改业务代码，仅新增本报告
- 后续修复：2026-12-29 已按本清单完成修复，详见文末「七、修复结果」；同日第二轮继续补齐剩余增强项与残留风险，详见「八、第二轮补齐（2026-12-29）」。下列「待处理」复选框已按第七/八节的实际完成状态更新，原始问题描述保留供追溯。

严重度定义：**P1** 会产生错薪、账实不一致等阻断问题；**P2** 有明显功能缺口、升级兼容或自动执行风险；**P3** 边界一致性、体验或范围限制。

## 一、总体结论

| #   | 功能                | 结论                                | 关键结果                                                                                                       |
| --- | ------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | 预收/预付订金       | ⚠️ 核心会计已通，前端未闭环         | 创建、过账、核销、超额拦截、取消、信用占用和汇率差均通过；控制台无法选择 SO/PO、币种/汇率，且无 SO/PO 关联展示 |
| 2   | 付款条件 + 到期账龄 | ⚠️ 主逻辑正确，历史时点仍有边界问题 | 净 N 天、到期日、当地午夜翻转和分桶通过；`asOf` 过滤仍用 UTC 日终，实测会纳入当地次日签发的发票                |
| 3   | 贷借项对发票核销    | ❌ 同币种可用，多币种账实不一致     | 同币种部分核销、超额拦截、账龄和 UI 均通过；跨币种核销不补 6603 汇差，已复现账龄比 GL 多 20                    |
| 4   | 银行对账建议        | ⚠️ 主流程可用，自动确认有误配风险   | 金额/日期建议、模糊跳过、事务批量确认和 UI 均通过；已复现建议命中已被冲销的原凭证                              |
| 5   | 三单匹配 lite       | ⚠️ 新账单可用，旧草稿升级不兼容     | 创建/修改/提交/批准均复验已收量与单价容差并硬拦截；旧 DRAFT 没有行数据，迁移未回填，提交必报“行必填”           |
| 6   | 班次异常进薪资      | ❌ 不建议直接上线                   | 扣薪公式、开关和展示已接入；已复现入职前整月、未来整月被按缺卡扣款，且默认全开导致无完整打卡数据的薪资大幅缩水 |

## 二、执行验证结果

- `pnpm typecheck`：通过。
- `pnpm test`：通过。API 37 个测试文件、246 项；i18n 2 个文件、10 项。
- 本地全新 SQLite + `SEED_DEMO=true` 全量冒烟：446 步，439 通过、7 失败。
  - 既有夹具类失败 5 项：`capacity-calendar-after-schedule`、`shift-report-late`、`shift-roster-override-weekend`、`punch-device-ingest-attlog`、`leave-balance-monthly-accrue-m3`。
  - 新功能相关失败 2 项：`create-payroll-run`、`gl-journal-after-payroll-post`。工资计算已改变，但冒烟仍按旧公式断言；其中 `post-payroll-run` 成功。
- 预收/预付、到期账龄、贷借项核销、银行建议、三单匹配的冒烟步骤全部通过，包括订金/预付款总额与凭证、核销、超额拦截、账龄变化、建议与一键确认、AP 数量/价格拦截及容差通过。
- 全新本地 PostgreSQL：`173433`–`173439` 共 7 个迁移全部升级成功，逐个回滚 7 次成功，再全部重升成功。
- 无头 Chrome 加载全部 44 个控制台页面：0 个运行时错误；4 个模块入口按设计重定向到首个可访问子页。`/finance/advances`、`/finance/aging`、`/finance/bank`、`/hr/shifts`、`/hr/payroll`、`/purchase/billing` 均正常渲染。
- 说明：专项复现均使用独立临时 SQLite 库，没有连接线上库。

## 三、分项清单

### 1. 预收/预付订金 lite

#### 已完成并通过

- [x] 客户预收创建即过账：借银行/1001、贷 2203；供应商预付：借 1123、贷银行/1001。见 [advance.service.ts](../apps/api/src/modules/finance/ar-ap/advance.service.ts#L142) 与 [gl-document-posting.service.ts](../apps/api/src/modules/finance/gl/gl-document-posting.service.ts#L212)。
- [x] 可选关联销售单/采购单，并校验单据归属；关联为空也允许。
- [x] 只能核销到同客户/供应商、同币种、开放状态的 SI/PI；同时校验订金余额与发票未付余额，支持多次部分核销。
- [x] 外币订金核销分别使用订金历史汇率与发票历史汇率，差额进入 6603，AR/AP 可完全冲平。原有 3 个 `advanceApplicationBaseAmounts` 单测通过。
- [x] 仅未核销订金可取消并反冲凭证；未核销客户预收按本位币抵减信用占用。
- [x] 权限、路由、中英文文案已接入；冒烟中的客户/供应商创建、2203/1123 凭证、核销、账龄、超额拦截全部通过。

#### 待处理

- [x] **P2｜控制台无法使用“SO/PO 订金”关联，也无法创建外币订金。** 页面创建请求只发送客户/供应商、金额、银行、备注，未发送 `salesOrderId`/`purchaseOrderId`、`currency`、`exchangeRate`；布局中也无这些输入框。见 [finance-advance-section.tsx](../apps/web/src/features/finance/finance-advance-section.tsx#L170) 和 [finance-advance-section.tsx](../apps/web/src/features/finance/finance-advance-section.tsx#L207)。后端能力只能通过 API 使用，正常前端用户无法按“SO/PO 订金”宣称的方式操作；已有外币订金在列表也不显示币种/汇率/订单号。
- [x] **P2（范围缺口）｜没有反核销路径。** 订金一旦核销，取消会被“已核销不可取消”拦截，且没有撤销核销接口。挂错发票后只能人工修库。见 [advance.service.ts](../apps/api/src/modules/finance/ar-ap/advance.service.ts#L332)。
- [x] **P3｜核销记录不可见。** DTO 已返回 `applications`，但列表只显示已核销合计，未显示核销到哪张发票、何时核销、每笔金额。

**结论：** 会计主链路可用，基础冒烟通过；但若以“SO/PO 订金”为验收口径，UI 仍未完成，建议至少补订单选择、币种/汇率和核销明细后再标 ✅。

### 2. 付款条件 + 到期账龄

#### 已完成并通过

- [x] 客户/供应商主档支持非负整数净 N 天，控制台可录入和编辑。见 [customer.service.ts](../apps/api/src/modules/sales/customer.service.ts#L268)、[vendor.service.ts](../apps/api/src/modules/purchase/vendor.service.ts#L68)。
- [x] SI/PI 签发时按 `issuedAt` 的业务日期 + 对方账期写入 `dueDate`；显式到期日优先，非法日期被拒。见 [ar-invoice.service.ts](../apps/api/src/modules/finance/ar-ap/ar-invoice.service.ts#L468)、[ap-invoice.service.ts](../apps/api/src/modules/finance/ar-ap/ap-invoice.service.ts#L643)。
- [x] 账龄按到期日的 `BUSINESS_TIMEZONE` 自然日计算逾期天数，并在当地午夜翻转；负数为 0；31/61/91 天分桶边界逻辑正确。见 [aging.util.ts](../apps/api/src/modules/finance/ar-ap/aging.util.ts#L8)。
- [x] 账龄已付金额按 `asOf` 截止到银行收付、订金核销、贷/借项核销；AR/AP 对称。到期日断言在冒烟中通过。

#### 待处理

- [x] **P2｜`asOf` 的日终边界仍按 UTC，不是业务时区。** [aging.service.ts](../apps/api/src/modules/finance/ar-ap/aging.service.ts#L460) 用 `setUTCHours(23,59,59,999)` 构造截止点，再用 `issuedAt <= asOfEnd` 过滤。实测 `asOf=2026-12-28T15:59:59.999Z`（上海时间 12 月 28 日 23:59:59）时，仍返回了上海时间 12 月 29 日 03:12–03:14 才签发的 4 张发票。历史日终账龄会多算“当地次日凌晨”的单据，AR/AP 都有同样问题。
- [x] **P3｜缺 `dueDate` 的旧发票与所有 CN/DN 的逾期天数仍按毫秒差整除，不是自然日差。** 见 [aging.service.ts](../apps/api/src/modules/finance/ar-ap/aging.service.ts#L490)。同一业务日 09:00 与次日 08:00 会得到 0 天而不是 1 天；旧数据回退路径与已修复的 dueDate 路径口径不一致。文档已说明 CN/DN 回退 `issuedAt`，但“按自然日”仍未统一。
- [x] **P3｜前端未暴露到期日覆盖与 `asOf` 历史查询。** 销售/采购发票表格显示 `dueDate`，创建/编辑表单没有到期日输入；账龄页固定查当前时点，不能选择历史日。API 支持但 UI 用不到，漏掉了历史对账场景。

**结论：** 新发票按到期日计算的账龄主逻辑正确，且时区翻转已修好；但历史查询截止点仍会越界，建议修复 UTC 日终后再作为完整的“到期账龄”验收。

### 3. 贷借项对发票核销

#### 已完成并通过

- [x] CN/DN 的 `apply` 支持部分金额；校验原生金额余额、目标 SI/PI 未付余额、客户/供应商、币种和开放状态。
- [x] 同步抬升双方 `paidAmount` 并维护 `ISSUED/PARTIALLY_PAID/PAID`；一个贷借项可分多次核销到多张发票/账单。
- [x] 账龄按 `*_applications.appliedAt <= asOf` 计入双方已付；不会因核销丢失贷项/借项，部分核销后仍能看到剩余开放额。
- [x] 控制台在同一行提供目标发票/账单选择、金额、核销按钮，并展示已退款/已核销/开放余额；权限、文案和冒烟均通过。

#### 待处理

- [x] **P1｜跨币种核销（同币种、不同历史汇率）不生成 GL 汇差，导致账龄与总账不一致。** [ar-credit-note.service.ts](../apps/api/src/modules/finance/ar-ap/ar-credit-note.service.ts#L552) 与 [ap-debit-note.service.ts](../apps/api/src/modules/finance/ar-ap/ap-debit-note.service.ts#L521) 的 `apply` 只写子账和 `paidAmount`，不调用 GL；而签发时 CN/DN 按自己的历史汇率冲 1122/2202（[gl-document-posting.service.ts](../apps/api/src/modules/finance/gl/gl-document-posting.service.ts#L97)），账龄又按各自单据汇率计算未付额（[aging.service.ts](../apps/api/src/modules/finance/ar-ap/aging.service.ts#L490)）。
  - 已复现：SI 15.625 USD @6.4（本位 100），CN 12.5 USD @8（本位 100），将 CN 全额核销到 SI 后，发票账龄开放额变为 20，CN 归零；GL 1122 余额未变，账龄/GL 差额从 14 增至 34（增量正好 20）。`sales_credit_note_application` 类凭证数量为 0。
  - 根因与订金 6603 汇差修复相同，只是 CN/DN 链路遗漏。AP 方向代码对称，风险相同（本次只单独复现了 AR）。
  - 建议：核销时按“CN/DN 历史汇率 vs SI/PI 历史汇率”计算本位差额，向 6603 过账并轧平 1122/2202；若暂不做，至少禁止不同汇率的跨币种核销。
- [x] **P2（范围缺口）｜没有反核销/撤销。** 一旦核销，CN/DN 的 `cancel` 会因 `paidAmount > 0` 被拒，之后只能人工修库；财务挂错交易时缺少纠错手段。
- [x] **P3｜核销目标没有关联源单限制。** 只要客户/供应商与币种一致即可挂到任意开放发票/账单；这符合当前“指定 SI/PI”的描述，但与原始销售单/采购单可能脱离，建议在界面展示源单与目标单的关联差异，或允许租户配置是否限制同源。

**结论：** 同币种流程完整；但同币种不同历史汇率即可触发账实不一致，这是本轮最需要优先修的财务正确性问题，暂不建议标 ✅。

### 4. 银行对账建议勾对

#### 已完成并通过

- [x] 建议仅针对未勾对银行行，按同号、精确金额、给定日期窗口筛选候选；金额/日期最近者优先，同一天多候选则跳过，避免明显歧义。见 [bank-recon.util.ts](../apps/api/src/modules/finance/bank/bank-recon.util.ts#L69)。
- [x] 不会建议部分金额拆分，也不会把一个凭证分录重复分给多个银行行；候选已考虑租户内其他对账单的已匹配额。
- [x] 批量确认在事务内逐条复用 `matchLineInTx` 的银行行/凭证行锁、方向、余额、状态和账户校验，失败会整体回滚。见 [bank-statement.service.ts](../apps/api/src/modules/finance/bank/bank-statement.service.ts#L459)。
- [x] UI 可在选中对账单时自动加载建议、刷新、显示建议标记并一键确认；冒烟的建议与确认步骤通过。

#### 待处理

- [x] **P2｜建议会命中已经冲销的原凭证分录。** [bank-statement.service.ts](../apps/api/src/modules/finance/bank/bank-statement.service.ts#L328) 的候选只过滤 `j.status = POSTED`；但 [gl-journal.service.ts](../apps/api/src/modules/finance/gl/gl-journal.service.ts#L93) 的冲销会保留原凭证为 `POSTED`，同时再生成一张 `POSTED` 的反向凭证。
  - 已复现：创建 77 的现金借方手工凭证并冲销，原凭证和冲销凭证都为 `POSTED`。新建 77 流入对账单后，建议返回原凭证的现金借方行（`journalNumber` 为原凭证，`dayDelta=0`）。一键确认即可把已冲销业务误认为已对账。
  - 建议：候选排除“存在已过账冲销分录”的原凭证及其冲销分录，或在冲销时设置原凭证 `REVERSED` 并统一过滤；同时补回归测试。
- [x] **P3｜建议仅支持精确全额匹配，且是贪心分配。** 文档已明确不做部分拆分；但部分银行金额、手续费尾差、多候选场景会无建议，或早日期银行行先占用候选导致后日期可匹配行被漏掉。UI 也没有日期窗口输入，固定默认 3 天；建议至少暴露窗口并展示“未给出建议”的原因。
- [x] **P3｜建议不是预选勾选，而是“全部确认”。** 目前确认按钮一次提交所有建议；若业务需要逐条接受，只能改手选。为自动确认加一层人工复核会更稳妥。

**结论：** 金额/日期建议与人选部分勾对的主路径正常；但候选集合包含了已冲销分录，自动确认存在财务误配风险，修好前不建议把建议当作无条件可信。

### 5. 三单匹配 lite

#### 已完成并通过

- [x] 创建采购账单时按 PO 行已收量减已开票量生成默认行；可修改行数量/单价，空行删除、重复 PO 行、零/负数量、负单价均被拦截。
- [x] 匹配校验覆盖创建、草稿修改、提交和最终批准：累计开票量 ≤ 已收量 × (1+数量容差)，单价偏差 ≤ PO 本位单价折算后的文档币价格 × 单价容差；PO 零价时必须零价开票。
- [x] 租户 `apMatchQtyTolerancePct`（默认 0）和 `apMatchPriceTolerancePct`（默认 2）可配置、非负校验，组织页有入口。
- [x] 已开票量只统计 `PENDING_APPROVAL/ISSUED/PARTIALLY_PAID/PAID`；草稿不计入，同 PO 同时仅允许一张 DRAFT/PENDING；作废释放 `activeSourceKey`。
- [x] 单测覆盖数量/价格/零价/累计已开票；冒烟覆盖行种子、超数量、超价格、容差内通过。

#### 待处理

- [x] **P2｜迁移未回填历史采购账单行，旧 DRAFT 无法提交。** `173438` 新建 `purchase_invoice_lines` 表后只建表和索引，没有任何 UPDATE/回填（[1734380000000-ApThreeWayMatch.ts](../packages/database/src/migrations/1734380000000-ApThreeWayMatch.ts#L20)）；旧版本也没有这张表和行实体。当前 [ap-invoice.service.ts](../apps/api/src/modules/finance/ar-ap/ap-invoice.service.ts#L484) 的 `submitPurchaseInvoice` 读取 `billedRows` 后直接调用 `assertApThreeWayMatch`，空数组会在 [ap-three-way-match.util.ts](../apps/api/src/modules/finance/ar-ap/ap-three-way-match.util.ts#L93) 抛 `purchase.invoice.linesRequired`。
  - 影响：迁移前已存在的 DRAFT 采购账单升级后无法提交；控制台行区域为空，`onSaveInvoiceLines` 又因空行直接报错，用户无法补行，只能删除重建（或改走 API 的货币/备注更新触发种子逻辑）。
  - 建议：迁移按 PO 已收量/已开票量回填历史 DRAFT（或至少提供明确的一次性回填脚本），并允许旧草稿在 UI 中补行；加升级前旧数据回归。
- [x] **P3｜没有“旧草稿/历史数据”专项测试。** 现有测试只覆盖新表上的新单据；未验证升级后已有草稿、已签发历史账单的 DTO 和后续操作。

**结论：** 新账单的三单匹配逻辑和容差边界正确；旧草稿升级兼容是上线前必须处理的缺口，建议不要跳过。

### 6. 班次异常进薪资

#### 已完成并通过

- [x] 新增每班次 `payrollDeductAnomalies` 开关（默认 true），薪资行新增异常分钟和扣款字段；契约、实体、迁移、中英文文案、班次表单、薪资明细表均已接入。
- [x] `LATE`/`EARLY_LEAVE`/`LATE_AND_EARLY` 取迟到+早退分钟；`NO_PUNCH`/`MISSING_OUT` 取整班 `expectedMinutes`；`OFF`/`NO_SHIFT` 不扣。
- [x] 按出生效的员工集合计算，支持月中离职；已批准请假日跳过异常扣款；关闭班次开关后异常分钟为 0。
- [x] 实际验证：关闭开关后 2027-02 薪资行异常分钟 0、扣款 0、应发恢复为 2175；工具单测通过。

#### 待处理

- [x] **P1｜按完整自然月比较，未裁剪入职、离职和未来日期。** [payroll.service.ts](../apps/api/src/modules/hr/payroll/payroll.service.ts#L492) 把整月 `monthStart`–`monthEnd` 直接交给 [work-shift.service.ts](../apps/api/src/modules/hr/shifts/work-shift.service.ts#L205) 的 `compareRangeForEmployees`，后者从 `from` 到 `to` 逐日生成对照（[work-shift.service.ts](../apps/api/src/modules/hr/shifts/work-shift.service.ts#L257)），没有按员工 `hireDate`/`terminationDate` 裁剪，也没有按业务“今天”裁掉未来日期。
  - 已复现 1：员工 2025-11-16 入职，创建 2025-11 薪资，11 月入职前的工作日也按 `NO_PUNCH` 计入；异常分钟 9600、扣款 1999.68、仅 15/30 天的应发底薪 1087.5，最终 gross=0（即把入职前日期也扣了）。
  - 已复现 2：同一员工创建 2027-01（当前未来月）薪资，整月 21 个工作日全部被算缺卡：异常分钟 10080、扣款 2099.664，gross 仅 75.336。
  - 影响：新入职、月中离职、月末前提前造薪资、未来月造薪资都会产生错误扣薪；属于阻断级。
  - 建议：薪资对照范围裁剪为 `[max(monthStart, hireDate), min(monthEnd, terminationDate, lastCompletedOrToday)]`；对“今天/未结束日期”单独定义是否计缺卡（至少不能计未来日期），并补入职/离职/未来月/跨月请假的集成测试。
- [x] **P1（上线风险，产品需确认）｜默认全开 + 缺卡按整日扣款，对不完整考勤数据是破坏性的。** 迁移把全部既有班次直接设为 `payroll_deduct_anomalies=true`（[1734390000000-ShiftAnomalyPayroll.ts](../packages/database/src/migrations/1734390000000-ShiftAnomalyPayroll.ts#L12)）；员工没有任何打卡记录时，每个工作日都算 `NO_PUNCH` 并扣整班。现有全量冒烟员工原本应发 2208.4274，加入本功能后出现 gross 202.4984、净薪 0，导致 `create-payroll-run` 和 `gl-journal-after-payroll-post` 两项断言失败。
  - 这不是“扣错了”，而是功能默认假设“每个有班次的员工每天都有完整打卡”。对未启用打卡、只用了默认班次、节假日未排 OFF、或打卡设备断线的租户，会直接压低甚至清零工资。
  - 建议：迁移默认值改为 false（至少对既有班次），首次启用时展示影响预览/要求确认；节假日应通过排班 OFF 或节假日主档排除；发布说明中明确数据前提。
- [x] **P2｜自动化测试未同步新功能。** 现有冒烟仍按无异常扣款的工资公式断言（[hr.mjs](../scripts/smoke/suites/hr.mjs#L866) 起），导致本地全量冒烟新增 2 项失败；同时没有薪资级集成测试覆盖实际打卡→异常分钟→扣款→过账闭环（目前只有工具单测）。在该功能提交前应先更新/拆分旧夹具，并补班次异常专项薪资测试。
- [x] **P3｜半日请假按整日跳过异常，且没有节假日日历。** [shift-anomaly-payroll.util.ts](../apps/api/src/modules/hr/payroll/shift-anomaly-payroll.util.ts#L39) 只要 `workDate` 落入已批准请假区间就整日不计异常；`days=0.5` 的半日请假也会跳过当天其余上班时段的异常。此外对照仅使用 `workWeekdays` 掩码，没有法定节假日表，未手工排 OFF 的节假日会被判缺卡。建议至少在文档和 UI 中明确，或后续引入节假日/半天假精细计算。
- [x] **P3｜扣薪设置没有生效日期。** 班次异常开关、迟到/早退宽限、工作日掩码和打卡数据都是当前值；DRAFT 薪资重算会追溯改变更早月份的结果。已 POSTED 薪资不可重算，因此已过账数据不会变，但草稿期间任何历史主档/打卡变更都会影响历史月份，需操作规范或生效日期控制。

**结论：** 公式和接入链路齐全，但“按整月盲目生成缺卡”和“默认全开”在当前数据前提下会直接产生错薪，暂不具备上线条件；必须先修 P1 再谈 ✅。

## 四、跨项问题

- [x] **P2｜订金核销、CN/DN 核销没有反核销/撤销能力。** 一旦挂错目标单据，取消路径被 `paidAmount > 0` 拦住，没有反向子账与 GL 回冲接口；对财务纠错不友好。建议至少提供“反核销”操作，事务内同时回退双方 `paidAmount`、状态、应用行，并按原汇率回冲 GL（含 6603 汇差）。
- [x] **P2｜初始迁移对历史 DRAFT 数据的兼容不完整。** 除 AP 账单行外，建议统一检查其余新表/新字段对既有 DRAFT、已签发单据、软删记录的回退路径。
- [x] **P3｜文档与实现基本同步，但描述“不过账”时应明确只适用于相同汇率。** [开发笔记 · 财务 API](./dev-notes/03-api-memo/finance.md) 已写明贷借项核销“不过账”；在跨币种历史汇率不同时，这会与账龄和 GL 轧差产生歧义，修复 P1 后应同步更新文档。

## 五、上线前建议顺序

1. **修班次薪资 P1**：裁剪在职日期与未来日期；重新评估既有班次默认开关；补入职/离职/未来月/无打卡数据测试；更新冒烟旧断言。
2. **修 CN/DN 多币种核销 P1**：在核销时补 6603 汇差 GL，或先硬拦截不同汇率核销；AR/AP 两个方向都要覆盖。
3. **修银行对账候选 P2**：排除已冲销凭证及其反向凭证，补自动确认回归。
4. **修账龄 `asOf` 日终 P2**：按业务时区截断，或明确 `asOf` 为精确时间并用自然日计算；旧 `dueDate` 和 CN/DN 回退天数一并统一。
5. **补 AP 旧草稿兼容 P2**：回填或提供可恢复补行路径。
6. **补齐订金前端 P2**：SO/PO 选择、币种/汇率、展示核销明细；在此之前不要把“SO/PO 订金”视为全链路完成。
7. **再考虑反核销、节假日/半日假、建议窗口与选择性确认等增强项。**

## 六、发布与仓库状态

- 当前基线为 `c6ffd6b`，本地较 `origin/master`（`48d1113`）领先 11 个提交；后四项功能（贷借项核销、银行建议、三单匹配、班次异常）不在 `origin/master`，班次异常核心文件尚未提交。即使不考虑上述缺陷，也需要提交、推送并部署后前端才能看到后四项。
- 本报告只做质量校验，没有自动提交、没有部署、没有改动业务代码；临时 SQLite、PostgreSQL、Node/Next 和 Chrome 服务需在本次校验结束后清理。

## 七、修复结果（2026-12-29）

本轮已按上述顺序修复并复验，业务代码与测试已改动，未自动提交或部署：

- **班次薪资 P1**：薪资对照按员工 `hireDate`/`terminationDate` 裁剪，并只算到业务昨日；新增 [shift-range.util.ts](../apps/api/src/modules/hr/shifts/shift-range.util.ts) 及单测。`173439` 把既有班次迁移为关闭，服务/UI 新建班次仍默认开启；冒烟单独覆盖在职前裁剪、未来月不扣和单班次关闭。
- **贷借项汇差 P1**：CN/DN 核销按各自历史汇率计算差额并向 `6603` 过账；同时修复采购借项在非本位币下金额未折为单据币的问题。新增冒烟断言覆盖 AR/AP 两个方向的汇差凭证。
- **账龄**：`asOf` 改为按 `BUSINESS_TIMEZONE` 业务日日终截断；无 `dueDate` 与 CN/DN 的回退天数改为自然日口径，不再按毫秒差整除。
- **银行对账**：候选中同时排除冲销凭证和反向凭证；新增手工候选与建议两条回归断言。
- **AP 旧草稿**：`submitPurchaseInvoice`/`applyApprovedPurchaseInvoice` 在历史 DRAFT/PENDING 没有账单行时，按 PO 剩余可收量懒补行并重新校验；控制台空行票据的“保存行”也改为触发服务端补行。已用临时 SQLite 删除真实草稿行模拟旧数据，验证可重新提交。
- **订金前端**：控制台创建表单已接 SO/PO 选择、币种、汇率，列表补展示订单/币种/汇率，并展示核销记录。
- **核销撤销**：新增 `1734400000000-ApplicationReversals` 及 `reversed_at` 字段；客户/供应商订金及 CN/DN 核销均新增 `POST .../applications/:applicationId/reverse`，撤销时保留原记录、回退双方已付额/状态、反冲应用 GL；前端显示历史并支持撤销。账龄历史查询按 `reversed_at > asOf` 正确纳入尚未撤销的应用。
- **文档与测试**：更新中文/英文 README、DEV_NOTES、BUSINESS_FLOWS、ARCHITECTURE 与 i18n；`pnpm typecheck` 通过，API 38 个文件 251 项与 i18n 10 项单测通过；全量 SQLite 冒烟 484 步中 479 通过，剩余 5 项是既有的容量/班次/设备/假期夹具断言；无头 Chrome 加载 44 个控制台页面 0 运行时报错；PostgreSQL 上 `173433`–`173440` 八个迁移升级、回滚、重升通过，并验证既有班次迁移后 `payroll_deduct_anomalies=false`。

尚未包含在本轮的增强项：票据到期日/asOf 页面输入、节假日与半日假精细扣薪、扣薪规则生效日期、银行建议日期窗口/逐条勾选界面。当前已修复阻断与财务一致性问题，剩余项属于后续增强。

## 八、第二轮补齐（2026-12-29）

本轮继续处理第七节列出的增强项与残留风险；变更已提交并推送，API 部署到阿里云，前端由 Netlify 托管：

- **班次扣薪默认开关**：新建班次默认 `payrollDeductAnomalies=false`（服务与 UI）；控制台启用时 `window.confirm` 说明缺卡按整班扣款及数据前提，并常驻显示提示；既有班次仍由 `173439` 迁移关闭。冒烟新增 `shift-deduct-default-off`。
- **半日假与节假日**：新增租户节假日主档 `hr_holidays`（迁移 `173443`）：`GET/POST /hr-holidays`、`DELETE /hr-holidays/:id`；班次对照行 `kind/source=HOLIDAY`，薪资不计异常；人事-班次页可维护。半天假按 `days/span` 折减：仅按比例减少 `NO_PUNCH`/`MISSING_OUT` 分钟，迟到/早退不自动豁免（请假无 AM/PM 信息）；`shift-anomaly-payroll.util.spec` 覆盖。冒烟覆盖节假日报告行与薪资排除。
- **班次规则生效日期**：迁移 `173444` 新增 `work_shifts.penalty_rule_history_json`；DTO 暴露 `ruleHistory`；PUT 修改班次时间/休息/宽限/工作日/扣薪开关时按 `ruleEffectiveFrom`（默认业务今日，不得早于最新版本）追加版本，旧日期按旧版本；旧行惰性按 1970-01-01 基线。冒烟覆盖 `shift-rule-history-effective-date` 与 `shift-rule-history-preserves-earlier-month`。
- **到期日与 asOf UI**：采购/销售发票创建表单新增到期日输入，草稿行可保存到期日；账龄页新增历史截止日日期选择并支持清除，`asOf` 接受 `YYYY-MM-DD`（API 按业务时区当日 12:00 定位）。浏览器验证采购草稿保存到期日 `2031-02-03`，账龄 asOf `2026-12-28` 显示 `2026/12/28 12:00:00`。
- **银行对账建议**：控制台支持日期窗口 0–365 天（默认 3）、建议逐条勾选（默认全选，取消后确认按钮禁用并显示 0/1）、无建议规则说明；`match-suggestions` 已支持 `dateWindowDays`。保留“仅精确全额、唯一候选、不自动拆分”的限制。
- **薪资闭环与旧草稿回归**：全量冒烟扩至 500 步，新增真实打卡→异常分钟（30 迟到 + 480 缺下班卡 + 480 无打卡 = 990）→薪资行→POSTED→GL 过账；AP 账单行抽出 `resolveLegacyInvoiceLines`（有现存行优先，旧草稿空行按 PO 剩余可收量种子），新增 3 项单测。旧草稿的临时 SQLite 端到端验证已在第七节记录。
- **CN/DN 源单提示**：贷项/借项核销下拉对关联不同销售单/采购单的目标标记“⚠ 不同源单”，核销前 `confirm` 明确提示；租户 `cnDnRequireSameSource` 开启后要求源/目标订单均非空且相同（默认关）。
- **历史兼容审计**：复核 `173433`–`173444` 新增列均 nullable 或带默认值（`173439` 班次扣薪默认 false）；新表无历史行；`173441` 回填旧质检；`173438` 旧 DRAFT/PENDING 采购账单行由懒补行修复；`173447` + get/list 懒补按表头锚定回填旧已签发空行 AP 账单；`173439` 旧班次迁移关闭；`173444` 旧班次规则按基线惰性匹配；未发现其他阻断性历史兼容问题。
- **验证**：`pnpm typecheck` 通过；API 40 文件 265 项（+6）与 i18n 10 项单测通过；SQLite 全量冒烟 500 步/495 通过，剩余 5 项为既有夹具；PostgreSQL `173443`/`173444` 升级、双回滚、双重升通过；无头 Chrome 人事/账龄/发票/银行/节假日/规则生效日 UI 通过；44 路由复核中一次 dev 热更新瞬时异常已重载复测消除，其余路由无运行时错误。

保留限制（非阻断）：

- ~~半天假没有上午/下午标记~~ → **已落地（2026-12-30）**：请假 `daySession=AM|PM`（同日 `days=0.5`）；薪资异常对 AM 迟到、PM 早退最多豁免半天应勤分钟（超出仍计；缺卡按半天）；`FULL` 等比半日仍只折缺卡。
- ~~银行建议仍不支持部分金额拆分/手续费尾差~~ → **已落地（2026-12-30）**：`feeTolerance` 绝对容差建议 UNDER/OVER；OVER 确认拆分行；两阶段 1:1：先全流水全局唯一精确匹配，再用剩余候选做容差建议，精确候选并列时不回退容差；无建议原因仍为规则性说明而非逐行诊断；不自动过账手续费 GL。
- ~~CN/DN 跨源单核销仍允许，仅做界面标记和确认；未做租户硬限制~~ → **已落地（2026-12-30）**：租户 `cnDnRequireSameSource`（默认关）；开启后源/目标 SO/PO 均须非空且相同（缺源单也拒绝），控制台过滤跨源选项并提示缺源单。
- ~~薪资草稿重算仍会受后续打卡更正影响（班次规则已按日期版本化）。~~ → **已落地（2026-12-30）**：`payroll-month-lock.util` — 当月存在 DRAFT/POSTED/PARTIALLY_PAID/PAID 时冻结考勤 CRUD、排班 upsert/clear；打卡导入/设备推送对锁定月按行跳过；已批准请假/加班 cancel（及加班批准）仍仅拦 POSTED 族；删/取消 DRAFT 后解锁。
- ~~历史已签发 AP 账单无行明细（旧数据未回填）~~ → **已落地（2026-12-30）**：`ISSUED`/`PARTIALLY_PAID`/`PAID` 空行账单按表头 `totalAmount` 锚定重建行并持久化（懒补 get/list + Postgres `173447`）；不改表头/GL、不跑三单硬拦；旧草稿仍走 `resolveLegacyInvoiceLines`。
- **复核修复（2026-12-30，未发布）**：修复 `173447` 回填迁移在真实旧账单数据上读取不存在的 `purchase_order_lines.unit_price` 以及 TS 映射仍读 `line.unit_price` 的阻断缺陷（实际列/属性名为 `unitPrice`），并以两笔旧账单验证回填金额与表头一致；银行容差改为全局两阶段精确优先，UI 清除上次自动填入的金额；半天假豁免收紧为最多半天应勤分钟；CN/DN 严格模式缺源单也拒绝；AP 清行 smoke hook 仅允许非 production 且 `SILKY_SMOKE_HOOKS=1`；补齐同源冒烟测试的退货 `warehouseId`。

### 部署记录（2026-12-29）

- 后端 API：阿里云容器已加载新 `silky-erp/api:lite` 镜像并重建，健康检查通过；生产库迁移 `173440`、`173441`、`173443`、`173444` 执行成功。
- 前端：Netlify 站点自动构建并发布（生产部署 `ready`）；未构建或上传阿里云 web 镜像。
