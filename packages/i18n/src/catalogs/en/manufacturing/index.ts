import { manufacturingBomMessages } from './bom.js';
import { manufacturingCapacityMessages } from './capacity.js';
import { manufacturingMrpMessages } from './mrp.js';
import { manufacturingRoutingMessages } from './routing.js';
import { manufacturingShellMessages } from './shell.js';
import { manufacturingSubcontractMessages } from './subcontract.js';
import { manufacturingWorkCenterMessages } from './workCenter.js';
import { manufacturingWorkOrderMessages } from './workOrder.js';

export const manufacturingMessages = {
  ...manufacturingBomMessages,
  ...manufacturingCapacityMessages,
  ...manufacturingMrpMessages,
  ...manufacturingRoutingMessages,
  ...manufacturingShellMessages,
  ...manufacturingSubcontractMessages,
  ...manufacturingWorkCenterMessages,
  ...manufacturingWorkOrderMessages,
} as const;
