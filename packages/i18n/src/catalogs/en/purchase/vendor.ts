/** Keys under `purchase.*` → `vendor` — keep zh-CN / en in sync. */
export const purchaseVendorMessages = {
  'purchase.vendor.cannotDeleteWithOpenOrders': 'Cannot delete vendor with open purchase orders',
  'purchase.vendor.codeExists': 'Vendor code already exists: {code}',
  'purchase.vendor.notDeleted': 'Vendor is not deleted',
  'purchase.vendor.notFound': 'Vendor not found',
  'purchase.vendor.paymentTermsDaysInvalid': 'Payment terms days must be an integer ≥ 0',
  'purchase.vendors.colPaymentTerms': 'Terms (days)',
  'purchase.vendors.confirmDelete': 'Delete vendor {code}? Rejected if open purchase orders exist.',
  'purchase.vendors.create': 'Create vendor',
  'purchase.vendors.created': 'Vendor created',
  'purchase.vendors.deleted': 'Vendor deleted',
  'purchase.vendors.paymentTermsPlaceholder': 'Blank/0 = due on issue',
  'purchase.vendors.restored': 'Vendor restored',
  'purchase.vendors.save': 'Save vendor',
  'purchase.vendors.title': 'Vendors',
  'purchase.vendors.updated': 'Vendor updated',
} as const;
