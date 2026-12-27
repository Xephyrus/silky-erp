/**
 * One-shot structural split: ar/ap-document → invoice + credit/debit peers.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('apps/api/src/modules/finance');

function write(name, content) {
  const file = path.join(root, name);
  fs.writeFileSync(file, content.replace(/\r\n/g, '\n'), 'utf8');
  console.log('wrote', name, `(${content.split(/\r?\n/).length} lines)`);
}

function stripFromMarker(src, marker) {
  const idx = src.indexOf(marker);
  if (idx < 0) return src;
  // Keep closing `}\n` of class — find last `}\n` 
  const end = src.lastIndexOf('\n}');
  if (end < 0) return src.slice(0, idx) + '\n}\n';
  return src.slice(0, idx) + '\n}\n';
}

function stripMethod(src, signature) {
  const idx = src.indexOf(signature);
  if (idx < 0) return src;
  // Find matching closing brace at method indent (2 spaces before })
  let i = idx;
  let depth = 0;
  let started = false;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth === 0) {
        // include trailing newline
        let end = i + 1;
        if (src[end] === '\r') end++;
        if (src[end] === '\n') end++;
        return src.slice(0, idx) + src.slice(end);
      }
    }
    i++;
  }
  return src;
}

function wireCalls(src, { bankKey, dueKey }) {
  let s = src;
  s = s.replaceAll('await this.resolveFx(', 'await resolveDocFxForTenant(');
  s = s.replaceAll(
    'dueDate: this.normalizeDueDate(input.dueDate)',
    `dueDate: normalizeDueDate(input.dueDate, '${dueKey}')`,
  );
  s = s.replaceAll(
    'row.dueDate = this.normalizeDueDate(input.dueDate)',
    `row.dueDate = normalizeDueDate(input.dueDate, '${dueKey}')`,
  );
  s = s.replaceAll('this.resolveDueDateFromTerms(', 'resolveDueDateFromTerms(');
  s = s.replace(
    /await this\.resolvePaymentBankAccount\(\s*manager,\s*tenantId,\s*input\.bankAccountId,\s*\)/g,
    `await resolvePaymentBankAccount(\n        manager,\n        tenantId,\n        input.bankAccountId,\n        '${bankKey}',\n      )`,
  );
  return s;
}

function applyPaid(src, mapping) {
  let s = src;
  for (const [method, statuses] of Object.entries(mapping)) {
    const re = new RegExp(`this\\.${method}\\((\\w+)\\)`, 'g');
    s = s.replace(
      re,
      (_m, arg) =>
        `applyIssuedDocPaidStatus(${arg}, { paid: ${statuses.paid}, partiallyPaid: ${statuses.partial}, issued: ${statuses.issued} })`,
    );
  }
  return s;
}

const utilImport = `import {
  applyIssuedDocPaidStatus,
  normalizeDueDate,
  resolveDocFxForTenant,
  resolveDueDateFromTerms,
  resolvePaymentBankAccount,
} from './finance-payment.util.js';
`;

function injectUtil(header) {
  return header
    .replace(/import \{ resolveDocFx \} from '\.\/fx\.util\.js';\r?\n/, '')
    .replace(
      /import \{ normalizeNotes \} from '\.\/finance-notes\.util\.js';\r?\n/,
      `import { normalizeNotes } from './finance-notes.util.js';\n${utilImport}`,
    );
}

function dropImports(header, names) {
  let h = header;
  for (const name of names) {
    h = h.replace(new RegExp(` *${name},\\r?\\n`, 'g'), '');
  }
  return h;
}

function stripSharedTailAndDead(src) {
  let s = src;
  // Cut everything from bank-resolve JSDoc / private helpers that moved to util
  for (const marker of [
    '\n  /**\n   * Resolve optional bank for AR',
    '\n  /**\n   * Resolve optional bank for AP',
    '\n  private async resolvePaymentBankAccount(',
    '\n  private normalizeDueDate(',
    '\n  private resolveDueDateFromTerms(',
    '\n  private async resolveFx(',
  ]) {
    if (s.includes(marker)) {
      s = stripFromMarker(s, marker);
      break;
    }
  }
  s = stripMethod(s, '  private applySalesInvoicePaidStatus(');
  s = stripMethod(s, '  private applySalesCreditNotePaidStatus(');
  s = stripMethod(s, '  private applyPurchaseInvoicePaidStatus(');
  s = stripMethod(s, '  private applyPurchaseDebitNotePaidStatus(');
  s = stripMethod(s, '  private normalizeNotes(');
  return s;
}

// ---- AR ----
{
  const full = fs.readFileSync(path.join(root, 'ar-document.service.ts'), 'utf8');
  const headerEnd = full.indexOf('@Injectable()');
  const header = injectUtil(full.slice(0, headerEnd));

  const startCredit = full.indexOf('\n  async listSalesCreditNotes(');
  const startHelpers = full.indexOf('\n  private assertSalesOrderBillable(');
  const startCreditLimit = full.indexOf('\n  private async resolveCreditNoteLimit(');
  const startInvoicePaid = full.indexOf('\n  private applySalesInvoicePaidStatus(');
  const startCnPaid = full.indexOf('\n  private applySalesCreditNotePaidStatus(');
  const startInvoiceDto = full.indexOf('\n  private async toSalesInvoiceDto(');
  const startCnDto = full.indexOf('\n  private async toSalesCreditNoteDto(');
  const startPaymentDto = full.indexOf('\n  private toSalesPaymentDto(');
  const startCnPaymentDto = full.indexOf('\n  private toSalesCreditNotePaymentDto(');
  const startBank = full.indexOf('\n  /**\n   * Resolve optional bank for AR');

  console.log('AR markers', {
    startCredit,
    startHelpers,
    startCreditLimit,
    startInvoicePaid,
    startCnPaid,
    startInvoiceDto,
    startCnDto,
    startBank,
  });

  // Invoice
  {
    let body =
      full.slice(headerEnd, startCredit) +
      full.slice(startHelpers, startCreditLimit) +
      // skip paid helpers — use util
      full.slice(startInvoiceDto, startCnDto) +
      full.slice(startBank);

    body = body.replace('export class ArDocumentService', 'export class ArInvoiceService');
    body = body.replace(
      /,\r?\n    @InjectRepository\(SalesCreditNoteEntity\)[\s\S]*?salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,/,
      ',',
    );
    body = applyPaid(body, {
      applySalesInvoicePaidStatus: {
        paid: 'SalesInvoiceStatus.PAID',
        partial: 'SalesInvoiceStatus.PARTIALLY_PAID',
        issued: 'SalesInvoiceStatus.ISSUED',
      },
    });
    body = wireCalls(body, {
      bankKey: 'sales.invoice.payBankBaseCurrencyOnly',
      dueKey: 'sales.invoice.invalidDueDate',
    });
    body = stripSharedTailAndDead(body);

    const h = dropImports(header, [
      'SalesCreditNoteStatus',
      'SalesReturnStatus',
      'CreateSalesCreditNoteRequest',
      'ListSalesCreditNotesQuery',
      'RecordSalesCreditNotePaymentRequest',
      'SalesCreditNoteDto',
      'SalesCreditNotePaymentDto',
      'UpdateSalesCreditNoteRequest',
      'SalesCreditNoteEntity',
      'SalesCreditNotePaymentEntity',
      'SalesReturnEntity',
      'SalesReturnLineEntity',
      'BankAccountEntity',
      'TenantEntity',
    ]);
    write('ar-invoice.service.ts', h + body);
  }

  // Credit note
  {
    const ctorEnd = full.indexOf('  ) {}', headerEnd) + '  ) {}'.length;
    let ctor = full.slice(headerEnd, ctorEnd);
    ctor = ctor.replace('export class ArDocumentService', 'export class ArCreditNoteService');
    ctor = ctor.replace(
      /@InjectRepository\(SalesPaymentEntity\)\r?\n    private readonly salesPayments: Repository<SalesPaymentEntity>,\r?\n    /,
      '',
    );

    const issued = `
  private readonly issuedInvoiceStatuses = [
    SalesInvoiceStatus.ISSUED,
    SalesInvoiceStatus.PARTIALLY_PAID,
    SalesInvoiceStatus.PAID,
  ];
`;

    let body =
      ctor +
      '\n' +
      issued +
      full.slice(startCredit + 1, startHelpers) + // drop leading \n already in slice start
      full.slice(startCreditLimit + 1, startInvoicePaid) +
      // skip paid + invoice dto + payment dto
      full.slice(startCnDto + 1, startBank) +
      full.slice(startBank + 1);

    // Fix: startCredit slice included leading newline in marker; rebuild cleaner
    body =
      ctor +
      '\n' +
      issued +
      full.slice(startCredit + 1, startHelpers) +
      full.slice(startCreditLimit + 1, startInvoicePaid) +
      full.slice(startCnDto + 1, startBank) +
      full.slice(startBank + 1);

    // Remove invoice-only helpers that may have been included before credit limit
    // startCreditLimit starts at resolveCreditNoteLimit — good.
    // Between startHelpers and startCreditLimit are invoice helpers — NOT included. Good.

    // Remove assertSalesReturn... wait, resolveCreditNoteLimit then assertSalesReturn — included until startInvoicePaid. Good.

    // Remove toSalesPaymentDto if present between cn dto and bank — startCnDto includes toSalesCreditNoteDto and toSalesCreditNotePaymentDto until bank. Good.

    body = applyPaid(body, {
      applySalesCreditNotePaidStatus: {
        paid: 'SalesCreditNoteStatus.PAID',
        partial: 'SalesCreditNoteStatus.PARTIALLY_PAID',
        issued: 'SalesCreditNoteStatus.ISSUED',
      },
    });
    body = wireCalls(body, {
      bankKey: 'sales.invoice.payBankBaseCurrencyOnly',
      dueKey: 'sales.invoice.invalidDueDate',
    });
    body = stripSharedTailAndDead(body);
    // Remove dead private paid if still there
    body = stripMethod(body, '  private applySalesCreditNotePaidStatus(');
    body = stripMethod(body, '  private normalizeNotes(');

    let h = dropImports(header, [
      'SalesOrderStatus',
      'CreateSalesInvoiceRequest',
      'ListSalesInvoicesQuery',
      'RecordSalesPaymentRequest',
      'SalesInvoiceDto',
      'SalesPaymentDto',
      'UpdateSalesInvoiceRequest',
      'SalesOrderEntity',
      'SalesOrderLineEntity',
      'SalesPaymentEntity',
      'BankAccountEntity',
      'TenantEntity',
      'CustomerEntity',
    ]);
    if (!h.includes('SalesInvoiceEntity')) {
      h = h.replace(
        'SalesCreditNoteEntity,',
        'SalesInvoiceEntity,\n  SalesCreditNoteEntity,',
      );
    }
    if (!h.includes('SalesInvoiceStatus')) {
      h = h.replace(
        'SalesCreditNoteStatus,',
        'SalesCreditNoteStatus,\n  SalesInvoiceStatus,',
      );
    }
    write('ar-credit-note.service.ts', h + body);
  }
}

// ---- AP ----
{
  const full = fs.readFileSync(path.join(root, 'ap-document.service.ts'), 'utf8');
  const headerEnd = full.indexOf('@Injectable()');
  const header = injectUtil(full.slice(0, headerEnd));

  const startDebit = full.indexOf('\n  async listPurchaseDebitNotes(');
  const startHelpers = full.indexOf('\n  private assertPurchaseOrderBillable(');
  const startReturnAssert = full.indexOf('\n  private assertPurchaseReturnDebitable(');
  const startInvoicePaid = full.indexOf('\n  private applyPurchaseInvoicePaidStatus(');
  const startDnPaid = full.indexOf('\n  private applyPurchaseDebitNotePaidStatus(');
  const startInvoiceDto = full.indexOf('\n  private async toPurchaseInvoiceDto(');
  const startDnDto = full.indexOf('\n  private async toPurchaseDebitNoteDto(');
  const startBank = full.indexOf('\n  /**\n   * Resolve optional bank for AP');

  console.log('AP markers', {
    startDebit,
    startHelpers,
    startReturnAssert,
    startInvoicePaid,
    startDnPaid,
    startInvoiceDto,
    startDnDto,
    startBank,
  });

  // Invoice
  {
    let body =
      full.slice(headerEnd, startDebit) +
      full.slice(startHelpers, startReturnAssert) +
      full.slice(startInvoiceDto, startDnDto) +
      full.slice(startBank);

    body = body.replace('export class ApDocumentService', 'export class ApInvoiceService');
    body = body.replace(
      /,\r?\n    @InjectRepository\(PurchaseDebitNoteEntity\)[\s\S]*?purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,/,
      ',',
    );
    body = applyPaid(body, {
      applyPurchaseInvoicePaidStatus: {
        paid: 'PurchaseInvoiceStatus.PAID',
        partial: 'PurchaseInvoiceStatus.PARTIALLY_PAID',
        issued: 'PurchaseInvoiceStatus.ISSUED',
      },
    });
    body = wireCalls(body, {
      bankKey: 'purchase.invoice.payBankBaseCurrencyOnly',
      dueKey: 'purchase.invoice.invalidDueDate',
    });
    body = stripSharedTailAndDead(body);

    const h = dropImports(header, [
      'PurchaseDebitNoteStatus',
      'PurchaseReturnStatus',
      'CreatePurchaseDebitNoteRequest',
      'ListPurchaseDebitNotesQuery',
      'PurchaseDebitNoteDto',
      'PurchaseDebitNotePaymentDto',
      'RecordPurchaseDebitNotePaymentRequest',
      'UpdatePurchaseDebitNoteRequest',
      'PurchaseDebitNoteEntity',
      'PurchaseDebitNotePaymentEntity',
      'PurchaseReturnEntity',
      'PurchaseReturnLineEntity',
      'BankAccountEntity',
      'TenantEntity',
    ]);
    write('ap-invoice.service.ts', h + body);
  }

  // Debit note
  {
    const ctorEnd = full.indexOf('  ) {}', headerEnd) + '  ) {}'.length;
    let ctor = full.slice(headerEnd, ctorEnd);
    ctor = ctor.replace('export class ApDocumentService', 'export class ApDebitNoteService');
    ctor = ctor.replace(
      /@InjectRepository\(PurchaseInvoiceEntity\)\r?\n    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,\r?\n    /,
      '',
    );
    ctor = ctor.replace(
      /@InjectRepository\(PurchasePaymentEntity\)\r?\n    private readonly purchasePayments: Repository<PurchasePaymentEntity>,\r?\n    /,
      '',
    );

    let body =
      ctor +
      '\n' +
      full.slice(startDebit + 1, startHelpers) +
      full.slice(startReturnAssert + 1, startInvoicePaid) +
      full.slice(startDnDto + 1, startBank) +
      full.slice(startBank + 1);

    body = applyPaid(body, {
      applyPurchaseDebitNotePaidStatus: {
        paid: 'PurchaseDebitNoteStatus.PAID',
        partial: 'PurchaseDebitNoteStatus.PARTIALLY_PAID',
        issued: 'PurchaseDebitNoteStatus.ISSUED',
      },
    });
    body = wireCalls(body, {
      bankKey: 'purchase.invoice.payBankBaseCurrencyOnly',
      dueKey: 'purchase.invoice.invalidDueDate',
    });
    body = stripSharedTailAndDead(body);
    body = stripMethod(body, '  private applyPurchaseDebitNotePaidStatus(');
    body = stripMethod(body, '  private normalizeNotes(');

    const h = dropImports(header, [
      'PurchaseOrderStatus',
      'PurchaseInvoiceStatus',
      'CreatePurchaseInvoiceRequest',
      'ListPurchaseInvoicesQuery',
      'PurchaseInvoiceDto',
      'PurchasePaymentDto',
      'RecordPurchasePaymentRequest',
      'UpdatePurchaseInvoiceRequest',
      'PurchaseInvoiceEntity',
      'PurchaseOrderEntity',
      'PurchaseOrderLineEntity',
      'PurchasePaymentEntity',
      'BankAccountEntity',
      'TenantEntity',
      'VendorEntity',
    ]);
    write('ap-debit-note.service.ts', h + body);
  }
}

console.log('done');
