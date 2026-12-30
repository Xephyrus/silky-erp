import { financeAdvanceMessages } from './advance.js';
import { financeBankMessages } from './bank.js';
import { financeCashFlowMessages } from './cashFlow.js';
import { financeCoaMessages } from './coa.js';
import { financeFxMessages } from './fx.js';
import { financeJournalsMessages } from './journals.js';
import { financePeriodsMessages } from './periods.js';
import { financeSettlementsMessages } from './settlements.js';
import { financeShellMessages } from './shell.js';
import { financeTaxMessages } from './tax.js';

export const financeMessages = {
  ...financeAdvanceMessages,
  ...financeBankMessages,
  ...financeCashFlowMessages,
  ...financeCoaMessages,
  ...financeFxMessages,
  ...financeJournalsMessages,
  ...financePeriodsMessages,
  ...financeSettlementsMessages,
  ...financeShellMessages,
  ...financeTaxMessages,
} as const;
