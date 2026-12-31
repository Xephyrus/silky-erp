# Silky ERP business flows

> [中文](./BUSINESS_FLOWS.md) · English

Mermaid overview of Phase 1 **end-to-end statuses and cross-domain links**. Implementation and APIs: [Architecture](./ARCHITECTURE_EN.md), [Dev notes](./DEV_NOTES_EN.md).

## Contents

1. [Domain overview](#1-domain-overview)
2. [Shared approval](#2-shared-approval)
3. [Procure-to-pay](#3-procure-to-pay)
4. [Order-to-cash](#4-order-to-cash)
5. [Inventory fulfillment](#5-inventory-fulfillment)
6. [Quality and serials](#6-quality-and-serials)
7. [Manufacturing and subcontract](#7-manufacturing-and-subcontract)
8. [Finance deepen](#8-finance-deepen)
9. [HR and payroll](#9-hr-and-payroll)

---

## 1. Domain overview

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

## 2. Shared approval

Trading / manufacturing / finance / HR docs share `ApprovalRequest`. Submit → `PENDING`; multi-step flows (amount threshold, roles, users; ANY/ALL). **Final approve** runs domain side effects.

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

Covered docs: PO, SO, transfer, purchase/sales return, work order, subcontract, leave, OT, manual journal, sales/purchase invoice, sales credit note, purchase debit note.

---

## 3. Procure-to-pay

### 3.1 RFQ → PO → receive → invoice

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

Notes:

- First receive locks warehouse; partial OK; `unreceive` reverses (blocked by PENDING QI or active invoice).
- Receive may include optional base-currency freight/other charges allocated across the lines actually received (`VALUE` default = received qty × PO unitPrice weight; `QUANTITY` = received qty weight) and blended only into the items' moving-average `unitCost`; PO prices/amounts and AP amounts are unchanged; PO lines store `receiveCostLayers` so `unreceive` LIFO-rolls back `unitCost` (including landed share; legacy lineless layers fall back to unit price only); no separate landed-cost ledger.
- Invoices have lines (billed qty/price); default seed = remaining receivable (received − already billed) × PO unit price; **three-way match lite** hard-checks vs PO received qty/price using tenant qty%/price% tolerances on submit and approve; segment invoices after later receives; one DRAFT/`PENDING_APPROVAL` per PO at a time (`active_source_key` released after issue; create also blocks PENDING); issue posts in base currency.
- Payments may optionally select a bank account (default credit GL 1001); cash payments may `POST .../payments/:paymentId/reverse` (`reversed_at`, restore `paidAmount`/status, reverse GL).
- Vendor master may set payment terms (net N days); issue stamps bill `dueDate`; aging uses days past due in `BUSINESS_TIMEZONE` calendar days, rolling at local midnight.

### 3.2 Purchase return → debit note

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
  DN_Issued -->|payments| DN_Settled[PARTIALLY_PAID_or_PAID]
```

Does **not** change PO `receivedQuantity`. Serial-tracked lines **void** AVAILABLE codes on post; `unreturn` LIFO-reverses this return’s OUTBOUND and **re-registers** the same codes (blocked by any non-cancelled debit note; full reverse → `SUBMITTED` and clears locked warehouse). Returns linked to a PO keep the original `PURCHASE_ORDER`/PO/PO-line provenance so a later PO `unreceive` still matches those serials; standalone returns use `PURCHASE_RETURN`. Debit notes require submit→approve before issue/GL. Issued debit notes may `apply` onto a same-vendor same-currency open PI (partial; bumps both `paidAmount`; same historical rate = no GL, different rates post the FX difference to `6603`). A different PO on the target bill is confirmed in the console; when tenant `cnDnRequireSameSource` is on, both source orders must be set and equal (missing or different ids are rejected). Applications can be reversed with `reversed_at` and GL reversal.

---

## 4. Order-to-cash

### 4.1 Quote → SO → ship → invoice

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

Confirm reserves ATP; ship releases then OUTBOUND + COGS at `unitCost`. Invoices may split on unbilled shipped qty; one DRAFT/`PENDING_APPROVAL` per SO at a time (create also blocks PENDING). Receipts may optionally select a bank account (default debit GL 1001); cash receipts may `POST .../payments/:paymentId/reverse` (`reversed_at`, restore `paidAmount`/status, reverse GL; aging asOf ignores reversed payments). Customer master may set payment terms (net N days); issue stamps invoice `dueDate` (overridable); aging uses days past due in `BUSINESS_TIMEZONE` calendar days, rolling at local midnight.

### 4.2 Sales return → credit note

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

Does **not** change SO `shippedQuantity`. Serial receive restores CONSUMED→AVAILABLE (linked SO must match outbound source); `unreceive` reverses inbound and re-consumes (linked SO restores that SO outbound source; standalone uses `SALES_RETURN`; blocked by any non-cancelled credit note; full reverse → `CONFIRMED`, warehouse lock kept). Credit notes require submit→approve before issue/GL. Issued CN may `apply` onto same-customer same-currency open SI (partial; bumps both `paidAmount`; same historical rate = no GL, different rates post the FX difference to `6603`; issue already credited 1122). A different SO on the target invoice is confirmed in the console; when tenant `cnDnRequireSameSource` is on, both source orders must be set and equal (missing or different ids are rejected). Applications can be reversed with `reversed_at` and GL reversal. Refunds may optionally select a bank account (default credit GL 1001).

---

## 5. Inventory fulfillment

### 5.1 Transfer order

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

Approve: source FIFO → `IN_TRANSIT`; receive: transit → dest DEFAULT. Instant transfer wraps create→issue→receive. Serials relocate while AVAILABLE.

**Reverse**: `POST .../unreceive` (dest → transit, qty ≤ received) then `POST .../unissue` (transit → source, qty ≤ shipped − received; on `PARTIALLY_RECEIVED` leftover transit only is allowed). Full unissue with received=0 → `DRAFT` (clears `issuedAt` and `receivedAt`; does not auto-cancel); fully unreceiving also clears `receivedAt`. Stock returns to the original bin/lot slices; serials are moved back group by group to the matching slice bin and lot, and any lot/quantity mismatch → 400 with the whole transaction rolled back. `cancel` remains pre-issue only (`DRAFT`/`PENDING_APPROVAL`). No GL / QI / cost layers. Dest ATP shortfall (on-hand − reserved) → 409.

### 5.2 Stocktake

```mermaid
flowchart TD
  Create[Create_DRAFT] --> Count[Enter_counts]
  Count --> Submit[Submit_COUNTED]
  Submit --> Post[Post_POSTED]
  Post --> Adj[ADJUSTMENT_movements]
  Post -.-> NotePost["NonSerial refresh_system_qty / SerialTracked keep_COUNTED_snapshot"]
  Post -->|unpost| Submit
```

Negative variance cannot go below reserved. Serial: equal codes for `|variance|` (plus register / minus consume). `unpost` fully reverses ADJUSTMENT + serials back to `COUNTED` (clears `postedAt`; blocked if serials moved or plus-unpost ATP short); `cancel` remains pre-post only.

### 5.3 Reorder → DRAFT PO

```mermaid
flowchart LR
  Levels[Available_plus_open_PO] --> Compare{Below_reorderPoint}
  Compare -->|yes| Suggest[ReorderSuggestion]
  Suggest -->|create| DraftPO[DRAFT_PO]
```

---

## 6. Quality and serials

### 6.1 Quality lite

For `inspectionRequired`: after PO receive / WO complete / SCO receive → PENDING + ATP hold; decisions can be made in partial quantities while the undecided quantity stays PENDING.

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

Pass releases the reserve for the decided quantity and accumulates `acceptedQuantity`; passing with concession also accumulates `concessionQuantity`. Fail releases that reserve, consumes the selected serials (CONSUMED) and scraps OUTBOUND from the QI's original bin/lot, accumulating `rejectedQuantity`. Once fully decided: no rejects → PASSED; no accepts → FAILED; both → PARTIALLY_PASSED. For serial items each decision supplies codes matching its quantity; `serial_decisions_json` records ACCEPTED/REJECTED while original `serialNumbers` keeps all held codes. Each decision appends a `decision_layers_json` layer (qty / concession / serials).

**Undo**: `POST .../undo-pass` / `.../undo-fail` reverse that action’s layers **LIFO** (independent). `undo-pass` requires accepted serials still AVAILABLE at the QI bin/lot and re-`reserve`s ATP (409 if insufficient); `undo-fail` restores serials, INBOUND-reverses scrap, then re-reserves. Concession qty rolls back exactly from undone pass layers. Legacy rows without layers cannot undo. Returning to PENDING again blocks source `unreceive`/`uncomplete`.

PENDING QI blocks PO `unreceive` and WO/SCO `uncomplete`/`unreceive`.

### 6.2 Serial lite

```mermaid
stateDiagram-v2
  [*] --> AVAILABLE: register
  AVAILABLE --> CONSUMED: ship_woScoIssue_adjustMinus_stocktakeMinus_qiFail
  CONSUMED --> AVAILABLE: unship_unissue_salesReturn_or_woScoCancel
  AVAILABLE --> [*]: void_unreceive_or_purchaseReturn
  AVAILABLE --> AVAILABLE: transfer_relocate_warehouse
```

| Action                                                                 | SN effect                                                  |
| ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| PO receive / +adjust / WO·SCO FG / stocktake plus                      | register AVAILABLE                                         |
| SO ship / WO·SCO component issue / −adjust / stocktake minus / QI fail | CONSUMED                                                   |
| Purchase return / PO unreceive                                         | void delete; PR `unreturn` re-registers                    |
| Sales return / SO unship / **WO·SCO unissue / cancel after issue**     | restore AVAILABLE; SR `unreceive` re-consumes              |
| WH transfer                                                            | relocate, stay AVAILABLE                                   |
| Backflush                                                              | serial-tracked components blocked (issue with codes first) |

---

## 7. Manufacturing and subcontract

### 7.1 Work order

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

Kit-status/lock (header `kitLocked` survives issue); unissue re-reserves returned slices while kit-locked (SO unship style); issue/complete GL WIP/FG (each complete appends a `completedCostLayers` layer of quantity + released amount and accumulates `completedCostAmount`); scrap writes off WIP (`Dr 6401/Cr 1403`, appends `scrapedCostLayers` and accumulates `scrapedCostAmount`); `serialTracked` components need `lines[].serialNumbers` on issue (CONSUMED like SO ship; stock is deducted from the selected serial's exact bin/lot slice; `POST .../unissue` reverses the selected serials’ exact bin/lot slices (same as issue); cancel reverses the same slices; backflush blocked). **FG uncomplete** (`POST .../uncomplete`, qty ≤ completed): PENDING QI blocks; void serials + reverse FG inbound; restore WIP LIFO from `completedCostLayers` layers for the reversed quantity (`Dr 1403/Cr 1405`, explicit zero-cost layers reverse zero) and unblend `unitCost`; remaining open planned qty → `IN_PROGRESS` (no auto kit-lock). Does not auto-unissue. Only quantity covered by cost layers can be reversed; legacy completions or quantities beyond coverage cannot (no longer decided by amount 0). Correction chain: `uncomplete` → (optional) `unissue` → `cancel`. **Scrap unscrap** (`POST .../unscrap`, qty ≤ scraped): no FG/serial/QI; restore WIP LIFO from `scrapedCostLayers` (`Dr 1403/Cr 6401`, explicit zero-cost layers reverse zero); remaining open planned qty → `IN_PROGRESS` (no auto kit-lock). Does not auto-unissue. Only quantity covered by cost layers can be reversed; legacy scraps or quantities beyond coverage cannot. Correction chain: `unscrap` → (optional) `unissue` → `cancel`. **Partial unissue** (before complete/scrap): return issued qty + restore serials + reverse material WIP LIFO from line `issuedWipLayers` cost batches (an explicit zero-cost batch reverses zero; only a legacy quantity with no snapshot at all falls back to the current firm PO price); status returns to RELEASED when no issued qty and no DONE ops remain. **Op uncomplete** (before FG complete/scrap): DONE→PENDING and reverse labor WIP (`work_order_labor_reverse` Dr 6602/Cr 1403). Cancel-after-issue restores issued serials → AVAILABLE. Legacy pre-upgrade work orders without serial outbound records may still cancel (missing records do not block; only restoring more serials than issued is rejected). Optional SO peg and `backflush` (non-serial; only `true` enables it — the string `"false"` must not trigger it); APS FORWARD/BACKWARD + changeover.

### 7.2 Subcontract lite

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

Linked PO: **no normal receive** (AP qty only). **FG unreceive** (`POST .../unreceive`): same as WO FG reverse (restore WIP LIFO from `completedCostLayers` layers; explicit zero-cost layers are reversible; legacy receipts or quantities beyond layer coverage are blocked) plus fee reverse (`Dr 6401/Cr 1403`) and roll back linked PO `receivedQuantity` (active PI blocks, same as PO unreceive). Does not auto-unissue. **Partial unissue** (before receive): return components + restore serials + reverse material WIP; RELEASED when nothing remains issued. Cancel after issue (before receive) returns components + restores serials + reverses WIP and cancels the linked DRAFT PO.

### 7.3 MRP

```mermaid
flowchart TD
  Demand[Manual_FG_or_open_WO_SO] --> Explode[BOM_explode_LEAF_or_STOP_AT_MAKE]
  Explode --> Net[Net_vs_ATP_open_PO_and_planned_WO]
  Net -->|buy_parts| DraftPO[Create_DRAFT_PO]
  Net -->|make_parts| DraftWO[Create_DRAFT_WO]
```

Buy lines → `POST /mrp/purchase-orders`; make-parts (active BOM) → `POST /mrp/work-orders`. DRAFT / PENDING_APPROVAL unfinished FG counts as planned supply (mirrors DRAFT PO); component demand still only from RELEASED / IN_PROGRESS.

---

## 8. Finance deepen

### 8.1 Journals and periods

```mermaid
flowchart TD
  J_Draft[Journal_DRAFT] -->|submitApprove| J_Posted[Journal_POSTED]
  J_Posted -->|reverse| J_Reversal[Reversal_POSTED]
  PeriodOpen[Period_OPEN] -->|close| PeriodClosed[Period_CLOSED]
  PeriodClosed -->|reopen| PeriodOpen
  MonthEnd[Month_end_PL] -->|to_3103| RetainedYTD[Current_year_earnings]
  YearEnd[Year_end] -->|3103_to_3104| RetainedEarn[Retained_earnings]
```

### 8.2 Bank recon

```mermaid
flowchart TD
  Stmt[BankStatement_DRAFT] -->|import_CSV_TSV| Lines[Statement_lines]
  Lines -->|suggest_exact_amount_date| Suggestions[Match_suggestions]
  Suggestions -->|confirm_matches| Matched[Matched_open_amounts]
  Lines -->|match_partial| Matched
  Matched -->|complete| Recon[RECONCILED]
  Recon -->|reopen| Stmt
```

- Suggestions: unmatched lines ↔ candidates by same sign + `|txnDate−entryDate|≤dateWindowDays` (default 3), unique 1:1; two-phase suggestions: globally unique exact matches are reserved for all lines first, then remaining lines try remaining candidates with optional absolute `feeTolerance` (UNDER: bank less than open; OVER: bank exceeds open — confirm passes `amount` and splits the bank line), so an earlier tolerance suggestion never takes a later exact match; ambiguous skipped (ties on exact candidates do not fall back to tolerance); the console can adjust the date window and fee tolerance and pick suggestions individually (all preselected) before `confirm-matches`. OVER fee remainders need a manual fee journal or stay unmatched (no auto fee GL).

### 8.3 FX and cash flow

- Month-end FX revaluation for open foreign AR/AP and foreign cash ↔ `6603`.
- Cash-flow direct/indirect + account mapping master.

### 8.4 Customer / vendor advances

```mermaid
flowchart LR
  Recv[Receive_or_pay_advance] -->|Dr_bank_Cr_2203_or_Dr_1123_Cr_bank| GL[GL]
  Apply[Apply_to_SI_or_PI] -->|Dr_2203_Cr_1122_or_Dr_2202_Cr_1123| GL
  Apply -->|bump_paidAmount| Inv[SI_or_PI]
```

- Create posts immediately (no approval): customer advance `Dr bank|1001 / Cr 2203`; vendor advance `Dr 1123 / Cr bank|1001`.
- Apply to issued SI/PI: clear unearned/prepaid and bump invoice `paidAmount` (to `PARTIALLY_PAID`/`PAID`); no bank movement. Foreign-currency applications use the advance rate for 2203/1123 and the invoice/bill rate for AR/AP; the base difference posts to 6603 FX loss/gain (customer: Dr/Cr 6603; vendor: Cr/Dr 6603).
- Cancel only when unapplied (reverses advance journal). Unapplied customer advances reduce credit exposure (open AR net).

---

## 9. HR and payroll

### 9.1 Leave / OT

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: submit_plus_ApprovalPENDING
  SUBMITTED --> DRAFT: reject_or_cancelPending
  SUBMITTED --> APPROVED: finalApprove
  APPROVED --> [*]: cancel_with_balance_restore
```

### 9.2 Attendance and shifts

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

Work-shift `payrollDeductAnomalies` (new shifts default off; existing shifts migrate off; enabling requires console confirmation): late/early by minutes, `NO_PUNCH`/`MISSING_OUT` by expected minutes, × `base/21.75/8/60` off gross; fully approved leave days and registered holidays are skipped; leave `daySession=AM|PM` (same day and `days=0.5`) waives late/early only up to half of expected minutes (any excess remains billable) and bills missing punches at half expected; `FULL` proportional half-days still only prorate missing-punch minutes and keep late/early billable. Penalty rules are effective-dated: changing rule fields appends a version from `ruleEffectiveFrom` and historical dates keep the old version. Payroll compares only within employment dates and through business yesterday, so future/incomplete days do not deduct.

While a DRAFT/POSTED/PARTIALLY_PAID/PAID payroll run exists for the month, attendance-day and roster writes are rejected; punch import/device ingest soft-skips locked-month rows (other months still write). Deleting or cancelling a DRAFT unlocks the month. Approved leave/OT cancel still only blocks POSTED-family months.

### 9.3 Monthly payroll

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

Gross includes base, OT, WO production, piece, commission; deduct unpaid leave and shift anomalies (deduct-enabled shifts); then employee SI/HF → net; from `DRAFT` the month freezes attendance/punch/roster so recalculate does not drift; `post` Dr expense / Cr wages+social; `payout` partial net (`payroll_run_payout` / `{runId}#{seq}`).

**Reverse payout** (`POST .../payouts/:seq/reverse`): LIFO only (must be the highest still-active seq); reverses that payout journal and decreases `paidAmount`; when cleared → `POSTED` and `paidAt` null. Seq never decreases.

**Unpost** (`POST .../unpost`): only `POSTED` with `paidAmount=0`; reverses the current accrual `payroll_run` → `DRAFT` (keeps `activePeriodKey` so attendance lock remains; firm lock lifts. Cancel DRAFT to unlock the month). The initial posting keeps the bare `runId` as `sourceId`; a `post` after `unpost` increments `accrualEventSeq` and posts a new accrual under `{runId}#{seq}` (old accrual and its reversal remain), and each later reversal/repost keeps incrementing, so the idempotent journal key never suppresses a re-accrual.

---

## Related docs

- [Architecture](./ARCHITECTURE_EN.md)
- [Dev notes](./DEV_NOTES_EN.md) — index; API tables in [ch.3](./dev-notes-en/03-api-memo.md), local pitfalls in [ch.2](./dev-notes-en/02-local-run.md)
- [Deployment](./DEPLOYMENT_EN.md)
