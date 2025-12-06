export const api = {
  async fetchTransactions() {
    return [
      {
        id: 1,
        date: "2024-01-01",
        description: "Grocery store",
        category: "groceries",
        predicted_category: "groceries",
        confidence: 0.72,
        amount: -50,
        needs_review: false,
      },
    ];
  },
  async fetchAnalytics() {
    return {
      by_category: [
        { category: "groceries", amount: 1200 },
        { category: "transport", amount: 300 },
      ],
      total_withdrawals: 2000,
      total_deposits: 2500,
    };
  },
  async fetchForecast() {
    return [
      { date: "2024-01-01", balance: 1000 },
      { date: "2024-01-02", balance: 980 },
    ];
  },
  async fetchAlerts() {
    return [
      {
        title: "Cushion low",
        severity: "high",
        detail: "Projected balance below 3-month cushion",
        created_at: "now",
      },
    ];
  },
  async submitLabel(id, category) {
    return { id, category };
  },
};
