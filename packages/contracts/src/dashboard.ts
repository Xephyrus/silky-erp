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
}
