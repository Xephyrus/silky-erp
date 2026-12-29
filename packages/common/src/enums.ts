export enum StockMovementType {
  INBOUND = 'INBOUND',
  OUTBOUND = 'OUTBOUND',
  ADJUSTMENT = 'ADJUSTMENT',
  TRANSFER = 'TRANSFER',
}

/**
 * Lot master lifecycle status.
 * CLOSED / EXPIRED / QUARANTINE block inbound, outbound, and reserve.
 * ACTIVE pick order is FEFO (expiryDate) then FIFO (createdAt).
 */
export enum LotStatus {
  ACTIVE = 'ACTIVE',
  QUARANTINE = 'QUARANTINE',
  EXPIRED = 'EXPIRED',
  CLOSED = 'CLOSED',
}

export enum PurchaseOrderStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

export enum SalesOrderStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  CONFIRMED = 'CONFIRMED',
  PARTIALLY_SHIPPED = 'PARTIALLY_SHIPPED',
  SHIPPED = 'SHIPPED',
  CANCELLED = 'CANCELLED',
}

/** Independent vendor return doc (does not mutate PO received qty). */
export enum PurchaseReturnStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_RETURNED = 'PARTIALLY_RETURNED',
  RETURNED = 'RETURNED',
  CANCELLED = 'CANCELLED',
}

/** Independent customer return doc (does not mutate SO shipped qty). */
export enum SalesReturnStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  CONFIRMED = 'CONFIRMED',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

/** Cycle count / stocktake document. */
export enum StocktakeStatus {
  DRAFT = 'DRAFT',
  COUNTED = 'COUNTED',
  POSTED = 'POSTED',
  CANCELLED = 'CANCELLED',
}

/** Inter-warehouse transfer document (issue then receive). */
export enum StockTransferStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ISSUED = 'ISSUED',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

/** Sales quote; convert ACCEPTED → DRAFT sales order. */
export enum SalesQuoteStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

/** Purchase RFQ; convert ACCEPTED → DRAFT purchase order. */
export enum PurchaseRfqStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

/** AR sales invoice (from shipped SO). */
export enum SalesInvoiceStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AP purchase invoice / bill (from received PO). */
export enum PurchaseInvoiceStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AR credit note (from posted sales return); paidAmount = refunded. */
export enum SalesCreditNoteStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AP debit note (from posted purchase return); paidAmount = vendor credit applied. */
export enum PurchaseDebitNoteStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** Customer deposit / advance (AR unearned; GL 2203). Created = posted. */
export enum CustomerAdvanceStatus {
  POSTED = 'POSTED',
  PARTIALLY_APPLIED = 'PARTIALLY_APPLIED',
  APPLIED = 'APPLIED',
  CANCELLED = 'CANCELLED',
}

/** Vendor deposit / advance (AP prepaid; GL 1123). Created = posted. */
export enum VendorAdvanceStatus {
  POSTED = 'POSTED',
  PARTIALLY_APPLIED = 'PARTIALLY_APPLIED',
  APPLIED = 'APPLIED',
  CANCELLED = 'CANCELLED',
}

/** Chart-of-accounts classification (Phase-lite GL). */
export enum GlAccountType {
  ASSET = 'ASSET',
  LIABILITY = 'LIABILITY',
  EQUITY = 'EQUITY',
  REVENUE = 'REVENUE',
  EXPENSE = 'EXPENSE',
}

export enum GlJournalStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  POSTED = 'POSTED',
}

/** Monthly accounting period soft-close. */
export enum AccountingPeriodStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

/** Bank statement reconciliation lifecycle. */
export enum BankStatementStatus {
  DRAFT = 'DRAFT',
  RECONCILED = 'RECONCILED',
}

/** How multi-level BOM demand expands for WO/MRP. */
export enum BomExplosionMode {
  /** Flatten through make-parts to items with no active BOM (default). */
  LEAF = 'LEAF',
  /** Stop at components that themselves have an active BOM (stocked intermediates). */
  STOP_AT_MAKE = 'STOP_AT_MAKE',
}

/** Manufacturing work order lifecycle (BOM explode → issue → complete). */
export enum WorkOrderStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  RELEASED = 'RELEASED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

/** Subcontract (委外) order: issue components → receive FG + processing fee. */
export enum SubcontractOrderStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  RELEASED = 'RELEASED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

/** Snapshot operation on a work order (routing step). */
export enum WorkOrderOperationStatus {
  PENDING = 'PENDING',
  DONE = 'DONE',
}

/** Capacity APS packing direction. */
export enum CapacityScheduleMode {
  FORWARD = 'FORWARD',
  BACKWARD = 'BACKWARD',
}

/**
 * Work-order packing order heuristic for capacity schedule (APS lite).
 * SEQUENCE = stable WO id order; DUE_DATE = earlier due first;
 * MIN_CHANGEOVER = greedy FG nearest-neighbor to cut changeover.
 */
export enum CapacityScheduleObjective {
  SEQUENCE = 'SEQUENCE',
  DUE_DATE = 'DUE_DATE',
  MIN_CHANGEOVER = 'MIN_CHANGEOVER',
}

/** Docs gated by shared ApprovalRequest (trading + leave/OT + finance). */
export enum ApprovalDocumentType {
  PURCHASE_ORDER = 'PURCHASE_ORDER',
  SALES_ORDER = 'SALES_ORDER',
  STOCK_TRANSFER = 'STOCK_TRANSFER',
  PURCHASE_RETURN = 'PURCHASE_RETURN',
  SALES_RETURN = 'SALES_RETURN',
  WORK_ORDER = 'WORK_ORDER',
  SUBCONTRACT_ORDER = 'SUBCONTRACT_ORDER',
  LEAVE_REQUEST = 'LEAVE_REQUEST',
  OVERTIME_REQUEST = 'OVERTIME_REQUEST',
  GL_JOURNAL = 'GL_JOURNAL',
  SALES_INVOICE = 'SALES_INVOICE',
  PURCHASE_INVOICE = 'PURCHASE_INVOICE',
  SALES_CREDIT_NOTE = 'SALES_CREDIT_NOTE',
  PURCHASE_DEBIT_NOTE = 'PURCHASE_DEBIT_NOTE',
}

export enum ApprovalRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

/**
 * Within one flow step:
 * - ANY (或签): any one listed role holder completes the step
 * - ALL (会签): every listed role must approve once before the step completes
 */
export enum ApprovalStepDecisionMode {
  ANY = 'ANY',
  ALL = 'ALL',
}

export enum EmployeeStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum AttendanceStatus {
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  HALF_DAY = 'HALF_DAY',
  REMOTE = 'REMOTE',
}

/** Punch-clock vendor payload formats (device ingest lite). */
export enum PunchVendorFormat {
  GENERIC = 'GENERIC',
  ATTLOG = 'ATTLOG',
  HIK_JSON = 'HIK_JSON',
}

export enum LeaveType {
  ANNUAL = 'ANNUAL',
  SICK = 'SICK',
  PERSONAL = 'PERSONAL',
  UNPAID = 'UNPAID',
}

/**
 * Which part of a single calendar day a leave covers.
 * AM/PM require startDate === endDate and days === 0.5.
 */
export enum LeaveDaySession {
  FULL = 'FULL',
  AM = 'AM',
  PM = 'PM',
}

/**
 * How annual entitlement is granted into a natural-year balance:
 * - FULL: grant all annualDays when the year balance is first ensured
 * - MONTHLY: grant annualDays/12 per calendar month (last month catches remainder)
 */
export enum LeaveAccrualMode {
  FULL = 'FULL',
  MONTHLY = 'MONTHLY',
}

export enum LeaveRequestStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum OvertimeRequestStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum PayrollRunStatus {
  DRAFT = 'DRAFT',
  POSTED = 'POSTED',
  /** Accrual posted; some but not all gross cleared by bank payout. */
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  /** Accrual posted and wages payable fully cleared (2211→bank/1001). */
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

export enum PermissionAction {
  CREATE = 'create',
  READ = 'read',
  UPDATE = 'update',
  DELETE = 'delete',
  MANAGE = 'manage',
}

export enum PermissionResource {
  ORGANIZATION = 'organization',
  USER = 'user',
  ROLE = 'role',
  ITEM = 'item',
  WAREHOUSE = 'warehouse',
  STOCK = 'stock',
  VENDOR = 'vendor',
  PURCHASE_ORDER = 'purchase_order',
  PURCHASE_RFQ = 'purchase_rfq',
  PURCHASE_RETURN = 'purchase_return',
  CUSTOMER = 'customer',
  SALES_ORDER = 'sales_order',
  SALES_QUOTE = 'sales_quote',
  SALES_RETURN = 'sales_return',
  SALES_INVOICE = 'sales_invoice',
  PURCHASE_INVOICE = 'purchase_invoice',
  SALES_CREDIT_NOTE = 'sales_credit_note',
  PURCHASE_DEBIT_NOTE = 'purchase_debit_note',
  CUSTOMER_ADVANCE = 'customer_advance',
  VENDOR_ADVANCE = 'vendor_advance',
  STOCKTAKE = 'stocktake',
  STOCK_TRANSFER = 'stock_transfer',
  GL_ACCOUNT = 'gl_account',
  GL_JOURNAL = 'gl_journal',
  TAX_RATE = 'tax_rate',
  ACCOUNTING_PERIOD = 'accounting_period',
  BANK_ACCOUNT = 'bank_account',
  BANK_STATEMENT = 'bank_statement',
  EMPLOYEE = 'employee',
  ATTENDANCE_RECORD = 'attendance_record',
  LEAVE_REQUEST = 'leave_request',
  LEAVE_POLICY = 'leave_policy',
  LEAVE_BALANCE = 'leave_balance',
  OVERTIME_REQUEST = 'overtime_request',
  PAYROLL_RUN = 'payroll_run',
  BOM = 'bom',
  WORK_ORDER = 'work_order',
  SUBCONTRACT_ORDER = 'subcontract_order',
  WORK_CENTER = 'work_center',
  ROUTING = 'routing',
  APPROVAL_REQUEST = 'approval_request',
  QUALITY_INSPECTION = 'quality_inspection',
  SERIAL_NUMBER = 'serial_number',
}

/** Phase-lite QI after inbound (PO receive / WO·SCO complete). */
export enum QualityInspectionStatus {
  PENDING = 'PENDING',
  PASSED = 'PASSED',
  PARTIALLY_PASSED = 'PARTIALLY_PASSED',
  FAILED = 'FAILED',
}

export enum QualityInspectionSourceType {
  PURCHASE_ORDER = 'purchase_order',
  WORK_ORDER = 'work_order',
  SUBCONTRACT_ORDER = 'subcontract_order',
}

/** Phase-lite serial registry: in-stock vs consumed (ship / adjust-out). */
export enum SerialNumberStatus {
  AVAILABLE = 'AVAILABLE',
  CONSUMED = 'CONSUMED',
}

export enum SerialNumberSourceType {
  PURCHASE_ORDER = 'purchase_order',
  SALES_ORDER = 'sales_order',
  STOCK_ADJUSTMENT = 'stock_adjustment',
  STOCK_TRANSFER = 'stock_transfer',
  WORK_ORDER = 'work_order',
  SUBCONTRACT_ORDER = 'subcontract_order',
  PURCHASE_RETURN = 'purchase_return',
  SALES_RETURN = 'sales_return',
  STOCKTAKE = 'stocktake',
  QUALITY_INSPECTION = 'quality_inspection',
}
