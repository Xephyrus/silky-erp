# Silky ERP 业务流程

> 中文（默认） · [English](./BUSINESS_FLOWS_EN.md)

本文用 Mermaid 概括 Phase 1 **端到端业务状态与跨域衔接**。实现细节与 API 以 [架构](./ARCHITECTURE.md)、[开发笔记](./DEV_NOTES.md) 为准。

## 目录

1. [全域关系总览](#1-全域关系总览)
2. [统一审批](#2-统一审批)
3. [采购到付款](#3-采购到付款)
4. [销售到收款](#4-销售到收款)
5. [库存履约](#5-库存履约)
6. [质检与序列号](#6-质检与序列号)
7. [制造与委外](#7-制造与委外)
8. [财务加深](#8-财务加深)
9. [人事与薪资](#9-人事与薪资)

---

## 1. 全域关系总览

```mermaid
flowchart LR
  subgraph trading [Trading]
    RFQ[PurchaseRFQ]
    PO[PurchaseOrder]
    Quote[SalesQuote]
    SO[SalesOrder]
    PR[PurchaseReturn]
    SR[SalesReturn]
  end
  subgraph stock [Inventory]
    WH[StockLevels]
    Xfer[StockTransfer]
    STK[Stocktake]
    QI[QualityInspection]
    SN[SerialNumbers]
  end
  subgraph mfg [Manufacturing]
    BOM[BOM]
    WO[WorkOrder]
    SCO[SubcontractOrder]
    MRP[MRP]
  end
  subgraph fin [Finance]
    PI[PurchaseInvoice]
    SI[SalesInvoice]
    GL[GLJournals]
    Bank[BankRecon]
  end
  subgraph people [HR]
    Leave[LeaveRequest]
    OT[OvertimeRequest]
    Pay[PayrollRun]
  end
  Approval[ApprovalRequest]

  RFQ --> PO
  Quote --> SO
  SO -->|shortage| PO
  PO -->|receive| WH
  SO -->|ship| WH
  PO --> PR
  SO --> SR
  PR --> WH
  SR --> WH
  WO -->|issue_complete| WH
  SCO -->|issue_receive| WH
  MRP -->|DRAFT_PO| PO
  MRP -->|DRAFT_WO| WO
  WO -.->|peg| SO
  SCO -->|linked_DRAFT_PO| PO
  PO -->|receive| QI
  WO -->|complete| QI
  SCO -->|receive| QI
  WH --- SN
  PO --> PI
  SO --> SI
  PR -->|debit_note| GL
  SR -->|credit_note| GL
  PO --> Approval
  SO --> Approval
  Xfer --> Approval
  PR --> Approval
  SR --> Approval
  WO --> Approval
  SCO --> Approval
  Leave --> Approval
  OT --> Approval
  SI --> Approval
  PI --> Approval
  GL --> Approval
  Leave --> Pay
  OT --> Pay
  WO -->|labor_hours| Pay
  PI --> GL
  SI --> GL
  Bank --> GL
```

---

## 2. 统一审批

交易 / 制造 / 财务 / 人事单据共用 `ApprovalRequest`。提交后进入 `PENDING`；可按单据类型配置多步流（金额阈值、角色、指定用户；或签 ANY / 会签 ALL）。**末步批准**才执行域副作用。

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PENDING_APPROVAL: submit
  PENDING_APPROVAL --> DRAFT: reject_or_cancelPending
  PENDING_APPROVAL --> Activated: finalApprove
  note right of Activated
    PO_PR: SUBMITTED
    SO_SR: CONFIRMED
    Transfer: ISSUED
    WO_SCO: RELEASED
    Leave_OT: APPROVED
    Journal: POSTED
    Invoice_Credit_Debit: ISSUED
  end note
```

挂接单据：PO、SO、调拨、采退、销退、工单、委外、请假、加班、手录凭证、销采发票、销售贷项、采购借项。

---

## 3. 采购到付款

### 3.1 询价 → 订单 → 收货 → 账单

```mermaid
flowchart TD
  RFQ_Draft[RFQ_DRAFT] --> RFQ_Sent[RFQ_SENT]
  RFQ_Sent --> RFQ_Accepted[RFQ_ACCEPTED]
  RFQ_Accepted -->|convert| PO_Draft[PO_DRAFT]
  PO_Draft -->|submit| PO_Pending[PO_PENDING_APPROVAL]
  PO_Pending -->|approve| PO_Submitted[PO_SUBMITTED]
  PO_Submitted -->|receive| PO_Partial[PO_PARTIALLY_RECEIVED]
  PO_Partial -->|receive| PO_Received[PO_RECEIVED]
  PO_Submitted -->|receive_full| PO_Received
  PO_Received -->|create_invoice| InvDraft[PurchaseInvoice_DRAFT]
  InvDraft -->|submitApprove| InvIssued[PurchaseInvoice_ISSUED]
  InvIssued -->|payments| InvPaid[PARTIALLY_PAID_or_PAID]
```

说明：

- 收货锁定履约仓；可部分收；`unreceive` 反向出库（有 PENDING 质检或未取消账单则拦）。
- 收货可选本位币运费/杂费，按本次实际收货行分摊（`VALUE` 默认=收货数量×PO 单价权重；`QUANTITY`=收货数量权重），只并入所收物料的移动平均 `unitCost`，不改 PO 单价/金额或应付金额；PO 行记录 `receiveCostLayers`，`unreceive` 按 LIFO 回滚 `unitCost`（含运费份额；无层旧数据仅按单价回退）；不另建落地成本台账。
- 账单带行（开账数量/单价）；默认按剩余可开量（已收−已开票量）× PO 单价种子；**三单匹配 lite**：相对 PO 行已收量与单价按租户容差（数量%/单价%）硬校验，超限拦提交与批准；可部分收货后分批开；同一 PO 同时至多一张 DRAFT/`PENDING_APPROVAL`（`active_source_key` 防重，签发后释放；create 亦拦 PENDING 防重叠待审）；签发过账本位币；付款可选银行账户（缺省贷 1001）；现金付款可 `POST .../payments/:paymentId/reverse`（写 `reversed_at`、回退 `paidAmount`/状态并反冲 GL）。
- 供应商主档可设账期（净 N 天）；签发时写入账单 `dueDate`；账龄按到期日计逾期天（按 `BUSINESS_TIMEZONE` 自然日，当地午夜翻转）。

### 3.2 采购退货 → 借项

```mermaid
flowchart TD
  PR_Draft[PR_DRAFT] -->|submitApprove| PR_Submitted[PR_SUBMITTED]
  PR_Submitted -->|return_OUTBOUND| PR_Partial[PR_PARTIALLY_RETURNED]
  PR_Partial -->|return| PR_Returned[PR_RETURNED]
  PR_Submitted -->|return_full| PR_Returned
  PR_Returned -->|unreturn_partial| PR_Partial
  PR_Returned -->|unreturn_all| PR_Submitted
  PR_Partial -->|unreturn_all| PR_Submitted
  PR_Returned -->|create| DN_Draft[DebitNote_DRAFT]
  DN_Draft -->|submitApprove| DN_Issued[DebitNote_ISSUED]
  DN_Issued -->|apply_to_PI| DN_Applied[PARTIALLY_PAID_or_PAID]
  DN_Issued -->|payments| DN_Settled[PARTIALLY_PAID_or_PAID]
```

采退**不改**源 PO `receivedQuantity`。序列号跟踪料过账时 **void 删除** AVAILABLE 码；`unreturn` 按本单 OUTBOUND LIFO 回库并 **re-register** 同码（有未取消借项则拦；全冲回 → `SUBMITTED` 并清空锁仓）；关联 PO 的采退保留原 `PURCHASE_ORDER`/PO/PO 行来源，独立采退才用 `PURCHASE_RETURN`，以免原 PO 后续 `unreceive` 时按来源找不到序列号。借项须 submit→批准后签发过账。已签发借项可 `apply` 到同供应商同币种开放 PI（部分核销，抬双方 `paidAmount`；同汇率不过账，不同汇率差额过 `6603`；签发已冲 2202）。目标账单与借项采购单不同时控制台会提示确认；租户 `cnDnRequireSameSource` 开启后，源/目标订单均须非空且相同（缺源单或不同源均拒绝）。核销可撤销：写 `reversed_at`、回退双方金额并反冲 GL。

---

## 4. 销售到收款

### 4.1 报价 → 订单 → 出货 → 发票

```mermaid
flowchart TD
  Q_Draft[Quote_DRAFT] --> Q_Sent[Quote_SENT]
  Q_Sent --> Q_Accepted[Quote_ACCEPTED]
  Q_Accepted -->|convert| SO_Draft[SO_DRAFT]
  SO_Draft -->|optional_shortage_PO| LinkedPO[Linked_DRAFT_PO]
  SO_Draft -->|submit| SO_Pending[SO_PENDING_APPROVAL]
  SO_Pending -->|approve| SO_Confirmed[SO_CONFIRMED]
  SO_Confirmed -.-> NoteConf[ATP_reserve_plus_credit_check]
  SO_Confirmed -->|ship| SO_Partial[SO_PARTIALLY_SHIPPED]
  SO_Partial -->|ship| SO_Shipped[SO_SHIPPED]
  SO_Confirmed -->|ship_full| SO_Shipped
  SO_Shipped -->|create_invoice| SI_Draft[SalesInvoice_DRAFT]
  SI_Draft -->|submitApprove| SI_Issued[SalesInvoice_ISSUED]
  SI_Issued -->|payments| SI_Paid[PARTIALLY_PAID_or_PAID]
```

说明：

- 确认锁仓并 FIFO 预留；出货先释放预留再 OUTBOUND，并按 `unitCost` 过 COGS（`Dr 6402/Cr 1405`）。
- `unship` 反向入库并恢复预留；有未取消发票则拦。
- 发票可按未开票已发量分批开；同一 SO 同时至多一张 DRAFT/`PENDING_APPROVAL`（create 亦拦 PENDING）。
- 收款可选银行账户（缺省借 1001）；现金收款可 `POST .../payments/:paymentId/reverse`（写 `reversed_at`、回退 `paidAmount`/状态并反冲 GL；账龄 asOf 忽略已撤销付款）。
- 客户主档可设账期（净 N 天）；签发时写入发票 `dueDate`（可覆盖）；账龄按到期日计逾期天（按 `BUSINESS_TIMEZONE` 自然日，当地午夜翻转）。

### 4.2 销售退货 → 贷项

```mermaid
flowchart TD
  SR_Draft[SR_DRAFT] -->|submitApprove| SR_Confirmed[SR_CONFIRMED]
  SR_Confirmed -->|receive_INBOUND| SR_Partial[SR_PARTIALLY_RECEIVED]
  SR_Partial -->|receive| SR_Received[SR_RECEIVED]
  SR_Confirmed -->|receive_full| SR_Received
  SR_Received -->|unreceive_partial| SR_Partial
  SR_Received -->|unreceive_all| SR_Confirmed
  SR_Partial -->|unreceive_all| SR_Confirmed
  SR_Received -->|create| CN_Draft[CreditNote_DRAFT]
  CN_Draft -->|submitApprove| CN_Issued[CreditNote_ISSUED]
  CN_Issued -->|apply_to_SI| CN_Applied[PARTIALLY_PAID_or_PAID]
  CN_Issued -->|refunds| CN_Settled[PARTIALLY_PAID_or_PAID]
```

销退**不改**源 SO `shippedQuantity`。序列号跟踪料收货时 restore CONSUMED→AVAILABLE（关联 SO 时须匹配该 SO 出库来源）；`unreceive` 冲回入库并 re-consume（关联 SO 写回该 SO 出库来源；独立退货以 `SALES_RETURN` 为出库来源；有未取消贷项则拦；全冲回 → `CONFIRMED`，保留锁仓）。贷项须 submit→批准后签发过账。已签发贷项可 `apply` 到同客户同币种开放 SI（部分核销，抬双方 `paidAmount`；同汇率不过账，不同汇率差额过 `6603`；签发已冲 1122）。目标发票与贷项销售单不同时控制台会提示确认；租户 `cnDnRequireSameSource` 开启后，源/目标订单均须非空且相同（缺源单或不同源均拒绝）。核销可撤销：写 `reversed_at`、回退双方金额并反冲 GL。退款可选银行账户（缺省贷 1001）。

---

## 5. 库存履约

### 5.1 调拨单

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PENDING_APPROVAL: submit
  PENDING_APPROVAL --> DRAFT: reject_or_cancel
  PENDING_APPROVAL --> ISSUED: approve_issue_to_transit
  ISSUED --> PARTIALLY_RECEIVED: partial_receive
  ISSUED --> RECEIVED: receive_all
  PARTIALLY_RECEIVED --> RECEIVED: receive_rest
  RECEIVED --> PARTIALLY_RECEIVED: unreceive_partial
  RECEIVED --> ISSUED: unreceive_all
  PARTIALLY_RECEIVED --> ISSUED: unreceive_all
  PARTIALLY_RECEIVED --> PARTIALLY_RECEIVED: unissue_partial_transit
  PARTIALLY_RECEIVED --> RECEIVED: unissue_to_match_received
  ISSUED --> DRAFT: unissue_all
```

批准时源仓 FIFO → 系统在途仓 `IN_TRANSIT`；接收时在途 → 目标 DEFAULT。即时调拨 `POST /stock-transfers` 为同事务 create→issue→receive。序列号跟踪料迁转仓位，状态保持 AVAILABLE。

**冲回**：`POST .../unreceive`（目标→在途，数量≤已收）再 `POST .../unissue`（在途→源仓，数量≤发−收；`PARTIALLY_RECEIVED` 可只冲在途余量）。全量 unissue 且已收为 0 → `DRAFT`（清空 `issuedAt` 与 `receivedAt`，不自动 cancel）；全部回收后 `unreceive` 也清空 `receivedAt`。库存按原出库切片回原库位/批次；序列号按恢复切片的库位与批次逐组回迁，批次/数量不一致则 400 并回滚整单。`cancel` 仍仅限发运前（`DRAFT`/`PENDING_APPROVAL`）。无 GL / QI / 成本层。目标仓 ATP 不足（在手−预留）→ 409。

### 5.2 盘点

```mermaid
flowchart TD
  Create[Create_DRAFT] --> Count[Enter_counts]
  Count --> Submit[Submit_COUNTED]
  Submit --> Post[Post_POSTED]
  Post --> Adj[ADJUSTMENT_movements]
  Post -.-> NotePost["NonSerial refresh_system_qty / SerialTracked keep_COUNTED_snapshot"]
  Post -->|unpost| Submit
```

负差异不得使在手低于预留。序列号：`|差异|` 等量码；盘盈 register / 盘亏 consume。`unpost` 整单冲回 ADJUSTMENT 与序列号 → `COUNTED`（清空 `postedAt`；码已动或盘盈冲回 ATP 不足则拦）；`cancel` 仍仅限过账前。

### 5.3 补货 → DRAFT PO

```mermaid
flowchart LR
  Levels[Available_plus_open_PO] --> Compare{Below_reorderPoint}
  Compare -->|yes| Suggest[ReorderSuggestion]
  Suggest -->|create| DraftPO[DRAFT_PO]
```

---

## 6. 质检与序列号

### 6.1 质检 lite

适用于 `inspectionRequired` 物料：PO 收货 / WO 完工 / 委外收回后创建 PENDING 并预留 ATP；可按数量分批判定，未决数量继续 PENDING。

```mermaid
flowchart TD
  Inbound[Inbound_stock] --> Hold[QI_PENDING_plus_ATP_reserve]
  Hold -->|partial_pass_release_ATP| Hold
  Hold -->|partial_fail_release_ATP_and_OUTBOUND_scrap| Hold
  Hold -->|all_decided_no_rejects| Passed[QI_PASSED]
  Hold -->|all_decided_no_accepts| Failed[QI_FAILED]
  Hold -->|accepted_and_rejected| Partial[QI_PARTIALLY_PASSED]
  Hold -->|serialTracked_fail| ConsumeSN[SN_CONSUMED]
  Passed -->|undo_pass| Hold
  Failed -->|undo_fail| Hold
  Partial -->|undo_pass_or_undo_fail| Hold
```

通过释放本次数量对应的预留并累计 `acceptedQuantity`；勾选让步接收的通过数量另计 `concessionQuantity`。不通过释放对应预留、消耗所选序列号（CONSUMED）并按质检单原始库位/批次出库报废，累计 `rejectedQuantity`。全部判定后：无拒收→PASSED；无放行→FAILED；两者皆有→PARTIALLY_PASSED。序列号每次按数量传本次码，`serial_decisions_json` 记录 ACCEPTED/REJECTED，原 `serialNumbers` 保留全部挂码。每次判定追加 `decision_layers_json`（数量/让步/序列号）。

**冲回**：`POST .../undo-pass` / `.../undo-fail` 按对应 action 的决策层 **LIFO** 回退（互不阻塞）。`undo-pass` 要求放行码仍在原库位 AVAILABLE，并重新 `reserve` ATP（可用不足 409）；`undo-fail` 恢复序列号、INBOUND 冲报废并重新预留。让步数量随被冲 pass 层精确回退。无决策层的历史单禁止冲回。冲回后若再现 PENDING，继续硬拦源单 `unreceive`/`uncomplete`。

PO 存在 PENDING 质检时禁止 `unreceive`；WO/SCO 存在 PENDING 质检时禁止对应 `uncomplete`/`unreceive`。

### 6.2 序列号 lite

```mermaid
stateDiagram-v2
  [*] --> AVAILABLE: register
  AVAILABLE --> CONSUMED: ship_woScoIssue_adjustMinus_stocktakeMinus_qiFail
  CONSUMED --> AVAILABLE: unship_unissue_salesReturn_or_woScoCancel
  AVAILABLE --> [*]: void_unreceive_or_purchaseReturn
  AVAILABLE --> AVAILABLE: transfer_relocate_warehouse
```

| 动作                                                       | SN 效果                            |
| ---------------------------------------------------------- | ---------------------------------- |
| PO 收货 / 正调整 / WO·SCO 成品入库 / 盘点盘盈              | 登记 AVAILABLE                     |
| SO 出货 / WO·SCO 组件发料 / 负调整 / 盘点盘亏 / 质检 fail  | CONSUMED                           |
| 采购退货过账 / PO unreceive                                | void 删除（可再入库）；采退 `unreturn` re-register |
| 销售退货收货 / SO unship / **WO·SCO unissue / 取消已发料** | restore AVAILABLE；销退 `unreceive` re-consume     |
| 仓间调拨                                                   | 迁仓，仍为 AVAILABLE               |
| 倒冲领料                                                   | 序列号组件禁止（须先显式发料带码） |

---

## 7. 制造与委外

### 7.1 工单

```mermaid
flowchart TD
  BOM[Active_BOM] --> WO_Draft[WO_DRAFT]
  Routing[Active_Routing] -.->|snapshot_ops| WO_Draft
  WO_Draft -->|submitApprove| WO_Released[WO_RELEASED]
  WO_Released -->|optional_kit_lock| Kit[Reserved_components]
  WO_Released -->|issue| WO_Progress[WO_IN_PROGRESS]
  WO_Progress -->|unissue| WO_Released
  WO_Progress -->|op_report_DONE| Ops[All_ops_DONE]
  Ops -->|op_uncomplete| WO_Progress
  Ops -->|complete_INBOUND| WO_Done[WO_COMPLETED]
  WO_Done -->|uncomplete_FG| WO_Progress
  WO_Progress -->|scrap| WO_Scrap[WO_COMPLETED_with_scrap]
  WO_Scrap -->|unscrap| WO_Progress
```

要点：

- 齐套：`kit-status` / `kit-lock`（头 `kitLocked` 标记；发料后仍算锁定）；`issue.requireKit` 未齐套拦领料；**退料时若仍 kitLocked 则按回冲切片重新预留**（同 SO unship）。
- 领料 `Dr 1403/Cr 6401`；完工 `Dr 1405/Cr 1403` 并加权 `unitCost`（每次完工按数量/释放额追加 `completedCostLayers` 成本层，并累计 `completedCostAmount`）；报废 `Dr 6401/Cr 1403`（追加 `scrapedCostLayers` 并累计 `scrapedCostAmount`）。
- **冲回完工**（`POST .../uncomplete`，qty≤已完工）：PENDING 质检硬拦；void 序列号 + 冲 FG 入库；`Dr 1403/Cr 1405` 按 `completedCostLayers` 后进先出恢复被冲数量对应的 WIP 并反加权 `unitCost`（零成本层也有效）；仍有未结计划量→`IN_PROGRESS`（不自动 kit-lock）。不自动退料。仅成本层覆盖的完工数量可冲回；迁移前历史完工/超出覆盖数量不可冲（不再以金额 0 判断）。纠错链：`uncomplete`→（可选）`unissue`→`cancel`。
- **冲回报废**（`POST .../unscrap`，qty≤已报废）：无 FG/序列号/QI；`Dr 1403/Cr 6401` 按 `scrapedCostLayers` 后进先出恢复被冲数量对应的 WIP（零成本层也有效）；仍有未结计划量→`IN_PROGRESS`（不自动 kit-lock）。不自动退料。仅成本层覆盖的报废数量可冲回；迁移前历史报废/超出覆盖数量不可冲。纠错链：`unscrap`→（可选）`unissue`→`cancel`。
- `serialTracked` 组件领料须 `lines[].serialNumbers`（同 SO 出货 → CONSUMED）；库存按选中序列号所在库位/批次精确扣减；`POST .../unissue` 按所选序列号库位/批次精确回冲（与发料对称）；取消逆向恢复同切片；倒冲对序列号组件拒绝。
- **部分退料**（`unissue`，完工/报废前）：按行退已领量 + 序列号 restore + 按发料成本层 `issuedWipLayers` 后进先出冲材料 WIP（零成本层明确冲 0；仅无快照旧数据对未覆盖数量回退当前 firm PO 价）；无已领且无 DONE 工序时回到 RELEASED。
- **撤销工序报工**（`operations/:opId/uncomplete`，完工/报废前）：DONE→PENDING，冲人工 WIP（`work_order_labor_reverse` Dr 6602/Cr 1403）。
- 已领料取消：冲回库存 + WIP，并 `restoreAll` 发料序列号 → AVAILABLE（同 SO unship）。发布前无序列号出库记录的旧工单允许取消（缺失记录不阻塞，只恢复存在的记录；恢复数量超过已发数量仍报错）。
- 可选钉扎销售行；可选 `backflush`（非序列号件；仅 `true` 开启，字符串 `"false"` 不会误触发）。
- 产能 APS：FORWARD/BACKWARD + 拆分 + 换型矩阵 / `objective`。

### 7.2 委外加工 lite

```mermaid
flowchart TD
  SCO_Draft[SCO_DRAFT] -->|submitApprove| SCO_Released[SCO_RELEASED]
  SCO_Released -->|create| LinkedPO[Linked_DRAFT_PO_AP_only]
  SCO_Released -->|issue_components| SCO_Progress[SCO_IN_PROGRESS]
  SCO_Progress -->|unissue| SCO_Released
  SCO_Progress -->|receive_FG_plus_fee| SCO_Done[SCO_COMPLETED]
  SCO_Done -->|unreceive_FG| SCO_Progress
  LinkedPO -->|invoice_only| AP[PurchaseInvoice]
```

关联 PO **禁止普通收货**（避免二次入库）；仅推进已收量供开票。
**冲回收回**（`POST .../unreceive`）：同 WO 冲 FG/序列号/WIP/`unitCost`（按 `completedCostLayers` 后进先出恢复被冲收货的 WIP，零成本层也有效），另冲加工费 `Dr 6401/Cr 1403`，并回退关联 PO `receivedQuantity`（有未取消 PI 则硬拦）。仅成本层覆盖的收回数量可冲回；历史收回/超出覆盖数量不可冲。不自动退料。
**部分退料**（`unissue`，收回前）：退组件 + 序列号 restore + 冲材料 WIP；无已发回到 RELEASED。
已发料、未收回时可取消：退料 + 序列号 restore + 冲 WIP，并取消关联 DRAFT PO。

### 7.3 MRP

```mermaid
flowchart TD
  Demand[Manual_FG_or_open_WO_SO] --> Explode[BOM_explode_LEAF_or_STOP_AT_MAKE]
  Explode --> Net[Net_vs_ATP_open_PO_and_planned_WO]
  Net -->|buy_parts| DraftPO[Create_DRAFT_PO]
  Net -->|make_parts| DraftWO[Create_DRAFT_WO]
```

说明：有活动 BOM 的自制件走 `POST /mrp/work-orders`；外购件走 `POST /mrp/purchase-orders`。DRAFT / PENDING_APPROVAL 工单未完工量计入分层净算供应（与 DRAFT PO 对称）；组件领料需求仍仅统计 RELEASED / IN_PROGRESS。

---

## 8. 财务加深

### 8.1 手录凭证与期间

```mermaid
flowchart TD
  J_Draft[Journal_DRAFT] -->|submitApprove| J_Posted[Journal_POSTED]
  J_Posted -->|reverse| J_Reversal[Reversal_POSTED]
  PeriodOpen[Period_OPEN] -->|close| PeriodClosed[Period_CLOSED]
  PeriodClosed -->|reopen| PeriodOpen
  MonthEnd[Month_end_PL] -->|to_3103| RetainedYTD["本年利润"]
  YearEnd[Year_end] -->|3103_to_3104| RetainedEarn["未分配利润"]
```

关账拦该月 `entryDate` 过账；月结不自动软关账。

### 8.2 银行对账

```mermaid
flowchart TD
  Stmt[BankStatement_DRAFT] -->|import_CSV_TSV| Lines[Statement_lines]
  Lines -->|suggest_exact_amount_date| Suggestions[Match_suggestions]
  Suggestions -->|confirm_matches| Matched[Matched_open_amounts]
  Lines -->|match_partial| Matched
  Matched -->|complete| Recon[RECONCILED]
  Recon -->|reopen| Stmt
```

- 建议勾对：未匹配行与候选按同号 + `|txnDate−entryDate|≤dateWindowDays`（默认 3）一对一；分两阶段建议：先为所有流水保留全局唯一精确匹配，再对剩余流水用剩余候选按可选 `feeTolerance` 绝对容差匹配（UNDER：银行净额小于凭证开放额；OVER：银行含费大于开放额，确认时传 `amount` 拆分行），早期容差建议不抢占后续精确匹配；歧义跳过（精确候选并列时不回退容差）；控制台可调日期窗口与容差并逐条勾选后 `confirm-matches`；OVER 拆分后的手续费余行需手挂凭证或不匹配（不自动过账手续费）。

### 8.3 汇兑与现金流

- 外币 AR/AP / 外币现金：月末重估 ↔ `6603`。
- 现金流：直接法 / 间接法 + 科目分类主档。

### 8.4 预收 / 预付订金

```mermaid
flowchart LR
  Recv[Receive_or_pay_advance] -->|Dr_bank_Cr_2203_or_Dr_1123_Cr_bank| GL[GL]
  Apply[Apply_to_SI_or_PI] -->|Dr_2203_Cr_1122_or_Dr_2202_Cr_1123| GL
  Apply -->|bump_paidAmount| Inv[SI_or_PI]
```

- 创建即过账（无审批）：客户预收 `Dr bank|1001 / Cr 2203`；供应商预付 `Dr 1123 / Cr bank|1001`。
- 核销到已开立 SI/PI：冲预收/预付并抬 `paidAmount`（可至 `PARTIALLY_PAID`/`PAID`）；不经银行。外币核销分别使用订金与发票/账单的历史汇率，差额计入 `6603` 汇兑损益（客户：借/贷 6603；供应商：贷/借 6603）。
- 仅未核销可 cancel（反冲订金凭证）。客户未核销预收抵减信用占用（开放 AR 净额）。

---

## 9. 人事与薪资

### 9.1 请假 / 加班

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: submit_plus_ApprovalPENDING
  SUBMITTED --> DRAFT: reject_or_cancelPending
  SUBMITTED --> APPROVED: finalApprove
  APPROVED --> [*]: cancel_with_balance_restore
```

有额度类型：批准扣减，已批 cancel 退回；`UNPAID` 不走额度。

### 9.2 考勤与班次

```mermaid
flowchart LR
  Device[Punch_device_ingest] --> Events[punch_events]
  Import[CSV_JSON_import] --> Events
  Events -->|upsert_if_empty| Day[Attendance_PRESENT]
  Roster[Shift_roster] --> Report[Shift_report]
  DefaultShift[Employee_defaultShift] --> Report
  Events --> Report
  Report -->|payrollDeductAnomalies| Payroll[Payroll_gross_deduct]
```

班次主档 `payrollDeductAnomalies`（新建默认关；既有班次迁移关闭；启用需控制台确认）：迟到/早退按分钟、缺卡/`MISSING_OUT` 按应勤分钟，× `base/21.75/8/60` 扣应发；全额批准请假日和已登记节假日跳过；请假 `daySession=AM|PM`（同日且 `days=0.5`）的迟到/早退最多豁免半天应勤分钟（超出部分仍计异常），缺卡/缺下班卡按半班计；`FULL` 且不足整日的等比半日仍只折缺卡分钟、迟到/早退照计。班次规则按生效日期保留历史版本（修改规则字段时从 `ruleEffectiveFrom` 起追加，历史日期按旧版本）；薪资只在员工在职区间内、且截至业务昨日计算，未来/当日未完成不计缺卡。

当月存在 DRAFT/POSTED/PARTIALLY_PAID/PAID 薪资运行时，考勤日记录与排班写入被拒绝；打卡导入/设备推送对锁定月按行跳过（其它月仍写入）。删除或取消 DRAFT 后解锁。已批准请假/加班的 cancel 仍仅在 POSTED 族月份拦截。

### 9.3 月薪

```mermaid
flowchart TD
  Accrue[Ensure_leave_balances] --> Calc[Payroll_recalculate]
  ShiftAnomaly[Shift_anomaly_minutes] --> Calc
  Calc --> Freeze[Freeze_attendance_punch_roster]
  Calc --> Post[post_GL_mapped]
  Post --> Partial[payout_partial_net]
  Partial --> Paid[PARTIALLY_PAID_or_PAID]
  Paid -->|reversePayout_LIFO| Partial
  Partial -->|reversePayout_LIFO| Post
  Post -->|unpost| Calc
```

应发含底薪、加班、WO 生产工时、计件、提成；扣无薪假与班次异常（开启扣薪的班次）；再扣个人社保公积金得实发；`DRAFT` 起冻结该月考勤/打卡/排班以免重算漂移；`post` 借费用 / 贷应付职工与社保；`payout` 按实发部分出款（凭证 `payroll_run_payout` / `{runId}#{seq}`）。

**冲回出款**（`POST .../payouts/:seq/reverse`）：仅 LIFO（须为当前最大未冲序号）；反冲对应出款凭证并回退 `paidAmount`；清零后回到 `POSTED` 并清空 `paidAt`。序号只增不减。

**撤销过账**（`POST .../unpost`）：仅 `POSTED` 且 `paidAmount=0`；反冲当前计提凭证 `payroll_run` → `DRAFT`（保留 `activePeriodKey`，考勤锁仍在；firm 锁解除。cancel DRAFT 才解锁月份）。首次过账仍用裸 `runId` 作为 `sourceId`；`unpost` 后重新 `post` 递增 `accrualEventSeq` 并以 `{runId}#{seq}` 生成新的应计凭证（旧凭证与冲销凭证保留），后续冲回/重过账继续递增，避免复用已冲销凭证的幂等键而漏记应计。

---

## 相关文档

- [架构](./ARCHITECTURE.md) — 模块边界与领域约定
- [开发笔记](./DEV_NOTES.md) — 目录；API 表见 [第 3 章](./dev-notes/03-api-memo.md)，本地坑见 [第 2 章](./dev-notes/02-local-run.md)
- [部署](./DEPLOYMENT.md) — Docker / CI
