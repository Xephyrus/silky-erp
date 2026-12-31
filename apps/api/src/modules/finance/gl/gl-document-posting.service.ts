import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { toBase } from './fx.util.js';
import { round4 } from './gl-math.util.js';
import { GlCoaService } from './gl-coa.service.js';
import { GlJournalService } from './gl-journal.service.js';
import type { JournalLineInput } from './gl-shared.js';
import { advanceApplicationBaseAmounts } from '../ar-ap/advance-fx.util.js';

@Injectable()
export class GlDocumentPostingService {
  constructor(
    private readonly coa: GlCoaService,
    private readonly journals: GlJournalService,
  ) {}

  async postSalesInvoiceIssue(
    tenantId: string,
    invoice: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      exchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const rate = invoice.exchangeRate ?? 1;
    const total = toBase(invoice.totalAmount, rate);
    const net = Math.min(toBase(invoice.netAmount, rate), total);
    const tax = round4(total - net);
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    const revenue = await this.coa.requireAccountByCode(tenantId, '6001', manager);
    const outputVat = await this.coa.requireAccountByCode(tenantId, '2221', manager);
    const lines: JournalLineInput[] = [
      { accountId: ar.id, debit: total },
      { accountId: revenue.id, credit: net },
    ];
    if (tax > 0) {
      lines.push({ accountId: outputVat.id, credit: tax });
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_invoice',
        sourceId: invoice.id,
        memo: `Issue sales invoice ${invoice.number}`,
        entryDate: invoice.entryDate,
        lines,
      },
      manager,
    );
  }

  async postPurchaseInvoiceIssue(
    tenantId: string,
    invoice: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      exchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const rate = invoice.exchangeRate ?? 1;
    const total = toBase(invoice.totalAmount, rate);
    const net = Math.min(toBase(invoice.netAmount, rate), total);
    const tax = round4(total - net);
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    const inputVat = await this.coa.requireAccountByCode(tenantId, '2222', manager);
    const lines: JournalLineInput[] = [
      { accountId: expense.id, debit: net },
      { accountId: ap.id, credit: total },
    ];
    if (tax > 0) {
      lines.push({ accountId: inputVat.id, debit: tax });
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_invoice',
        sourceId: invoice.id,
        memo: `Issue purchase invoice ${invoice.number}`,
        entryDate: invoice.entryDate,
        lines,
      },
      manager,
    );
  }

  async postSalesCreditNoteIssue(
    tenantId: string,
    note: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      exchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const rate = note.exchangeRate ?? 1;
    const total = toBase(note.totalAmount, rate);
    const net = Math.min(toBase(note.netAmount, rate), total);
    const tax = round4(total - net);
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    const revenue = await this.coa.requireAccountByCode(tenantId, '6001', manager);
    const outputVat = await this.coa.requireAccountByCode(tenantId, '2221', manager);
    const lines: JournalLineInput[] = [
      { accountId: revenue.id, debit: net },
      { accountId: ar.id, credit: total },
    ];
    if (tax > 0) {
      lines.push({ accountId: outputVat.id, debit: tax });
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_credit_note',
        sourceId: note.id,
        memo: `Issue sales credit note ${note.number}`,
        entryDate: note.entryDate,
        lines,
      },
      manager,
    );
  }

  async postPurchaseDebitNoteIssue(
    tenantId: string,
    note: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      exchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const rate = note.exchangeRate ?? 1;
    const total = toBase(note.totalAmount, rate);
    const net = Math.min(toBase(note.netAmount, rate), total);
    const tax = round4(total - net);
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    const inputVat = await this.coa.requireAccountByCode(tenantId, '2222', manager);
    const lines: JournalLineInput[] = [
      { accountId: ap.id, debit: total },
      { accountId: expense.id, credit: net },
    ];
    if (tax > 0) {
      lines.push({ accountId: inputVat.id, credit: tax });
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_debit_note',
        sourceId: note.id,
        memo: `Issue purchase debit note ${note.number}`,
        entryDate: note.entryDate,
        lines,
      },
      manager,
    );
  }

  /**
   * Revalue the AR leg when a credit note is applied to an invoice at a
   * different historical rate. The note issue already posted 1122 at the note
   * rate; the subledger now clears the invoice at the invoice rate.
   */
  async postSalesCreditNoteApply(
    tenantId: string,
    application: {
      id: string;
      noteNumber: string;
      invoiceNumber: string;
      amount: number;
      noteExchangeRate?: number;
      invoiceExchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const { fxDifference } = advanceApplicationBaseAmounts({
      amount: application.amount,
      advanceExchangeRate: application.noteExchangeRate ?? 1,
      invoiceExchangeRate: application.invoiceExchangeRate ?? application.noteExchangeRate ?? 1,
    });
    if (Math.abs(fxDifference) <= 1e-9) return;
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    const fx = await this.coa.requireAccountByCode(tenantId, '6603', manager);
    const lines: JournalLineInput[] =
      fxDifference > 0
        ? [
            { accountId: fx.id, debit: fxDifference },
            { accountId: ar.id, credit: fxDifference },
          ]
        : [
            { accountId: ar.id, debit: -fxDifference },
            { accountId: fx.id, credit: -fxDifference },
          ];
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_credit_note_application',
        sourceId: application.id,
        memo: `Apply credit note ${application.noteNumber} to ${application.invoiceNumber} (FX)`,
        entryDate: application.entryDate,
        lines,
      },
      manager,
    );
  }

  /**
   * Revalue the AP leg when a debit note is applied to a bill at a different
   * historical rate. The debit note issue already posted 2202 at its own rate.
   */
  async postPurchaseDebitNoteApply(
    tenantId: string,
    application: {
      id: string;
      noteNumber: string;
      invoiceNumber: string;
      amount: number;
      noteExchangeRate?: number;
      invoiceExchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const { fxDifference } = advanceApplicationBaseAmounts({
      amount: application.amount,
      advanceExchangeRate: application.noteExchangeRate ?? 1,
      invoiceExchangeRate: application.invoiceExchangeRate ?? application.noteExchangeRate ?? 1,
    });
    if (Math.abs(fxDifference) <= 1e-9) return;
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    const fx = await this.coa.requireAccountByCode(tenantId, '6603', manager);
    const lines: JournalLineInput[] =
      fxDifference > 0
        ? [
            { accountId: ap.id, debit: fxDifference },
            { accountId: fx.id, credit: fxDifference },
          ]
        : [
            { accountId: fx.id, debit: -fxDifference },
            { accountId: ap.id, credit: -fxDifference },
          ];
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_debit_note_application',
        sourceId: application.id,
        memo: `Apply debit note ${application.noteNumber} to ${application.invoiceNumber} (FX)`,
        entryDate: application.entryDate,
        lines,
      },
      manager,
    );
  }

  async postArReceipt(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      invoiceNumber: string;
      exchangeRate?: number;
      entryDate?: string;
      /** Debit cash/bank account; default GL 1001 when omitted. */
      debitAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(payment.amount, payment.exchangeRate ?? 1);
    const bank = payment.debitAccountId
      ? await this.coa.requireAccountById(tenantId, payment.debitAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_payment',
        sourceId: payment.id,
        memo: `AR receipt for ${payment.invoiceNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: bank.id, debit: amount },
          { accountId: ar.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Customer deposit: Dr bank|1001 / Cr 2203. */
  async postCustomerAdvance(
    tenantId: string,
    advance: {
      id: string;
      number: string;
      amount: number;
      exchangeRate?: number;
      entryDate?: string;
      debitAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(advance.amount, advance.exchangeRate ?? 1);
    const bank = advance.debitAccountId
      ? await this.coa.requireAccountById(tenantId, advance.debitAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    const unearned = await this.coa.requireAccountByCode(tenantId, '2203', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'customer_advance',
        sourceId: advance.id,
        memo: `Customer advance ${advance.number}`,
        entryDate: advance.entryDate,
        lines: [
          { accountId: bank.id, debit: amount },
          { accountId: unearned.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Apply customer advance to SI: Dr 2203 / Cr 1122 (no bank). */
  async postCustomerAdvanceApply(
    tenantId: string,
    application: {
      id: string;
      advanceNumber: string;
      invoiceNumber: string;
      amount: number;
      exchangeRate?: number;
      invoiceExchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const advanceRate = application.exchangeRate ?? 1;
    const { advanceBase, invoiceBase, fxDifference } = advanceApplicationBaseAmounts({
      amount: application.amount,
      advanceExchangeRate: advanceRate,
      invoiceExchangeRate: application.invoiceExchangeRate ?? advanceRate,
    });
    const unearned = await this.coa.requireAccountByCode(tenantId, '2203', manager);
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    const lines: JournalLineInput[] = [
      { accountId: unearned.id, debit: advanceBase },
      { accountId: ar.id, credit: invoiceBase },
    ];
    if (Math.abs(fxDifference) > 1e-9) {
      const fx = await this.coa.requireAccountByCode(tenantId, '6603', manager);
      if (fxDifference > 0) {
        // AR was booked at the stronger invoice rate: debit FX loss.
        lines.push({ accountId: fx.id, debit: fxDifference });
      } else {
        // AR was booked at the weaker invoice rate: credit FX gain.
        lines.push({ accountId: fx.id, credit: -fxDifference });
      }
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'customer_advance_application',
        sourceId: application.id,
        memo: `Apply advance ${application.advanceNumber} to ${application.invoiceNumber}`,
        entryDate: application.entryDate,
        lines,
      },
      manager,
    );
  }

  /** Vendor deposit: Dr 1123 / Cr bank|1001. */
  async postVendorAdvance(
    tenantId: string,
    advance: {
      id: string;
      number: string;
      amount: number;
      exchangeRate?: number;
      entryDate?: string;
      creditAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(advance.amount, advance.exchangeRate ?? 1);
    const prepaid = await this.coa.requireAccountByCode(tenantId, '1123', manager);
    const bank = advance.creditAccountId
      ? await this.coa.requireAccountById(tenantId, advance.creditAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'vendor_advance',
        sourceId: advance.id,
        memo: `Vendor advance ${advance.number}`,
        entryDate: advance.entryDate,
        lines: [
          { accountId: prepaid.id, debit: amount },
          { accountId: bank.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Apply vendor advance to PI: Dr 2202 / Cr 1123 (no bank). */
  async postVendorAdvanceApply(
    tenantId: string,
    application: {
      id: string;
      advanceNumber: string;
      invoiceNumber: string;
      amount: number;
      exchangeRate?: number;
      invoiceExchangeRate?: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const advanceRate = application.exchangeRate ?? 1;
    const { advanceBase, invoiceBase, fxDifference } = advanceApplicationBaseAmounts({
      amount: application.amount,
      advanceExchangeRate: advanceRate,
      invoiceExchangeRate: application.invoiceExchangeRate ?? advanceRate,
    });
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    const prepaid = await this.coa.requireAccountByCode(tenantId, '1123', manager);
    const lines: JournalLineInput[] = [
      { accountId: ap.id, debit: invoiceBase },
      { accountId: prepaid.id, credit: advanceBase },
    ];
    if (Math.abs(fxDifference) > 1e-9) {
      const fx = await this.coa.requireAccountByCode(tenantId, '6603', manager);
      if (fxDifference > 0) {
        // AP was booked at the stronger invoice rate: credit FX gain.
        lines.push({ accountId: fx.id, credit: fxDifference });
      } else {
        // AP was booked at the weaker invoice rate: debit FX loss.
        lines.push({ accountId: fx.id, debit: -fxDifference });
      }
    }
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'vendor_advance_application',
        sourceId: application.id,
        memo: `Apply advance ${application.advanceNumber} to ${application.invoiceNumber}`,
        entryDate: application.entryDate,
        lines,
      },
      manager,
    );
  }

  /**
   * Accrue payroll on run post:
   * Dr 6602 = gross + employer SI/HF
   * Cr 2211 = netPay (take-home)
   * Cr 2241 = employee SI/HF + employer SI/HF
   */
  async postPayrollRunAccrual(
    tenantId: string,
    run: {
      id: string;
      number: string;
      year: number;
      month: number;
      grossPay: number;
      netPay: number;
      employerContribution: number;
      employeeWithholding: number;
      /** Mapped expense account; default COA 6602 when omitted. */
      expenseAccountId?: string;
      /** Mapped wages payable; default 2211 when omitted. */
      wagesPayableAccountId?: string;
      /** Mapped SI/HF payable; default 2241 when omitted. */
      socialPayableAccountId?: string;
      /** Unique per posting event (e.g. `${runId}#${seq}`); defaults to the run id. */
      sourceId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const gross = round4(Number(run.grossPay));
    const net = round4(Number(run.netPay));
    const employer = round4(Number(run.employerContribution));
    const employeeWithholding = round4(Number(run.employeeWithholding));
    const expenseAmount = round4(gross + employer);
    const socialPayable = round4(employeeWithholding + employer);
    if (!(expenseAmount > 0)) {
      throw new BadRequestException('finance.gl.payrollGrossMustBePositive');
    }
    const expense = run.expenseAccountId
      ? await this.coa.requireAccountById(tenantId, run.expenseAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '6602', manager);
    const wagesPayable = run.wagesPayableAccountId
      ? await this.coa.requireAccountById(tenantId, run.wagesPayableAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '2211', manager);
    const social = run.socialPayableAccountId
      ? await this.coa.requireAccountById(tenantId, run.socialPayableAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '2241', manager);
    const lastDay = new Date(Date.UTC(run.year, run.month, 0)).getUTCDate();
    const entryDate = `${run.year}-${String(run.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const lines: JournalLineInput[] = [{ accountId: expense.id, debit: expenseAmount }];
    if (net > 0) {
      lines.push({ accountId: wagesPayable.id, credit: net });
    }
    if (socialPayable > 0) {
      lines.push({ accountId: social.id, credit: socialPayable });
    }
    const sourceId = run.sourceId?.trim() || run.id;
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'payroll_run',
        sourceId,
        memo: `Post payroll ${run.number}`,
        entryDate,
        lines,
      },
      manager,
    );
  }

  /**
   * Clear wages payable on payroll payout: Dr 2211 / Cr bank (or 1001).
   * `sourceId` should be unique per payout event (e.g. `${runId}#${seq}`).
   */
  async postPayrollRunPayout(
    tenantId: string,
    run: {
      id: string;
      number: string;
      /** Amount of this payout event (not necessarily full gross). */
      amount: number;
      sourceId: string;
      /** Debit wages payable; default GL 2211 when omitted. */
      wagesPayableAccountId?: string;
      /** Credit account; default GL 1001 when omitted. */
      creditAccountId?: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(run.amount));
    if (!(amount > 0)) {
      throw new BadRequestException('finance.gl.payrollPayoutGrossMustBePositive');
    }
    const sourceId = String(run.sourceId ?? '').trim();
    if (!sourceId) {
      throw new BadRequestException('finance.gl.sourceIdRequired');
    }
    const payable = run.wagesPayableAccountId
      ? await this.coa.requireAccountById(tenantId, run.wagesPayableAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '2211', manager);
    const bank = run.creditAccountId
      ? await this.coa.requireAccountById(tenantId, run.creditAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'payroll_run_payout',
        sourceId,
        memo: `Payroll payout ${run.number}`,
        entryDate: run.entryDate,
        lines: [
          { accountId: payable.id, debit: amount },
          { accountId: bank.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Capitalize issued materials into WIP: Dr 1403 / Cr 6401.
   * Skips when amount <= 0. sourceId must be unique per issue event
   * (e.g. `${workOrderId}#${seq}`).
   */
  async postWorkOrderIssue(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_issue',
        sourceId: input.sourceId,
        memo: `WO issue ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: expense.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse material WIP for a partial WO unissue: Dr 6401 / Cr 1403.
   */
  async postWorkOrderUnissue(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_unissue',
        sourceId: input.sourceId,
        memo: `WO unissue ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: expense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Subcontract component issue into WIP: Dr 1403 / Cr 6401. */
  async postSubcontractIssue(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_issue',
        sourceId: input.sourceId,
        memo: `Subcontract issue ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: expense.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Capitalize processing fee into WIP: Dr 1403 / Cr 6401 (nets with AP invoice). */
  async postSubcontractFee(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_fee',
        sourceId: input.sourceId,
        memo: `Subcontract fee ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: expense.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Transfer subcontract WIP into FG: Dr 1405 / Cr 1403. */
  async postSubcontractComplete(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_complete',
        sourceId: input.sourceId,
        memo: `Subcontract complete ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: fg.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Reverse subcontract FG WIP transfer on unreceive: Dr 1403 / Cr 1405. */
  async postSubcontractUnreceive(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_unreceive',
        sourceId: input.sourceId,
        memo: `Subcontract unreceive ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: fg.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /** Reverse capitalized processing fee: Dr 6401 / Cr 1403. */
  async postSubcontractFeeReverse(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_fee_reverse',
        sourceId: input.sourceId,
        memo: `Subcontract fee reverse ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: expense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Transfer WIP into finished goods: Dr 1405 / Cr 1403.
   * Skips when amount <= 0. sourceId must be unique per complete event.
   */
  async postWorkOrderComplete(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_complete',
        sourceId: input.sourceId,
        memo: `WO complete ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: fg.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse FG WIP transfer on uncomplete: Dr 1403 / Cr 1405.
   * Skips when amount <= 0. sourceId must be unique per uncomplete event.
   */
  async postWorkOrderUncomplete(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_uncomplete',
        sourceId: input.sourceId,
        memo: `WO uncomplete ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: fg.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Capitalize standard labor into WIP on operation report: Dr 1403 / Cr 6602.
   * Crediting 2211 here would double-count wages payable, because payroll
   * accrual already credits 2211 for the same production labor. Crediting the
   * wage expense reclassifies payroll cost into WIP; any difference between
   * work-center standard labor and payroll production pay stays in 6602 as a
   * labor variance.
   */
  async postWorkOrderLabor(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      operationName?: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const laborExpense = await this.coa.requireAccountByCode(tenantId, '6602', manager);
    const opLabel = input.operationName?.trim() ? ` (${input.operationName.trim()})` : '';
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_labor',
        sourceId: input.sourceId,
        memo: `WO labor ${input.number}${opLabel}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: laborExpense.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse standard labor WIP when uncompleting an operation: Dr 6602 / Cr 1403.
   */
  async postWorkOrderLaborReverse(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      operationName?: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const laborExpense = await this.coa.requireAccountByCode(tenantId, '6602', manager);
    const opLabel = input.operationName?.trim() ? ` (${input.operationName.trim()})` : '';
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_labor_reverse',
        sourceId: input.sourceId,
        memo: `WO labor reverse ${input.number}${opLabel}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: laborExpense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Write off WIP on scrap (no FG inbound): Dr 6401 / Cr 1403.
   * Skips when amount <= 0. sourceId must be unique per scrap event.
   */
  async postWorkOrderScrap(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_scrap',
        sourceId: input.sourceId,
        memo: `WO scrap ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: expense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse scrap WIP write-off on unscrap: Dr 1403 / Cr 6401.
   * Skips when amount <= 0. sourceId must be unique per unscrap event.
   */
  async postWorkOrderScrapReverse(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_scrap_reverse',
        sourceId: input.sourceId,
        memo: `WO unscrap ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: wip.id, debit: amount },
          { accountId: expense.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse material WIP for a partial SCO unissue: Dr 6401 / Cr 1403.
   */
  async postSubcontractUnissue(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_unissue',
        sourceId: input.sourceId,
        memo: `Subcontract unissue ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: expense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse remaining subcontract WIP when an issued SCO is cancelled and
   * materials are returned to stock: Dr 6401 / Cr 1403.
   */
  async postSubcontractCancelWip(
    tenantId: string,
    input: {
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Math.max(0, Number(input.amount) || 0));
    if (!(amount > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const expense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'subcontract_cancel',
        sourceId: input.sourceId,
        memo: `Subcontract cancel WIP ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: expense.id, debit: amount },
          { accountId: wip.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse remaining WIP when an issued work order is cancelled and materials
   * are returned to stock: Dr 6401 material + Dr 6602 labor / Cr 1403.
   */
  async postWorkOrderCancelWip(
    tenantId: string,
    input: {
      workOrderId: string;
      number: string;
      sourceId: string;
      materialAmount: number;
      laborAmount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const material = round4(Math.max(0, Number(input.materialAmount) || 0));
    const labor = round4(Math.max(0, Number(input.laborAmount) || 0));
    const total = round4(material + labor);
    if (!(total > 0)) return;
    const wip = await this.coa.requireAccountByCode(tenantId, '1403', manager);
    const purchaseExpense = await this.coa.requireAccountByCode(tenantId, '6401', manager);
    const laborExpense = await this.coa.requireAccountByCode(tenantId, '6602', manager);
    const lines: JournalLineInput[] = [];
    if (material > 0) {
      lines.push({ accountId: purchaseExpense.id, debit: material });
    }
    if (labor > 0) {
      lines.push({ accountId: laborExpense.id, debit: labor });
    }
    lines.push({ accountId: wip.id, credit: total });
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'work_order_cancel',
        sourceId: input.sourceId,
        memo: `WO cancel WIP ${input.number}`,
        entryDate: input.entryDate,
        lines,
      },
      manager,
    );
  }

  /**
   * Recognize COGS on sales ship: Dr 6402 / Cr 1405.
   * Skips when amount <= 0. sourceId must be unique per ship event.
   */
  async postSalesOrderShip(
    tenantId: string,
    input: {
      salesOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const cogs = await this.coa.requireAccountByCode(tenantId, '6402', manager);
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_order_ship',
        sourceId: input.sourceId,
        memo: `SO ship COGS ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: cogs.id, debit: amount },
          { accountId: fg.id, credit: amount },
        ],
      },
      manager,
    );
  }

  /**
   * Reverse COGS on sales unship: Dr 1405 / Cr 6402.
   * Skips when amount <= 0. sourceId must be unique per unship event.
   */
  async postSalesOrderUnship(
    tenantId: string,
    input: {
      salesOrderId: string;
      number: string;
      sourceId: string;
      amount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = round4(Number(input.amount));
    if (!(amount > 0)) {
      return;
    }
    const fg = await this.coa.requireAccountByCode(tenantId, '1405', manager);
    const cogs = await this.coa.requireAccountByCode(tenantId, '6402', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_order_unship',
        sourceId: input.sourceId,
        memo: `SO unship COGS ${input.number}`,
        entryDate: input.entryDate,
        lines: [
          { accountId: fg.id, debit: amount },
          { accountId: cogs.id, credit: amount },
        ],
      },
      manager,
    );
  }

  async postApPayment(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      invoiceNumber: string;
      exchangeRate?: number;
      entryDate?: string;
      /** Credit account; default GL 1001 when omitted. */
      creditAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(payment.amount, payment.exchangeRate ?? 1);
    const bank = payment.creditAccountId
      ? await this.coa.requireAccountById(tenantId, payment.creditAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_payment',
        sourceId: payment.id,
        memo: `AP payment for ${payment.invoiceNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: ap.id, debit: amount },
          { accountId: bank.id, credit: amount },
        ],
      },
      manager,
    );
  }

  async postCreditNoteRefund(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      noteNumber: string;
      exchangeRate?: number;
      entryDate?: string;
      /** Credit cash/bank account; default GL 1001 when omitted. */
      creditAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(payment.amount, payment.exchangeRate ?? 1);
    const bank = payment.creditAccountId
      ? await this.coa.requireAccountById(tenantId, payment.creditAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_credit_note_payment',
        sourceId: payment.id,
        memo: `Credit note refund for ${payment.noteNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: ar.id, debit: amount },
          { accountId: bank.id, credit: amount },
        ],
      },
      manager,
    );
  }

  async postDebitNoteSettlement(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      noteNumber: string;
      exchangeRate?: number;
      entryDate?: string;
      /** Debit cash/bank account; default GL 1001 when omitted. */
      debitAccountId?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amount = toBase(payment.amount, payment.exchangeRate ?? 1);
    const bank = payment.debitAccountId
      ? await this.coa.requireAccountById(tenantId, payment.debitAccountId, manager)
      : await this.coa.requireAccountByCode(tenantId, '1001', manager);
    const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
    await this.journals.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_debit_note_payment',
        sourceId: payment.id,
        memo: `Debit note settlement for ${payment.noteNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: bank.id, debit: amount },
          { accountId: ap.id, credit: amount },
        ],
      },
      manager,
    );
  }
}
