import type { MessageKey } from '../zh-CN/index.js';
import { approvalMessages } from './approval.js';
import { authMessages } from './auth.js';
import { commonMessages } from './common.js';
import { dashboardMessages } from './dashboard.js';
import { errorsMessages } from './errors.js';
import { financeMessages } from './finance/index.js';
import { hrMessages } from './hr/index.js';
import { identityMessages } from './identity.js';
import { inventoryMessages } from './inventory/index.js';
import { manufacturingMessages } from './manufacturing/index.js';
import { orgMessages } from './org.js';
import { purchaseMessages } from './purchase/index.js';
import { rbacMessages } from './rbac.js';
import { salesMessages } from './sales/index.js';
import { shellMessages } from './shell.js';

export const en: Record<MessageKey, string> = {
  ...approvalMessages,
  ...authMessages,
  ...commonMessages,
  ...dashboardMessages,
  ...errorsMessages,
  ...financeMessages,
  ...hrMessages,
  ...identityMessages,
  ...inventoryMessages,
  ...manufacturingMessages,
  ...orgMessages,
  ...purchaseMessages,
  ...rbacMessages,
  ...salesMessages,
  ...shellMessages,
};
