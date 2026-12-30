import { purchaseDebitNoteMessages } from './debitNote.js';
import { purchaseInvoiceMessages } from './invoice.js';
import { purchaseOrderMessages } from './order.js';
import { purchaseReceiveMessages } from './receive.js';
import { purchaseReturnMessages } from './return.js';
import { purchaseRfqMessages } from './rfq.js';
import { purchaseShellMessages } from './shell.js';
import { purchaseUnreceiveMessages } from './unreceive.js';
import { purchaseVendorMessages } from './vendor.js';

export const purchaseMessages = {
  ...purchaseDebitNoteMessages,
  ...purchaseInvoiceMessages,
  ...purchaseOrderMessages,
  ...purchaseReceiveMessages,
  ...purchaseReturnMessages,
  ...purchaseRfqMessages,
  ...purchaseShellMessages,
  ...purchaseUnreceiveMessages,
  ...purchaseVendorMessages,
} as const;
