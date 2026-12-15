'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { InventoryAdjustSection } from './inventory-adjust-section';
import { InventoryMastersSection } from './inventory-masters-section';
import { InventoryStockSection } from './inventory-stock-section';
import { InventoryStocktakeSection } from './inventory-stocktake-section';
import { InventoryTransferSection } from './inventory-transfer-section';

export function InventoryPanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/inventory">{t('inventory.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('inventory.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="masters">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="masters">{t('inventory.tab.masters')}</TabsTrigger>
          <TabsTrigger value="stock">{t('inventory.tab.stock')}</TabsTrigger>
          <TabsTrigger value="stocktake">{t('inventory.tab.stocktake')}</TabsTrigger>
          <TabsTrigger value="adjust">{t('inventory.tab.adjust')}</TabsTrigger>
          <TabsTrigger value="transfer">{t('inventory.tab.transfer')}</TabsTrigger>
        </TabsList>
        <TabsContent value="masters"><InventoryMastersSection /></TabsContent>
        <TabsContent value="stock"><InventoryStockSection /></TabsContent>
        <TabsContent value="stocktake"><InventoryStocktakeSection /></TabsContent>
        <TabsContent value="adjust"><InventoryAdjustSection /></TabsContent>
        <TabsContent value="transfer"><InventoryTransferSection /></TabsContent>
      </Tabs>
    </div>
  );
}
