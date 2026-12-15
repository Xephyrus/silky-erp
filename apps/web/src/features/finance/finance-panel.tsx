'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { FinanceAgingSection } from './finance-aging-section';
import { FinanceBankSection } from './finance-bank-section';
import { FinanceCashFlowSection } from './finance-cash-flow-section';
import { FinanceGlSection } from './finance-gl-section';
import { FinanceMastersSection } from './finance-masters-section';
import { FinancePeriodsSection } from './finance-periods-section';

export function FinancePanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/finance">{t('finance.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('finance.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="aging">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="aging">{t('finance.tab.aging')}</TabsTrigger>
          <TabsTrigger value="masters">{t('finance.tab.masters')}</TabsTrigger>
          <TabsTrigger value="periods">{t('finance.tab.periods')}</TabsTrigger>
          <TabsTrigger value="cashFlow">{t('finance.tab.cashFlow')}</TabsTrigger>
          <TabsTrigger value="bank">{t('finance.tab.bank')}</TabsTrigger>
          <TabsTrigger value="gl">{t('finance.tab.gl')}</TabsTrigger>
        </TabsList>
        <TabsContent value="aging"><FinanceAgingSection /></TabsContent>
        <TabsContent value="masters"><FinanceMastersSection /></TabsContent>
        <TabsContent value="periods"><FinancePeriodsSection /></TabsContent>
        <TabsContent value="cashFlow"><FinanceCashFlowSection /></TabsContent>
        <TabsContent value="bank"><FinanceBankSection /></TabsContent>
        <TabsContent value="gl"><FinanceGlSection /></TabsContent>
      </Tabs>
    </div>
  );
}
