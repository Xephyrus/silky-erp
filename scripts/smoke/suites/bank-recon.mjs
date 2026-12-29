export async function runBankReconSuite({
  req,
  results,
  token,
  cashAccount,
  arAccount,
  journalEntryDate,
  manualJournalPosted,
  postedAfterReopen,
  submitAndApproveGlJournal,
}) {
  const bankAccount = await req('/bank-accounts', {
    method: 'POST',
    token,
    body: {
      code: `BANK-${Date.now().toString(36)}`,
      name: 'Smoke Bank',
      glAccountId: cashAccount.id,
      isActive: true,
    },
  });
  results.push({
    step: 'create-bank-account',
    ok: bankAccount.glAccountId === cashAccount.id && bankAccount.isActive === true,
    id: bankAccount?.id,
  });

  const cashDebitLine = (manualJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 1,
  );
  const bankStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 1,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: 1,
          memo: 'smoke bank inflow',
        },
      ],
    },
  });
  results.push({
    step: 'create-bank-statement',
    ok:
      bankStatement.status === 'DRAFT' &&
      Number(bankStatement.openingBalance) === 0 &&
      Number(bankStatement.closingBalance) === 1 &&
      bankStatement.lines?.length === 1,
    status: bankStatement?.status,
  });

  const reconCandidates = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const candidateHit = (Array.isArray(reconCandidates) ? reconCandidates : []).find(
    (row) => row.journalLineId === cashDebitLine?.id,
  );
  results.push({
    step: 'bank-recon-candidates',
    ok:
      Boolean(candidateHit) &&
      Number(candidateHit.signedAmount) === 1 &&
      Number(candidateHit.openAmount) === 1 &&
      Number(candidateHit.matchedAmount ?? 0) === 0,
    journalLineId: candidateHit?.journalLineId,
    openAmount: candidateHit?.openAmount,
  });

  const matchSuggestions = await req(
    `/bank-statements/${bankStatement.id}/match-suggestions?dateWindowDays=3`,
    { token },
  );
  const suggestionHit = (Array.isArray(matchSuggestions) ? matchSuggestions : []).find(
    (row) => row.lineId === bankStatement.lines[0].id && row.journalLineId === cashDebitLine.id,
  );
  results.push({
    step: 'bank-statement-match-suggestions',
    ok:
      Boolean(suggestionHit) &&
      Number(suggestionHit.amount) === 1 &&
      Number(suggestionHit.dayDelta) === 0,
    journalLineId: suggestionHit?.journalLineId,
    dayDelta: suggestionHit?.dayDelta,
  });

  const matchedStatement = await req(`/bank-statements/${bankStatement.id}/confirm-matches`, {
    method: 'POST',
    token,
    body: {
      matches: [
        {
          lineId: bankStatement.lines[0].id,
          journalLineId: cashDebitLine.id,
        },
      ],
    },
  });
  results.push({
    step: 'bank-statement-confirm-matches',
    ok: matchedStatement.lines?.[0]?.matchedJournalLineId === cashDebitLine.id,
    matchedJournalLineId: matchedStatement.lines?.[0]?.matchedJournalLineId,
  });

  const completedStatement = await req(`/bank-statements/${bankStatement.id}/complete`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-complete',
    ok: completedStatement.status === 'RECONCILED' && Boolean(completedStatement.reconciledAt),
    status: completedStatement?.status,
  });

  const reopenedStatement = await req(`/bank-statements/${bankStatement.id}/reopen`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-reopen',
    ok: reopenedStatement.status === 'DRAFT' && reopenedStatement.reconciledAt == null,
    status: reopenedStatement?.status,
    reconciledAt: reopenedStatement?.reconciledAt,
  });

  let reopenDraftBlocked = false;
  try {
    await req(`/bank-statements/${bankStatement.id}/reopen`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    reopenDraftBlocked = error.status === 400;
  }
  results.push({
    step: 'bank-statement-reopen-draft-blocked',
    ok: reopenDraftBlocked,
  });

  const unmatchedAfterReopen = await req(`/bank-statements/${bankStatement.id}/unmatch`, {
    method: 'POST',
    token,
    body: { lineId: reopenedStatement.lines[0].id },
  });
  results.push({
    step: 'bank-statement-unmatch-after-reopen',
    ok:
      unmatchedAfterReopen.status === 'DRAFT' &&
      unmatchedAfterReopen.lines?.[0]?.matchedJournalLineId == null,
    matchedJournalLineId: unmatchedAfterReopen.lines?.[0]?.matchedJournalLineId,
  });

  const rematchedAfterReopen = await req(`/bank-statements/${bankStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: unmatchedAfterReopen.lines[0].id,
      journalLineId: cashDebitLine.id,
    },
  });
  const recompletedStatement = await req(`/bank-statements/${bankStatement.id}/complete`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-recomplete-after-reopen',
    ok:
      rematchedAfterReopen.lines?.[0]?.matchedJournalLineId === cashDebitLine.id &&
      recompletedStatement.status === 'RECONCILED' &&
      Boolean(recompletedStatement.reconciledAt),
    status: recompletedStatement?.status,
  });

  const cashDebit2Line = (postedAfterReopen.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 2,
  );
  const importStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 5,
      lines: [],
    },
  });
  const importedStatement = await req(`/bank-statements/${importStatement.id}/import`, {
    method: 'POST',
    token,
    body: {
      csv: `txnDate,amount,memo\n${journalEntryDate},5,smoke csv import\n`,
    },
  });
  results.push({
    step: 'bank-statement-csv-import',
    ok:
      importedStatement.status === 'DRAFT' &&
      importedStatement.lines?.length === 1 &&
      Number(importedStatement.lines[0]?.amount) === 5 &&
      importedStatement.lines[0]?.memo === 'smoke csv import',
    lines: importedStatement.lines?.length,
    amount: importedStatement.lines?.[0]?.amount,
  });

  const multiFormatStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 7,
      lines: [],
    },
  });
  const multiFormatImported = await req(`/bank-statements/${multiFormatStatement.id}/import`, {
    method: 'POST',
    token,
    body: {
      format: 'debit_credit',
      csv: `交易日期,借方金额,贷方金额,摘要\n${journalEntryDate},,7,smoke debit credit\n`,
    },
  });
  results.push({
    step: 'bank-statement-multi-format-import',
    ok:
      multiFormatImported.status === 'DRAFT' &&
      multiFormatImported.lines?.length === 1 &&
      Number(multiFormatImported.lines[0]?.amount) === 7 &&
      multiFormatImported.lines[0]?.memo === 'smoke debit credit',
    lines: multiFormatImported.lines?.length,
    amount: multiFormatImported.lines?.[0]?.amount,
  });

  const partialMatched = await req(`/bank-statements/${importStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: importedStatement.lines[0].id,
      journalLineId: cashDebit2Line.id,
      amount: 2,
    },
  });
  const partialMatchedLine = (partialMatched.lines ?? []).find(
    (line) => line.matchedJournalLineId === cashDebit2Line.id,
  );
  const partialRemainderLine = (partialMatched.lines ?? []).find(
    (line) => !line.matchedJournalLineId,
  );
  results.push({
    step: 'bank-statement-partial-match-split',
    ok:
      partialMatched.lines?.length === 2 &&
      Number(partialMatchedLine?.amount) === 2 &&
      Number(partialRemainderLine?.amount) === 3 &&
      partialRemainderLine?.matchedJournalLineId == null,
    matchedAmount: partialMatchedLine?.amount,
    remainderAmount: partialRemainderLine?.amount,
    lines: partialMatched.lines?.length,
  });

  const remainderJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke bank remainder',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 3 },
        { accountId: arAccount.id, credit: 3 },
      ],
    },
  });
  const remainderJournalPosted = await submitAndApproveGlJournal(token, remainderJournalDraft.id);
  const cashDebit3Line = (remainderJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 3,
  );
  const remainderMatched = await req(`/bank-statements/${importStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: partialRemainderLine.id,
      journalLineId: cashDebit3Line.id,
    },
  });
  const importCompleted = await req(`/bank-statements/${importStatement.id}/complete`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-import-partial-complete',
    ok:
      remainderMatched.lines?.every((line) => Boolean(line.matchedJournalLineId)) &&
      importCompleted.status === 'RECONCILED' &&
      Boolean(importCompleted.reconciledAt),
    status: importCompleted?.status,
  });

  const journalPartialDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke journal partial match',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 10 },
        { accountId: arAccount.id, credit: 10 },
      ],
    },
  });
  const journalPartialPosted = await submitAndApproveGlJournal(token, journalPartialDraft.id);
  const cashDebit10Line = (journalPartialPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 10,
  );
  const journalPartialStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 10,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: 4,
          memo: 'smoke jl partial a',
        },
        {
          txnDate: journalEntryDate,
          amount: 6,
          memo: 'smoke jl partial b',
        },
      ],
    },
  });
  const journalPartialMatchA = await req(`/bank-statements/${journalPartialStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: journalPartialStatement.lines[0].id,
      journalLineId: cashDebit10Line.id,
      amount: 4,
    },
  });
  const candidatesAfterPartialA = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const openAfterPartialA = (
    Array.isArray(candidatesAfterPartialA) ? candidatesAfterPartialA : []
  ).find((row) => row.journalLineId === cashDebit10Line.id);
  const journalPartialMatchB = await req(`/bank-statements/${journalPartialStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: journalPartialStatement.lines[1].id,
      journalLineId: cashDebit10Line.id,
      amount: 6,
    },
  });
  const journalPartialCompleted = await req(
    `/bank-statements/${journalPartialStatement.id}/complete`,
    { method: 'POST', token },
  );
  const candidatesAfterFull = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const stillOpenAfterFull = (Array.isArray(candidatesAfterFull) ? candidatesAfterFull : []).find(
    (row) => row.journalLineId === cashDebit10Line.id,
  );
  results.push({
    step: 'bank-statement-journal-partial-match',
    ok:
      journalPartialMatchA.lines?.some(
        (line) => line.matchedJournalLineId === cashDebit10Line.id && Number(line.amount) === 4,
      ) &&
      Number(openAfterPartialA?.openAmount) === 6 &&
      Number(openAfterPartialA?.matchedAmount) === 4 &&
      journalPartialMatchB.lines?.every((line) => Boolean(line.matchedJournalLineId)) &&
      journalPartialCompleted.status === 'RECONCILED' &&
      stillOpenAfterFull == null,
    openAfterPartialA: openAfterPartialA?.openAmount,
    status: journalPartialCompleted?.status,
  });

  // Reversed journals (and their reversal journals) must not be offered for
  // manual candidates or one-click suggestions.
  const reversedAmount = 9.1375;
  const reversedDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke reversed bank candidate',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: reversedAmount },
        { accountId: arAccount.id, credit: reversedAmount },
      ],
    },
  });
  const reversedOriginal = await submitAndApproveGlJournal(token, reversedDraft.id);
  const reversedOriginalCash = (reversedOriginal.lines ?? []).find(
    (line) => line.accountId === cashAccount.id,
  );
  const reversalJournal = await req(`/gl/journals/${reversedOriginal.id}/reverse`, {
    method: 'POST',
    token,
    body: {},
  });
  const reversalCash = (reversalJournal.lines ?? []).find(
    (line) => line.accountId === cashAccount.id,
  );
  const candidatesAfterReversal = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const reversedCandidateIds = new Set(
    (Array.isArray(candidatesAfterReversal) ? candidatesAfterReversal : []).map(
      (row) => row.journalLineId,
    ),
  );
  results.push({
    step: 'bank-recon-candidates-exclude-reversed-journal',
    ok:
      !reversedCandidateIds.has(reversedOriginalCash?.id) &&
      !reversedCandidateIds.has(reversalCash?.id),
  });

  const reversedSuggestionStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: reversedAmount,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: reversedAmount,
          memo: 'smoke reversed journal statement',
        },
      ],
    },
  });
  const reversedSuggestions = await req(
    `/bank-statements/${reversedSuggestionStatement.id}/match-suggestions?dateWindowDays=0`,
    { token },
  );
  results.push({
    step: 'bank-statement-suggestions-exclude-reversed-journal',
    ok:
      Array.isArray(reversedSuggestions) &&
      !reversedSuggestions.some(
        (row) =>
          row.journalLineId === reversedOriginalCash?.id || row.journalLineId === reversalCash?.id,
      ),
    count: Array.isArray(reversedSuggestions) ? reversedSuggestions.length : null,
  });

  // Fee-tolerance UNDER: bank 98 vs journal open 100 → suggest amount 98, kind UNDER.
  const underJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke bank fee under',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 100 },
        { accountId: arAccount.id, credit: 100 },
      ],
    },
  });
  const underJournalPosted = await submitAndApproveGlJournal(token, underJournalDraft.id);
  const underCashLine = (underJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 100,
  );
  const underStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 98,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: 98,
          memo: 'smoke bank under fee',
        },
      ],
    },
  });
  const underSuggestions = await req(
    `/bank-statements/${underStatement.id}/match-suggestions?dateWindowDays=0&feeTolerance=2`,
    { token },
  );
  const underHit = (Array.isArray(underSuggestions) ? underSuggestions : []).find(
    (row) => row.journalLineId === underCashLine?.id,
  );
  results.push({
    step: 'bank-statement-fee-tolerance-under-suggest',
    ok:
      underHit?.kind === 'UNDER' &&
      Number(underHit?.amount) === 98 &&
      Number(underHit?.feeDelta) === 2,
    kind: underHit?.kind,
    amount: underHit?.amount,
    feeDelta: underHit?.feeDelta,
  });
  const underConfirmed = await req(`/bank-statements/${underStatement.id}/confirm-matches`, {
    method: 'POST',
    token,
    body: {
      matches: [{ lineId: underHit.lineId, journalLineId: underHit.journalLineId }],
    },
  });
  const underMatchedLine = (underConfirmed.lines ?? []).find((line) => line.id === underHit.lineId);
  results.push({
    step: 'bank-statement-fee-tolerance-under-confirm',
    ok:
      underMatchedLine?.matchedJournalLineId === underCashLine?.id &&
      Number(underMatchedLine?.amount) === 98 &&
      underConfirmed.lines?.length === 1,
    matchedJournalLineId: underMatchedLine?.matchedJournalLineId,
    amount: underMatchedLine?.amount,
  });

  // Fee-tolerance OVER: bank -102 vs journal open -100 → suggest amount -100, split remainder -2.
  const overJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke bank fee over',
      entryDate: journalEntryDate,
      lines: [
        { accountId: arAccount.id, debit: 100 },
        { accountId: cashAccount.id, credit: 100 },
      ],
    },
  });
  const overJournalPosted = await submitAndApproveGlJournal(token, overJournalDraft.id);
  const overCashLine = (overJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.credit) === 100,
  );
  const overStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: -102,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: -102,
          memo: 'smoke bank over fee',
        },
      ],
    },
  });
  const overSuggestions = await req(
    `/bank-statements/${overStatement.id}/match-suggestions?dateWindowDays=0&feeTolerance=2`,
    { token },
  );
  const overHit = (Array.isArray(overSuggestions) ? overSuggestions : []).find(
    (row) => row.journalLineId === overCashLine?.id,
  );
  results.push({
    step: 'bank-statement-fee-tolerance-over-suggest',
    ok:
      overHit?.kind === 'OVER' &&
      Number(overHit?.amount) === -100 &&
      Number(overHit?.feeDelta) === 2,
    kind: overHit?.kind,
    amount: overHit?.amount,
    feeDelta: overHit?.feeDelta,
  });
  const overConfirmed = await req(`/bank-statements/${overStatement.id}/confirm-matches`, {
    method: 'POST',
    token,
    body: {
      matches: [
        {
          lineId: overHit.lineId,
          journalLineId: overHit.journalLineId,
          amount: overHit.amount,
        },
      ],
    },
  });
  const overMatchedLine = (overConfirmed.lines ?? []).find(
    (line) => line.matchedJournalLineId === overCashLine?.id,
  );
  const overRemainderLine = (overConfirmed.lines ?? []).find(
    (line) => !line.matchedJournalLineId,
  );
  results.push({
    step: 'bank-statement-fee-tolerance-over-confirm-split',
    ok:
      overConfirmed.lines?.length === 2 &&
      Number(overMatchedLine?.amount) === -100 &&
      Number(overRemainderLine?.amount) === -2 &&
      overRemainderLine?.matchedJournalLineId == null,
    matchedAmount: overMatchedLine?.amount,
    remainderAmount: overRemainderLine?.amount,
    lines: overConfirmed.lines?.length,
  });

  return { bankAccount };
}
