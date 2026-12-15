export interface DashboardSummaryDto {
  purchase: {
    submitted: number;
    partiallyReceived: number;
  };
  sales: {
    confirmed: number;
    partiallyShipped: number;
  };
  inventory: {
    reorderSuggestionCount: number;
  };
  finance: {
    arOpenAmount: number;
    arOpenCount: number;
    apOpenAmount: number;
    apOpenCount: number;
  };
  /** Last six calendar months, oldest first (month = YYYY-MM). */
  trend: DashboardTrendPointDto[];
  approvalStats: DashboardApprovalStatsDto;
  recentOrders: DashboardRecentOrderDto[];
  todos: DashboardTodoDto[];
}

export interface DashboardTrendPointDto {
  month: string;
  purchaseCount: number;
  salesCount: number;
  purchaseAmount: number;
  salesAmount: number;
}

export interface DashboardApprovalStatsDto {
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
  total: number;
}

export interface DashboardRecentOrderDto {
  id: string;
  type: 'purchase' | 'sales';
  number: string;
  status: string;
  partnerName: string | null;
  amount: number;
  createdAt: string;
  href: string;
}

export interface DashboardTodoDto {
  key:
    | 'pendingApprovals'
    | 'purchaseSubmitted'
    | 'salesConfirmed'
    | 'reorderSuggestions';
  count: number;
  href: string;
}
