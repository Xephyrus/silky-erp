'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { PurchaseBillingSection } from './purchase-billing-section';
import { PurchaseOrdersSection } from './purchase-orders-section';
import { PurchaseReturnsSection } from './purchase-returns-section';
import { PurchaseRfqSection } from './purchase-rfq-section';
import { PurchaseVendorsSection } from './purchase-vendors-section';

export function PurchasePanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/purchase">{t('purchase.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('purchase.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="vendors">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="vendors">{t('purchase.tab.vendors')}</TabsTrigger>
          <TabsTrigger value="rfq">{t('purchase.tab.rfq')}</TabsTrigger>
          <TabsTrigger value="orders">{t('purchase.tab.orders')}</TabsTrigger>
          <TabsTrigger value="billing">{t('purchase.tab.billing')}</TabsTrigger>
          <TabsTrigger value="returns">{t('purchase.tab.returns')}</TabsTrigger>
        </TabsList>
        <TabsContent value="vendors"><PurchaseVendorsSection /></TabsContent>
        <TabsContent value="rfq"><PurchaseRfqSection /></TabsContent>
        <TabsContent value="orders"><PurchaseOrdersSection /></TabsContent>
        <TabsContent value="billing"><PurchaseBillingSection /></TabsContent>
        <TabsContent value="returns"><PurchaseReturnsSection /></TabsContent>
      </Tabs>
    </div>
  );
}
