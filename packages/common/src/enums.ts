export enum StockMovementType {
  INBOUND = 'INBOUND',
  OUTBOUND = 'OUTBOUND',
  ADJUSTMENT = 'ADJUSTMENT',
  TRANSFER = 'TRANSFER',
}

/** Lot master lifecycle status. CLOSED blocks inbound, outbound, and reserve. */
export enum LotStatus {
  ACTIVE = 'ACTIVE',
  QUARANTINE = 'QUARANTINE',
  EXPIRED = 'EXPIRED',
  CLOSED = 'CLOSED',
}

export enum PurchaseOrderStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

export enum SalesOrderStatus {
  DRAFT = 'DRAFT',
  CONFIRMED = 'CONFIRMED',
  PARTIALLY_SHIPPED = 'PARTIALLY_SHIPPED',
  SHIPPED = 'SHIPPED',
  CANCELLED = 'CANCELLED',
}

/** Independent vendor return doc (does not mutate PO received qty). */
export enum PurchaseReturnStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_RETURNED = 'PARTIALLY_RETURNED',
  RETURNED = 'RETURNED',
  CANCELLED = 'CANCELLED',
}

/** Independent customer return doc (does not mutate SO shipped qty). */
export enum SalesReturnStatus {
  DRAFT = 'DRAFT',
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
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AP purchase invoice / bill (from received PO). */
export enum PurchaseInvoiceStatus {
  DRAFT = 'DRAFT',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AR credit note (from posted sales return); paidAmount = refunded. */
export enum SalesCreditNoteStatus {
  DRAFT = 'DRAFT',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

/** AP debit note (from posted purchase return); paidAmount = vendor credit applied. */
export enum PurchaseDebitNoteStatus {
  DRAFT = 'DRAFT',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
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
  POSTED = 'POSTED',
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
  STOCKTAKE = 'stocktake',
  STOCK_TRANSFER = 'stock_transfer',
  GL_ACCOUNT = 'gl_account',
  GL_JOURNAL = 'gl_journal',
  TAX_RATE = 'tax_rate',
  EMPLOYEE = 'employee',
  ATTENDANCE_RECORD = 'attendance_record',
}
