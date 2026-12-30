import { salesCreditNoteMessages } from './creditNote.js';
import { salesCustomerMessages } from './customer.js';
import { salesInvoiceMessages } from './invoice.js';
import { salesOrderMessages } from './order.js';
import { salesPriceListMessages } from './priceList.js';
import { salesQuoteMessages } from './quote.js';
import { salesReturnMessages } from './return.js';
import { salesShellMessages } from './shell.js';
import { salesShipMessages } from './ship.js';
import { salesShortageMessages } from './shortage.js';
import { salesUnshipMessages } from './unship.js';

export const salesMessages = {
  ...salesCreditNoteMessages,
  ...salesCustomerMessages,
  ...salesInvoiceMessages,
  ...salesOrderMessages,
  ...salesPriceListMessages,
  ...salesQuoteMessages,
  ...salesReturnMessages,
  ...salesShellMessages,
  ...salesShipMessages,
  ...salesShortageMessages,
  ...salesUnshipMessages,
} as const;
