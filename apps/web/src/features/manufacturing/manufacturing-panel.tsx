'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { ManufacturingBomSection } from './manufacturing-bom-section';
import { ManufacturingMrpSection } from './manufacturing-mrp-section';
import { ManufacturingResourcesSection } from './manufacturing-resources-section';
import { ManufacturingRoutingSection } from './manufacturing-routing-section';
import { ManufacturingWorkOrdersSection } from './manufacturing-work-orders-section';

export function ManufacturingPanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/manufacturing">{t('manufacturing.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('manufacturing.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="bom">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="bom">{t('manufacturing.tab.bom')}</TabsTrigger>
          <TabsTrigger value="resources">{t('manufacturing.tab.resources')}</TabsTrigger>
          <TabsTrigger value="routing">{t('manufacturing.tab.routing')}</TabsTrigger>
          <TabsTrigger value="mrp">{t('manufacturing.tab.mrp')}</TabsTrigger>
          <TabsTrigger value="workOrders">{t('manufacturing.tab.workOrders')}</TabsTrigger>
        </TabsList>
        <TabsContent value="bom"><ManufacturingBomSection /></TabsContent>
        <TabsContent value="resources"><ManufacturingResourcesSection /></TabsContent>
        <TabsContent value="routing"><ManufacturingRoutingSection /></TabsContent>
        <TabsContent value="mrp"><ManufacturingMrpSection /></TabsContent>
        <TabsContent value="workOrders"><ManufacturingWorkOrdersSection /></TabsContent>
      </Tabs>
    </div>
  );
}
