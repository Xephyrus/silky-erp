import { inventoryAdjustMessages } from './adjust.js';
import { inventoryBinMessages } from './bin.js';
import { inventoryItemMessages } from './item.js';
import { inventoryLotMessages } from './lot.js';
import { inventoryQualityMessages } from './quality.js';
import { inventoryReorderMessages } from './reorder.js';
import { inventorySerialMessages } from './serial.js';
import { inventoryShellMessages } from './shell.js';
import { inventoryStockMessages } from './stock.js';
import { inventoryStocktakeMessages } from './stocktake.js';
import { inventoryTransferMessages } from './transfer.js';
import { inventoryWarehouseMessages } from './warehouse.js';

export const inventoryMessages = {
  ...inventoryAdjustMessages,
  ...inventoryBinMessages,
  ...inventoryItemMessages,
  ...inventoryLotMessages,
  ...inventoryQualityMessages,
  ...inventoryReorderMessages,
  ...inventorySerialMessages,
  ...inventoryShellMessages,
  ...inventoryStockMessages,
  ...inventoryStocktakeMessages,
  ...inventoryTransferMessages,
  ...inventoryWarehouseMessages,
} as const;
