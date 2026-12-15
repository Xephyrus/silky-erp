'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { SalesBillingSection } from './sales-billing-section';
import { SalesMastersSection } from './sales-masters-section';
import { SalesOrdersSection } from './sales-orders-section';
import { SalesQuotesSection } from './sales-quotes-section';
import { SalesReturnsSection } from './sales-returns-section';

export function SalesPanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/sales">{t('sales.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('sales.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="masters">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="masters">{t('sales.tab.masters')}</TabsTrigger>
          <TabsTrigger value="orders">{t('sales.tab.orders')}</TabsTrigger>
          <TabsTrigger value="quotes">{t('sales.tab.quotes')}</TabsTrigger>
          <TabsTrigger value="billing">{t('sales.tab.billing')}</TabsTrigger>
          <TabsTrigger value="returns">{t('sales.tab.returns')}</TabsTrigger>
        </TabsList>
        <TabsContent value="masters">
          <SalesMastersSection />
        </TabsContent>
        <TabsContent value="orders">
          <SalesOrdersSection />
        </TabsContent>
        <TabsContent value="quotes">
          <SalesQuotesSection />
        </TabsContent>
        <TabsContent value="billing">
          <SalesBillingSection />
        </TabsContent>
        <TabsContent value="returns">
          <SalesReturnsSection />
        </TabsContent>
      </Tabs>
    </div>
  );
}
