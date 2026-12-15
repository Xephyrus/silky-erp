'use client';

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { useT } from '../i18n/locale-provider';
import { HrAttendanceSection } from './hr-attendance-section';
import { HrEmployeesSection } from './hr-employees-section';
import { HrLeaveSection } from './hr-leave-section';
import { HrPayrollSection } from './hr-payroll-section';
import { HrShiftsSection } from './hr-shifts-section';

export function HrPanel() {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/hr">{t('hr.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('hr.pageLede')}</p>
        </div>
      </div>

      <Tabs defaultValue="employees">
        <TabsList variant="line" className="w-full flex-wrap justify-start">
          <TabsTrigger value="employees">{t('hr.tab.employees')}</TabsTrigger>
          <TabsTrigger value="attendance">{t('hr.tab.attendance')}</TabsTrigger>
          <TabsTrigger value="shifts">{t('hr.tab.shifts')}</TabsTrigger>
          <TabsTrigger value="leave">{t('hr.tab.leave')}</TabsTrigger>
          <TabsTrigger value="payroll">{t('hr.tab.payroll')}</TabsTrigger>
        </TabsList>
        <TabsContent value="employees">
          <HrEmployeesSection />
        </TabsContent>
        <TabsContent value="attendance">
          <HrAttendanceSection />
        </TabsContent>
        <TabsContent value="shifts">
          <HrShiftsSection />
        </TabsContent>
        <TabsContent value="leave">
          <HrLeaveSection />
        </TabsContent>
        <TabsContent value="payroll">
          <HrPayrollSection />
        </TabsContent>
      </Tabs>
    </div>
  );
}
