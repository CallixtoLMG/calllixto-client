import {
  ANALYTICS_GROUP_BY,
  ANALYTICS_SALES_RANKING_ASSOCIATIONS,
  ANALYTICS_SALES_RANKING_DIMENSIONS,
} from "./analytics.constants";
import {
  getAnalyticsGroupByForRange,
  getAnalyticsRangeDayCount,
} from "./analytics.utils";

const defaultRange = {
  from: "2026-08-01",
  to: "2026-08-31",
};

const defaultComparisonRange = {
  from: "2026-07-01",
  to: "2026-07-31",
};

const toDay = (day) => String(day).padStart(2, "0");
const toDate = (month, day) => `2026-${month}-${toDay(day)}`;

const historicalProducts = {
  cetol: { productId: "CECE93106", name: "Cetol Classic Brillante Natural 4 Lts.", brandId: "brand-cetol", brandName: "CETOL", supplierId: "supplier-cetol", supplierName: "CETOL" },
  sherwin: { productId: "SHER22011", name: "Sherwin Williams Loxon Exterior 20 Lts.", brandId: "brand-sherwin", brandName: "SHERWIN", supplierId: "supplier-sherwin", supplierName: "Sherwin Williams" },
  sinteplast: { productId: "SIN91802", name: "Pintura látex premium interior y exterior lavable blanco mate balde de 20 litros", brandId: "brand-sinteplast", brandName: "SINTEPLAST", supplierId: "supplier-sinteplast", supplierName: "Sinteplast" },
  plavicon: { productId: "PLAV45077", name: "Plavicon Membrana Liquida Fibrada 20 Kg.", brandId: "brand-plavicon", brandName: "PLAVICON", supplierId: "supplier-plavicon", supplierName: "Plavicon" },
  alba: { productId: "ALBA12004", name: "Alba Latex Interior Mate 20 Lts.", brandId: "brand-alba", brandName: "ALBA", supplierId: "supplier-akzo", supplierName: "Akzo Nobel" },
  rodillo: { productId: "GEN00018", name: "Rodillo profesional microfibra alta densidad 22 cm" },
};

const currentProductAssociations = {
  CECE93106: { brandId: "brand-plavicon", brandName: "PLAVICON", supplierId: "supplier-sherwin", supplierName: "Sherwin Williams" },
  SHER22011: { brandId: "brand-sherwin", brandName: "SHERWIN", supplierId: "supplier-sherwin", supplierName: "Sherwin Williams" },
  PLAV45077: { brandId: "brand-plavicon", brandName: "PLAVICON", supplierId: "supplier-plavicon", supplierName: "Plavicon" },
  ALBA12004: { supplierId: "supplier-akzo", supplierName: "Akzo Nobel" },
  GEN00018: { brandId: "brand-accessories", brandName: "ACCESORIOS" },
};

const COST_MODES = {
  KNOWN: "known",
  PARTIAL: "partial",
  ZERO: "zero",
  NULL: "null",
  MISSING: "missing",
};

const buildSaleLines = ({ revenue, marginRate, product, quantity, costMode = COST_MODES.KNOWN, unknownCostLine }) => {
  const line = { ...historicalProducts[product], quantity, revenue };
  if (costMode === COST_MODES.ZERO) {
    return [{ ...line, cost: 0 }];
  }

  if (costMode === COST_MODES.NULL) {
    return [{ ...line, cost: null }];
  }

  if (costMode === COST_MODES.MISSING) {
    return [line];
  }

  if (costMode === COST_MODES.PARTIAL) {
    const knownRevenue = revenue - unknownCostLine.revenue;

    return [
      {
        ...line,
        revenue: knownRevenue,
        cost: Math.round(knownRevenue * (1 - marginRate)),
      },
      {
        ...historicalProducts[unknownCostLine.product],
        quantity: unknownCostLine.quantity,
        revenue: unknownCostLine.revenue,
        cost: null,
      },
    ];
  }

  return [{
    ...line,
    cost: Math.round(revenue * (1 - marginRate)),
  }];
};

const buildSalesRecords = (month, entries) =>
  entries.map(([day, revenue, salesCount, marginRate, product, quantity, options = {}], index) => ({
    saleId: `sale-2026-${month}-${toDay(day)}-${index}`,
    confirmedAt: toDate(month, day),
    periodStart: toDate(month, day),
    revenue,
    salesCount,
    lines: buildSaleLines({
      revenue,
      marginRate,
      product,
      quantity,
      costMode: options.costMode,
      unknownCostLine: options.unknownCostLine,
    }),
    ...(options.cancelledAt ? {
      cancelledAt: options.cancelledAt,
      cancelledRevenue: options.cancelledRevenue ?? revenue,
    } : {}),
  }));

const salesRecords = [
  ...buildSalesRecords("05", [
    [3, 132000, 7, 0.24, "cetol", 8],
    [13, 185000, 9, 0.27, "sherwin", 5],
    [14, 221000, 11, 0.28, "sinteplast", 7],
    [19, 174000, 8, 0.25, "rodillo", 29],
    [24, 296000, 13, 0.29, "plavicon", 11],
    [29, 244000, 10, 0.26, "alba", 12],
  ]),
  ...buildSalesRecords("06", [
    [2, 198000, 9, 0.26, "cetol", 10],
    [5, 226000, 11, 0.27, "sherwin", 8],
    [11, 317000, 15, 0.29, "sinteplast", 12],
    [16, 284000, 13, 0.28, "rodillo", 38],
    [20, 351000, 16, 0.30, "cetol", 15],
    [25, 269000, 12, 0.27, "plavicon", 13],
    [28, 308000, 14, 0.28, "alba", 11],
  ]),
  ...buildSalesRecords("07", [
    [1, 228000, 10, 0.27, "cetol", 10],
    [3, 251000, 12, 0.28, "sherwin", 8],
    [5, 306000, 14, 0.29, "rodillo", 41],
    [8, 318000, 15, 0.28, "plavicon", 12],
    [10, 337000, 16, 0.30, "cetol", 16],
    [13, 348000, 16, 0.27, "sinteplast", 11],
    [14, 362000, 17, 0.29, "alba", 14],
    [16, 341000, 15, 0.30, "sherwin", 13],
    [20, 347000, 16, 0.28, "rodillo", 45],
    [21, 388000, 18, 0.30, "cetol", 18],
    [22, 413000, 19, 0.29, "plavicon", 17],
    [24, 326000, 15, 0.28, "alba", 15],
    [26, 305000, 14, 0.27, "sinteplast", 12],
    [27, 343000, 16, 0.29, "sherwin", 11],
    [28, 391000, 18, 0.30, "cetol", 17],
    [29, 442000, 20, 0.31, "plavicon", 15],
    [30, 387000, 18, 0.29, "rodillo", 49],
    [31, 336000, 16, 0.28, "alba", 13],
  ]),
  ...buildSalesRecords("08", [
    [1, 250000, 12, 0.29, "cetol", 13],
    [2, 272000, 13, 0.28, "sherwin", 9],
    [4, 309000, 14, 0.30, "sinteplast", 12],
    [5, 336000, 16, 0.29, "rodillo", 42],
    [7, 266000, 12, 0.28, "alba", 11],
    [8, 352000, 16, 0.30, "plavicon", 16],
    [9, 371000, 17, 0.31, "cetol", 19],
    [10, 318000, 15, 0.29, "sherwin", 12],
    [13, 396000, 18, 0.31, "sinteplast", 16],
    [14, 418000, 19, 0.30, "rodillo", 57],
    [15, 365000, 17, 0.29, "alba", 13],
    [16, 338000, 15, 0.28, "plavicon", 11],
    [19, 301000, 14, 0.29, "sherwin", 10],
    [20, 389000, 18, 0.30, "cetol", 19, { cancelledAt: "2026-09-05" }],
    [21, 426000, 20, 0.31, "cetol", 21],
    [22, 455000, 21, 0.30, "plavicon", 19],
    [25, 298000, 13, 0.28, "alba", 12],
    [26, 332000, 15, 0.29, "sinteplast", 14],
    [27, 381000, 17, 0.30, "sherwin", 13],
    [28, 447000, 20, 0.31, "rodillo", 62],
    [29, 493000, 22, 0.32, "cetol", 25],
    [30, 421000, 19, 0.30, "plavicon", 15],
    [31, 365000, 17, 0.29, "sinteplast", 13],
  ]),
  ...buildSalesRecords("09", [
    [10, 120000, 6, 0.30, "sherwin", 3, {
      costMode: COST_MODES.PARTIAL,
      cancelledAt: "2026-10-05",
      unknownCostLine: { product: "rodillo", quantity: 8, revenue: 48000 },
    }],
    [12, 50000, 2, 1, "cetol", 2, { costMode: COST_MODES.ZERO }],
  ]),
  ...buildSalesRecords("10", [
    [1, 90000, 4, 0.30, "sinteplast", 5, { costMode: COST_MODES.NULL }],
    [2, 70000, 3, 0.30, "rodillo", 12, { costMode: COST_MODES.MISSING, cancelledAt: "2026-10-06" }],
    [8, 100000, 1, 0.30, "alba", 4, { cancelledAt: "2026-10-08" }],
  ]),
].sort((a, b) => a.confirmedAt.localeCompare(b.confirmedAt));

const EXPENSE_STATES = {
  PENDING: "PENDING",
  PAID: "PAID",
  CANCELLED: "CANCELLED",
};

const EXPENSE_CATEGORIES = {
  RENT: { name: "Alquiler", color: "blue", description: "Gastos de alquiler." },
  MAINTENANCE: { name: "Mantenimiento", color: "teal", description: "Mantenimiento del establecimiento." },
  OPERATIONS: { name: "Insumos operativos", color: "orange", description: "Insumos de operacion." },
  LOGISTICS: { name: "Logistica", color: "purple", description: "Envios y traslados." },
  PAYROLL: { name: "Sueldos y honorarios", color: "green", description: "Equipo y servicios profesionales." },
  SERVICES: { name: "Servicios", color: "yellow", description: "Servicios recurrentes." },
};

const createPaymentHistory = (payments = []) =>
  payments.reduce((result, [date, amount, method = "transferencia"], index) => {
    const id = `payment-${date.replaceAll("-", "")}-${index + 1}`;

    result[id] = {
      id,
      date,
      amount,
      method,
    };

    return result;
  }, {});

const getExpensePayments = (expense) => Object.values(expense.paymentHistory ?? {});

const createExpenseRecord = ({
  amount,
  cancelledAt,
  categories,
  createdAt,
  expirationDate,
  name,
  payments = [],
  primaryCategory,
  state,
}) => {
  const paymentHistory = createPaymentHistory(payments);
  const paidAmount = getExpensePayments({ paymentHistory }).reduce((total, payment) => total + payment.amount, 0);

  return {
    id: `expense-${createdAt}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    amount,
    categories,
    createdAt,
    expirationDate: expirationDate ?? createdAt,
    name,
    paidAmount,
    paymentHistory,
    primaryCategory,
    state: state ?? (cancelledAt ? EXPENSE_STATES.CANCELLED : (paidAmount >= amount ? EXPENSE_STATES.PAID : EXPENSE_STATES.PENDING)),
    ...(cancelledAt ? { cancelledAt } : {}),
  };
};

const expenseRecords = [
  createExpenseRecord({ createdAt: "2026-05-04", name: "Servicios", amount: 78000, payments: [["2026-05-05", 78000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-05-12", name: "Alquiler", amount: 185000, payments: [["2026-05-12", 185000]], primaryCategory: EXPENSE_CATEGORIES.RENT, categories: [EXPENSE_CATEGORIES.RENT] }),
  createExpenseRecord({ createdAt: "2026-05-21", name: "Insumos operativos", amount: 52000, payments: [["2026-05-28", 26000]], primaryCategory: EXPENSE_CATEGORIES.OPERATIONS, categories: [EXPENSE_CATEGORIES.OPERATIONS] }),
  createExpenseRecord({ createdAt: "2026-06-03", name: "Servicios", amount: 92000, payments: [["2026-06-03", 92000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-06-10", name: "Sueldos y honorarios", amount: 245000, payments: [["2026-06-15", 170000]], primaryCategory: EXPENSE_CATEGORIES.PAYROLL, categories: [EXPENSE_CATEGORIES.PAYROLL] }),
  createExpenseRecord({ createdAt: "2026-06-17", name: "Logistica", amount: 84000, payments: [["2026-06-17", 84000]], primaryCategory: EXPENSE_CATEGORIES.LOGISTICS, categories: [EXPENSE_CATEGORIES.LOGISTICS] }),
  createExpenseRecord({ createdAt: "2026-06-26", name: "Insumos operativos", amount: 61000, payments: [["2026-06-30", 30000]], primaryCategory: EXPENSE_CATEGORIES.OPERATIONS, categories: [EXPENSE_CATEGORIES.OPERATIONS] }),
  createExpenseRecord({ createdAt: "2026-07-02", name: "Servicios", amount: 118000, payments: [["2026-07-02", 118000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-07-08", name: "Alquiler", amount: 210000, payments: [["2026-07-08", 210000]], primaryCategory: EXPENSE_CATEGORIES.RENT, categories: [EXPENSE_CATEGORIES.RENT] }),
  createExpenseRecord({ createdAt: "2026-07-12", name: "Sueldos y honorarios", amount: 310000, payments: [["2026-07-20", 240000]], primaryCategory: EXPENSE_CATEGORIES.PAYROLL, categories: [EXPENSE_CATEGORIES.PAYROLL] }),
  createExpenseRecord({ createdAt: "2026-07-18", name: "Logistica", amount: 126000, payments: [["2026-07-25", 80000]], primaryCategory: EXPENSE_CATEGORIES.LOGISTICS, categories: [EXPENSE_CATEGORIES.LOGISTICS] }),
  createExpenseRecord({ createdAt: "2026-07-24", name: "Servicios", amount: 94000, payments: [["2026-07-24", 94000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-07-29", name: "Insumos operativos", amount: 76000, payments: [["2026-07-31", 38000]], primaryCategory: EXPENSE_CATEGORIES.OPERATIONS, categories: [EXPENSE_CATEGORIES.OPERATIONS] }),
  createExpenseRecord({ createdAt: "2026-08-01", name: "Internet oficina", amount: 46000, payments: [["2026-08-01", 46000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-08-05", name: "Abono de telefonia, conectividad, soporte tecnico del local principal y mantenimiento extendido de infraestructura de red corporativa", amount: 65000, payments: [["2026-08-10", 30000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-08-04", name: "Servicio mensual de mantenimiento preventivo y reparación general del establecimiento", amount: 128000, payments: [["2026-08-04", 128000]], primaryCategory: EXPENSE_CATEGORIES.MAINTENANCE, categories: [EXPENSE_CATEGORIES.SERVICES, EXPENSE_CATEGORIES.MAINTENANCE] }),
  createExpenseRecord({ createdAt: "2026-08-07", name: "Logistica", amount: 62000, payments: [["2026-08-07", 62000]], categories: [EXPENSE_CATEGORIES.LOGISTICS] }),
  createExpenseRecord({ createdAt: "2026-08-10", name: "Sueldos y honorarios", amount: 174000, payments: [["2026-08-15", 120000]], primaryCategory: EXPENSE_CATEGORIES.PAYROLL, categories: [EXPENSE_CATEGORIES.PAYROLL] }),
  createExpenseRecord({ createdAt: "2026-08-14", name: "Insumos operativos", amount: 94000, payments: [["2026-08-21", 47000]], primaryCategory: EXPENSE_CATEGORIES.OPERATIONS, categories: [EXPENSE_CATEGORIES.OPERATIONS] }),
  createExpenseRecord({ createdAt: "2026-08-18", name: "Alquiler", amount: 156000, payments: [["2026-08-18", 156000]], primaryCategory: EXPENSE_CATEGORIES.RENT, categories: [EXPENSE_CATEGORIES.RENT] }),
  createExpenseRecord({ createdAt: "2026-08-22", name: "Servicios municipales pendientes de liquidacion", amount: 85000, primaryCategory: EXPENSE_CATEGORIES.SERVICES, categories: [EXPENSE_CATEGORIES.SERVICES] }),
  createExpenseRecord({ createdAt: "2026-08-26", name: "Sueldos y honorarios", amount: 218000, payments: [["2026-08-31", 85000]], primaryCategory: EXPENSE_CATEGORIES.PAYROLL, categories: [EXPENSE_CATEGORIES.PAYROLL] }),
  createExpenseRecord({ createdAt: "2026-08-29", name: "Seguro integral del local", amount: 49000, payments: [["2026-09-03", 49000]], primaryCategory: EXPENSE_CATEGORIES.RENT, categories: [EXPENSE_CATEGORIES.RENT] }),
  createExpenseRecord({ createdAt: "2026-08-30", name: "Alquiler deposito auxiliar", amount: 203000, payments: [["2026-08-31", 36000]], cancelledAt: "2026-09-05", primaryCategory: EXPENSE_CATEGORIES.RENT, categories: [EXPENSE_CATEGORIES.RENT] }),
  createExpenseRecord({ createdAt: "2026-09-10", name: "Reparacion menor de mostrador", amount: 58000, payments: [["2026-09-11", 12000], ["2026-09-12", 16000]], primaryCategory: EXPENSE_CATEGORIES.MAINTENANCE, categories: [EXPENSE_CATEGORIES.MAINTENANCE] }),
  createExpenseRecord({ createdAt: "2026-11-01", name: "Insumos sin pagar", amount: 10000, primaryCategory: EXPENSE_CATEGORIES.OPERATIONS }),
  createExpenseRecord({ createdAt: "2026-11-02", name: "Servicio con pago parcial", amount: 20000, payments: [["2026-11-04", 5000]], primaryCategory: EXPENSE_CATEGORIES.SERVICES }),
  createExpenseRecord({ createdAt: "2026-11-03", name: "Flete pagado", amount: 30000, payments: [["2026-11-04", 30000]], primaryCategory: EXPENSE_CATEGORIES.LOGISTICS }),
  createExpenseRecord({ createdAt: "2026-11-10", name: "Mantenimiento anulado sin pagos", amount: 40000, cancelledAt: "2026-11-20", primaryCategory: EXPENSE_CATEGORIES.MAINTENANCE }),
  createExpenseRecord({ createdAt: "2026-11-11", name: "Alquiler anulado con pago parcial", amount: 50000, payments: [["2026-11-12", 12000]], cancelledAt: "2026-11-20", primaryCategory: EXPENSE_CATEGORIES.RENT }),
  createExpenseRecord({ createdAt: "2026-11-11", name: "Servicio anulado con pago total", amount: 60000, payments: [["2026-11-14", 60000]], cancelledAt: "2026-11-20", primaryCategory: EXPENSE_CATEGORIES.SERVICES }),
].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const analyticsExpenseMockRecords = expenseRecords;

const isInRange = (date, range) => date >= range.from && date <= range.to;
const ONE_DAY_MS = 86400000;

const toIsoDate = (date) => date.toISOString().slice(0, 10);

const addDays = (date, days) => {
  const nextDate = new Date(`${date}T00:00:00`);
  nextDate.setDate(nextDate.getDate() + days);

  return toIsoDate(nextDate);
};

const getPreviousRange = (range) => {
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  const dayCount = Math.max(1, Math.round((to - from) / 86400000) + 1);
  const previousTo = new Date(from);
  previousTo.setDate(previousTo.getDate() - 1);
  const previousFrom = new Date(previousTo);
  previousFrom.setDate(previousFrom.getDate() - dayCount + 1);

  return {
    from: previousFrom.toISOString().slice(0, 10),
    to: previousTo.toISOString().slice(0, 10),
  };
};

const getConfirmedSalesForRange = (range) => salesRecords.filter(({ confirmedAt }) => isInRange(confirmedAt, range));
const getCancellationEventsForRange = (range) => salesRecords.filter(({ cancelledAt }) => cancelledAt && isInRange(cancelledAt, range));
const getExpensesForRange = (range, records = expenseRecords) => records.filter(({ createdAt }) => isInRange(createdAt, range));
const getExpenseCancellationEventsForRange = (range, records = expenseRecords) => records.filter(({ cancelledAt }) => cancelledAt && isInRange(cancelledAt, range));
const getExpensePrimaryCategory = (item) => item.primaryCategory?.name ?? "Sin categoría principal";
const getPaidAmountAtCutoff = (item, cutoffDate) =>
  sum(getExpensePayments(item).filter(({ date }) => date <= cutoffDate), "amount");
const getExpenseStateAtCutoff = (item, cutoffDate, paidAtCutoff) => {
  if (item.cancelledAt && item.cancelledAt <= cutoffDate) return EXPENSE_STATES.CANCELLED;
  return paidAtCutoff >= item.amount ? EXPENSE_STATES.PAID : EXPENSE_STATES.PENDING;
};
const expenseStateLabels = {
  [EXPENSE_STATES.CANCELLED]: "Anulado",
  [EXPENSE_STATES.PAID]: "Pagado",
  [EXPENSE_STATES.PENDING]: "Pendiente",
};
const mapExpenseRegistrationDetail = (item, cutoffDate) => {
  const paidAtCutoff = getPaidAmountAtCutoff(item, cutoffDate);
  const state = getExpenseStateAtCutoff(item, cutoffDate, paidAtCutoff);

  return {
    id: item.id,
    category: getExpensePrimaryCategory(item),
    name: item.name,
    date: item.createdAt,
    eventLabel: "Alta",
    amount: item.amount,
    paidAmount: 0,
    pendingAmount: state === EXPENSE_STATES.PENDING ? Math.max(item.amount - paidAtCutoff, 0) : 0,
    state,
    stateLabel: expenseStateLabels[state],
  };
};
const mapExpenseCancellationDetail = (item) => ({
  id: `${item.id}_cancelled`,
  category: getExpensePrimaryCategory(item),
  name: item.name,
  date: item.cancelledAt,
  eventLabel: "Anulación",
  amount: -item.amount,
  paidAmount: 0,
  pendingAmount: 0,
  state: EXPENSE_STATES.CANCELLED,
  stateLabel: expenseStateLabels[EXPENSE_STATES.CANCELLED],
});

const getExpenseActivity = (range, records = expenseRecords) => {
  const registered = getExpensesForRange(range, records).map((item) => mapExpenseRegistrationDetail(item, range.to));
  const cancellations = getExpenseCancellationEventsForRange(range, records).map(mapExpenseCancellationDetail);
  const payments = records.flatMap((item) => {
    const paymentsInRange = getExpensePayments(item).filter(({ date }) => isInRange(date, range));
    if (!paymentsInRange.length) return [];

    const state = getExpenseStateAtCutoff(item, range.to, getPaidAmountAtCutoff(item, range.to));
    return paymentsInRange.map((payment) => ({
      id: `${item.id}_${payment.id}`,
      category: getExpensePrimaryCategory(item),
      name: item.name,
      date: payment.date,
      eventLabel: "Pago",
      amount: 0,
      paidAmount: payment.amount,
      pendingAmount: 0,
      state,
      stateLabel: expenseStateLabels[state],
    }));
  });

  return [...registered, ...cancellations, ...payments];
};

const summarizeExpenseActivity = (items) => {
  const registeredAmount = sum(items.filter(({ eventLabel }) => eventLabel === "Alta"), "amount");
  const cancellationsAmount = 0 - sum(items.filter(({ eventLabel }) => eventLabel === "Anulación"), "amount");
  return {
    registeredAmount,
    cancellationsAmount,
    netExpense: registeredAmount - cancellationsAmount,
    paidAmount: sum(items, "paidAmount"),
    cancelledExpensesPaidAmount: sum(items.filter(({ state }) => state === EXPENSE_STATES.CANCELLED), "paidAmount"),
    pendingAmount: sum(items, "pendingAmount"),
  };
};
const buildDayBucket = ({ periodStart, netSales, salesCount, grossProfit }) => ({
  periodEnd: periodStart,
  periodLabel: periodStart,
  periodStart,
  netSales,
  salesCount,
  grossProfit,
});

const buildEmptyDayBucket = (periodStart) =>
  buildDayBucket({
    periodStart,
    netSales: 0,
    salesCount: 0,
    grossProfit: 0,
  });

const buildDailySalesBuckets = (range) => {
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  const dayCount = Math.max(0, Math.round((to - from) / ONE_DAY_MS) + 1);

  return Array.from({ length: dayCount }, (_, index) => {
    const periodStart = addDays(range.from, index);
    const dailySummary = summarizeSales({ from: periodStart, to: periodStart });

    return buildDayBucket({
      periodStart,
      netSales: dailySummary.netSales,
      salesCount: dailySummary.salesCount,
      grossProfit: dailySummary.grossProfit ?? 0,
    });
  });
};

const buildEmptyDailySalesBuckets = (range) =>
  buildDailySalesBuckets(range).map(({ periodStart }) => buildEmptyDayBucket(periodStart));

const aggregateBuckets = (dailyBuckets, bucketRanges) =>
  bucketRanges.map(({ periodStart, periodEnd, periodLabel }) => {
    const items = dailyBuckets.filter((item) => isInRange(item.periodStart, { from: periodStart, to: periodEnd }));

    return {
      periodStart,
      periodEnd,
      periodLabel,
      netSales: sum(items, "netSales"),
      salesCount: sum(items, "salesCount"),
      grossProfit: sum(items, "grossProfit"),
    };
  });

const getWeekBucketRanges = (range) => {
  const dayCount = getAnalyticsRangeDayCount(range);
  const bucketCount = Math.ceil(dayCount / 7);

  return Array.from({ length: bucketCount }, (_, index) => {
    const periodStart = addDays(range.from, index * 7);
    const periodEnd = addDays(periodStart, Math.min(6, dayCount - (index * 7) - 1));

    return {
      periodStart,
      periodEnd,
      periodLabel: `${periodStart} - ${periodEnd}`,
    };
  });
};

const getMonthBucketRanges = (range) => {
  const ranges = [];
  let cursor = new Date(`${range.from}T00:00:00`);
  const lastDate = new Date(`${range.to}T00:00:00`);

  while (cursor <= lastDate) {
    const periodStart = toIsoDate(cursor);
    const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const periodEnd = toIsoDate(monthEnd < lastDate ? monthEnd : lastDate);

    ranges.push({
      periodStart,
      periodEnd,
      periodLabel: periodStart,
    });

    cursor = new Date(`${periodEnd}T00:00:00`);
    cursor.setDate(cursor.getDate() + 1);
  }

  return ranges;
};

const getRelativeBucketRanges = (range, sourceBucketRanges) => {
  let cursor = range.from;

  return sourceBucketRanges.map(({ periodStart, periodEnd, periodLabel }) => {
    const dayCount = getAnalyticsRangeDayCount({ from: periodStart, to: periodEnd });
    const relativeStart = cursor;
    const relativeEnd = addDays(relativeStart, dayCount - 1);

    cursor = addDays(relativeEnd, 1);

    return {
      periodStart: relativeStart,
      periodEnd: relativeEnd,
      periodLabel,
    };
  });
};

const buildGroupedSalesBuckets = ({ range, previousRange, groupBy, empty = false }) => {
  const currentDaily = empty ? buildEmptyDailySalesBuckets(range) : buildDailySalesBuckets(range);
  const previousDaily = empty ? buildEmptyDailySalesBuckets(previousRange) : buildDailySalesBuckets(previousRange);
  const bucketRanges = groupBy === ANALYTICS_GROUP_BY.MONTH
    ? getMonthBucketRanges(range)
    : getWeekBucketRanges(range);
  const previousBucketRanges = getRelativeBucketRanges(previousRange, bucketRanges);

  return {
    current: aggregateBuckets(currentDaily, bucketRanges),
    previous: aggregateBuckets(previousDaily, previousBucketRanges),
  };
};

const buildEmptyGroupedSalesBuckets = (range, groupBy) =>
  buildGroupedSalesBuckets({
    range,
    previousRange: getPreviousRange(range),
    groupBy,
    empty: true,
  });

const sum = (items, field) => items.reduce((total, item) => total + Number(item[field] ?? 0), 0);
const isKnownCost = (line) => line.cost !== null && line.cost !== undefined;
const changePct = (value, previousValue) => {
  if (!Number.isFinite(value) || !Number.isFinite(previousValue) || previousValue === 0) return null;
  return Number((((value - previousValue) / previousValue) * 100).toFixed(2));
};

const getAverageTicket = (amount, salesCount) => salesCount > 0 ? Number((amount / salesCount).toFixed(2)) : null;

const buildTicketMetric = (value, previousValue) => ({
  value,
  previousValue,
  isAvailable: value !== null,
  changePct: changePct(value, previousValue),
});

const summarizeMargin = (sales) =>
  sales.reduce((result, sale) => {
    sale.lines.forEach((line) => {
      if (!isKnownCost(line)) {
        result.revenueWithoutKnownCost += Math.abs(line.revenue);
        return;
      }

      result.hasKnownCost = true;
      result.revenueWithKnownCost += Math.abs(line.revenue);
      result.knownCostRevenue += line.revenue;
      result.grossProfit += line.revenue - line.cost;
    });

    return result;
  }, {
    grossProfit: 0,
    hasKnownCost: false,
    knownCostRevenue: 0,
    revenueWithKnownCost: 0,
    revenueWithoutKnownCost: 0,
  });

const buildMarginCoverage = ({ revenueWithKnownCost, revenueWithoutKnownCost }) => {
  const totalRevenue = revenueWithKnownCost + revenueWithoutKnownCost;

  return {
    revenueWithKnownCost,
    revenueWithoutKnownCost,
    percentage: totalRevenue ? Number(((revenueWithKnownCost / totalRevenue) * 100).toFixed(2)) : 0,
  };
};

const getMarginTooltip = (coverage, hasKnownCost) => {
  if (!hasKnownCost) {
    return "No hay costos informados para calcular el margen de este período.";
  }

  if (coverage.revenueWithoutKnownCost > 0) {
    return `El margen fue calculado sobre el ${coverage.percentage}% del volumen de confirmaciones y anulaciones que tiene costo informado.`;
  }

  return null;
};

const buildMarginMetric = ({ value, previousValue, coverage, hasKnownCost, isPercentagePoints = false }) => {
  const isAvailable = Number.isFinite(value);
  const currentValue = isAvailable ? value : null;
  const marginTooltip = getMarginTooltip(coverage, hasKnownCost);

  return {
    value: currentValue,
    previousValue: isAvailable ? previousValue : null,
    isAvailable,
    marginCoverage: coverage,
    ...(marginTooltip ? { tooltip: marginTooltip, hasWarning: hasKnownCost && coverage.revenueWithoutKnownCost > 0 } : {}),
    ...(isPercentagePoints
      ? {
        changePercentagePoints: Number.isFinite(currentValue) && Number.isFinite(previousValue)
          ? Number((currentValue - previousValue).toFixed(2))
          : null,
      }
      : { changePct: changePct(currentValue, previousValue) }),
  };
};

const summarizeSales = (range) => {
  const confirmedSales = getConfirmedSalesForRange(range);
  const cancellationEvents = getCancellationEventsForRange(range);
  const confirmedRevenue = sum(confirmedSales, "revenue");
  const cancellationsRevenue = sum(cancellationEvents, "cancelledRevenue");
  const netSales = confirmedRevenue - cancellationsRevenue;
  const salesCount = sum(confirmedSales, "salesCount");
  const confirmedMargin = summarizeMargin(confirmedSales);
  const cancelledMargin = summarizeMargin(cancellationEvents);
  const hasKnownCost = confirmedMargin.hasKnownCost || cancelledMargin.hasKnownCost;
  const adjustedRevenue = confirmedMargin.knownCostRevenue - cancelledMargin.knownCostRevenue;
  const grossProfit = confirmedMargin.grossProfit - cancelledMargin.grossProfit;
  const marginCoverage = buildMarginCoverage({
    revenueWithKnownCost: confirmedMargin.revenueWithKnownCost + cancelledMargin.revenueWithKnownCost,
    revenueWithoutKnownCost: confirmedMargin.revenueWithoutKnownCost + cancelledMargin.revenueWithoutKnownCost,
  });

  return {
    confirmedRevenue,
    cancellationsRevenue,
    netSales,
    salesCount,
    confirmedAverageTicket: getAverageTicket(confirmedRevenue, salesCount),
    averageTicket: getAverageTicket(netSales, salesCount),
    grossProfit: hasKnownCost ? grossProfit : null,
    grossMargin: adjustedRevenue > 0
      ? Number(((grossProfit / adjustedRevenue) * 100).toFixed(2))
      : null,
    marginCoverage,
  };
};

const summarizeExpenseMovements = (range) => {
  const registeredAmount = sum(getExpensesForRange(range), "amount");
  const cancellationsAmount = sum(getExpenseCancellationEventsForRange(range), "amount");
  return {
    registeredAmount,
    cancellationsAmount,
    netExpense: registeredAmount - cancellationsAmount,
  };
};

export const buildMockOverview = ({ range = defaultRange, comparisonRange = getPreviousRange(range) }) => {
  const currentSales = summarizeSales(range);
  const previousSales = summarizeSales(comparisonRange);
  const expenses = summarizeExpenseMovements(range);
  const previousExpenses = summarizeExpenseMovements(comparisonRange);

  return {
    range,
    comparisonRange,
    kpis: {
      netSales: {
        value: currentSales.netSales,
        previousValue: previousSales.netSales,
        changePct: changePct(currentSales.netSales, previousSales.netSales),
      },
      salesCount: {
        value: currentSales.salesCount,
        previousValue: previousSales.salesCount,
        changePct: changePct(currentSales.salesCount, previousSales.salesCount),
      },
      confirmedAverageTicket: buildTicketMetric(currentSales.confirmedAverageTicket, previousSales.confirmedAverageTicket),
      averageTicket: buildTicketMetric(currentSales.averageTicket, previousSales.averageTicket),
      grossProfit: {
        ...buildMarginMetric({
          value: currentSales.grossProfit,
          previousValue: previousSales.grossProfit,
          coverage: currentSales.marginCoverage,
          hasKnownCost: currentSales.grossProfit !== null,
        }),
      },
      grossMargin: {
        ...buildMarginMetric({
          value: currentSales.grossMargin,
          previousValue: previousSales.grossMargin,
          coverage: currentSales.marginCoverage,
          hasKnownCost: currentSales.grossProfit !== null,
          isPercentagePoints: true,
        }),
      },
      expenses: {
        value: expenses.netExpense,
        previousValue: previousExpenses.netExpense,
        changePct: changePct(expenses.netExpense, previousExpenses.netExpense),
      },
      netExpense: {
        value: expenses.netExpense,
        previousValue: previousExpenses.netExpense,
        changePct: changePct(expenses.netExpense, previousExpenses.netExpense),
      },
    },
    salesComposition: {
      confirmedSales: currentSales.confirmedRevenue,
      cancellations: currentSales.cancellationsRevenue,
      netSales: currentSales.netSales,
    },
    marginCoverage: currentSales.marginCoverage,
  };
};

export const buildMockSalesTimeseries = ({ range = defaultRange, groupBy } = {}) => {
  const resolvedGroupBy = groupBy ?? getAnalyticsGroupByForRange(range);
  const previousRange = getPreviousRange(range);

  if (resolvedGroupBy === ANALYTICS_GROUP_BY.DAY) {
    return {
      range,
      groupBy: resolvedGroupBy,
      current: buildDailySalesBuckets(range),
      previous: buildDailySalesBuckets(previousRange),
    };
  }

  const grouped = buildGroupedSalesBuckets({ range, previousRange, groupBy: resolvedGroupBy });

  return {
    range,
    groupBy: resolvedGroupBy,
    ...grouped,
  };
};

export const buildEmptyMockSalesTimeseries = ({ range = defaultRange, groupBy } = {}) => {
  const resolvedGroupBy = groupBy ?? getAnalyticsGroupByForRange(range);
  const previousRange = getPreviousRange(range);

  if (resolvedGroupBy === ANALYTICS_GROUP_BY.DAY) {
    return {
      range,
      groupBy: resolvedGroupBy,
      current: buildEmptyDailySalesBuckets(range),
      previous: buildEmptyDailySalesBuckets(previousRange),
    };
  }

  const grouped = buildEmptyGroupedSalesBuckets(range, resolvedGroupBy);

  return {
    range,
    groupBy: resolvedGroupBy,
    ...grouped,
  };
};

const getRankingLines = (range, deductCancellations) => {
  const lines = getConfirmedSalesForRange(range).flatMap(({ lines }) => lines);
  if (!deductCancellations) return lines;

  return [...lines, ...getCancellationEventsForRange(range).flatMap(({ lines }) =>
    lines.map((line) => ({ ...line, revenue: -line.revenue, quantity: -line.quantity }))
  )];
};

const aggregateProducts = (lines) => {
  const products = new Map();
  for (const line of lines) {
    const item = products.get(line.productId) ?? {
      productId: line.productId,
      name: line.name,
      brandName: line.brandName || "Sin marca",
      supplierName: line.supplierName || "Sin proveedor",
      revenue: 0,
      commercialQuantity: 0,
    };
    item.revenue += line.revenue;
    item.commercialQuantity += line.quantity;
    products.set(line.productId, item);
  }
  return Array.from(products.values());
};

const aggregateRankingBy = (lines, { idKey, nameKey, fallbackLabel, association }) => {
  const useCurrent = association === ANALYTICS_SALES_RANKING_ASSOCIATIONS.CURRENT;
  const byAssociation = new Map();
  for (const line of lines) {
    const snapshot = useCurrent ? currentProductAssociations[line.productId] : line;
    const name = snapshot?.[nameKey] || snapshot?.[idKey] || (useCurrent ? "Sin asociación actual" : fallbackLabel);
    const id = snapshot?.[idKey] || name;
    const item = byAssociation.get(id) ?? { id, name, revenue: 0 };
    item.revenue += line.revenue;
    byAssociation.set(id, item);
  }
  return Array.from(byAssociation.values());
};

export const buildMockSalesRanking = ({
  range = defaultRange,
  dimension = ANALYTICS_SALES_RANKING_DIMENSIONS.PRODUCTS,
  deductCancellations = true,
  association = ANALYTICS_SALES_RANKING_ASSOCIATIONS.HISTORICAL,
} = {}) => {
  const lines = getRankingLines(range, deductCancellations);
  const dimensionBuilders = {
    [ANALYTICS_SALES_RANKING_DIMENSIONS.PRODUCTS]: () => aggregateProducts(lines),
    [ANALYTICS_SALES_RANKING_DIMENSIONS.BRANDS]: () => aggregateRankingBy(lines, {
      idKey: "brandId", nameKey: "brandName", fallbackLabel: "Sin marca", association,
    }),
    [ANALYTICS_SALES_RANKING_DIMENSIONS.SUPPLIERS]: () => aggregateRankingBy(lines, {
      idKey: "supplierId", nameKey: "supplierName", fallbackLabel: "Sin proveedor", association,
    }),
  };

  return {
    range,
    dimension,
    deductCancellations,
    association,
    items: (dimensionBuilders[dimension] ?? dimensionBuilders[ANALYTICS_SALES_RANKING_DIMENSIONS.PRODUCTS])()
      .sort((a, b) => b.revenue - a.revenue),
  };
};

export const buildMockProducts = ({ range = defaultRange, sortBy = "revenue" } = {}) => ({
  range,
  sortBy,
  items: buildMockSalesRanking({ range, deductCancellations: true }).items,
});

const buildExpenseDayBucket = (periodStart) => {
  const summary = summarizeExpenseMovements({ from: periodStart, to: periodStart });

  return {
    periodEnd: periodStart,
    periodLabel: periodStart,
    periodStart,
    registeredAmount: summary.registeredAmount,
    cancellationsAmount: summary.cancellationsAmount,
    netExpense: summary.netExpense,
  };
};

const buildDailyExpenseBuckets = (range) => {
  const dayCount = getAnalyticsRangeDayCount(range);

  return Array.from({ length: dayCount }, (_, index) =>
    buildExpenseDayBucket(addDays(range.from, index)));
};

const aggregateExpenseBuckets = (dailyBuckets, bucketRanges) =>
  bucketRanges.map(({ periodStart, periodEnd, periodLabel }) => {
    const items = dailyBuckets.filter((item) => isInRange(item.periodStart, { from: periodStart, to: periodEnd }));
    const registeredAmount = sum(items, "registeredAmount");
    const cancellationsAmount = sum(items, "cancellationsAmount");

    return {
      periodStart,
      periodEnd,
      periodLabel,
      registeredAmount,
      cancellationsAmount,
      netExpense: registeredAmount - cancellationsAmount,
    };
  });

const buildExpenseTimeseries = ({ range, groupBy }) => {
  const resolvedGroupBy = groupBy ?? getAnalyticsGroupByForRange(range);
  const dailyBuckets = buildDailyExpenseBuckets(range);

  if (resolvedGroupBy === ANALYTICS_GROUP_BY.DAY) return dailyBuckets;

  const bucketRanges = resolvedGroupBy === ANALYTICS_GROUP_BY.MONTH
    ? getMonthBucketRanges(range)
    : getWeekBucketRanges(range);

  return aggregateExpenseBuckets(dailyBuckets, bucketRanges);
};

export const buildMockExpenses = ({ range = defaultRange } = {}) => {
  const previousRange = getPreviousRange(range);
  const items = getExpenseActivity(range);
  const currentSummary = summarizeExpenseActivity(items);
  const previousSummary = summarizeExpenseActivity(getExpenseActivity(previousRange));
  const categoryNames = new Set(items.map(({ category }) => category));

  const categories = Array.from(categoryNames, (name) => {
    const summary = summarizeExpenseActivity(items.filter(({ category }) => category === name));
    return {
      name,
      ...summary,
      amount: summary.netExpense,
      sharePct: currentSummary.netExpense ? Number(((summary.netExpense / currentSummary.netExpense) * 100).toFixed(2)) : 0,
    };
  }).sort((a, b) => b.amount - a.amount);

  return {
    range,
    previousRange,
    total: currentSummary.netExpense,
    ...currentSummary,
    kpis: {
      netExpense: {
        value: currentSummary.netExpense,
        previousValue: previousSummary.netExpense,
        changePct: changePct(currentSummary.netExpense, previousSummary.netExpense),
      },
      paidAmount: {
        value: currentSummary.paidAmount,
        previousValue: previousSummary.paidAmount,
        changePct: changePct(currentSummary.paidAmount, previousSummary.paidAmount),
      },
      pendingAmount: {
        value: currentSummary.pendingAmount,
        previousValue: previousSummary.pendingAmount,
        changePct: changePct(currentSummary.pendingAmount, previousSummary.pendingAmount),
      },
    },
    composition: {
      registeredAmount: currentSummary.registeredAmount,
      cancellationsAmount: currentSummary.cancellationsAmount,
      netExpense: currentSummary.netExpense,
    },
    categories,
    groupBy: getAnalyticsGroupByForRange(range),
    timeseries: buildExpenseTimeseries({ range }),
  };
};

export const buildMockExpenseCategoryDetails = ({ category, range = defaultRange } = {}) => {
  const items = category
    ? getExpenseActivity(range, expenseRecords.filter((item) => getExpensePrimaryCategory(item) === category))
      .sort((a, b) => a.date.localeCompare(b.date))
    : [];
  const { netExpense, paidAmount, cancelledExpensesPaidAmount, pendingAmount } = summarizeExpenseActivity(items);

  return {
    category,
    range,
    total: netExpense,
    paidAmount,
    cancelledExpensesPaidAmount,
    pendingAmount,
    items,
  };
};

export const analyticsMockData = {
  overview: buildMockOverview({ range: defaultRange, comparisonRange: defaultComparisonRange }),
  salesTimeseries: buildMockSalesTimeseries({ range: defaultRange }),
  products: buildMockProducts({ range: defaultRange }),
  salesRanking: buildMockSalesRanking({ range: defaultRange }),
  expenses: buildMockExpenses({ range: defaultRange }),
};

export const emptyAnalyticsMockData = {
  overview: {
    range: defaultRange,
    comparisonRange: defaultComparisonRange,
    kpis: {
      netSales: { value: 0, previousValue: 0, changePct: null },
      salesCount: { value: 0, previousValue: 0, changePct: null },
      confirmedAverageTicket: buildTicketMetric(null, null),
      averageTicket: buildTicketMetric(null, null),
      grossProfit: {
        value: null,
        previousValue: null,
        changePct: null,
        isAvailable: false,
        tooltip: "No hay costos informados para calcular el margen de este período.",
      },
      grossMargin: {
        value: null,
        previousValue: null,
        changePercentagePoints: null,
        isAvailable: false,
        tooltip: "No hay costos informados para calcular el margen de este período.",
      },
      expenses: { value: 0, previousValue: 0, changePct: null },
      netExpense: { value: 0, previousValue: 0, changePct: null },
    },
    salesComposition: {
      confirmedSales: 0,
      cancellations: 0,
      netSales: 0,
    },
    marginCoverage: {
      revenueWithKnownCost: 0,
      revenueWithoutKnownCost: 0,
      percentage: 0,
    },
  },
  salesTimeseries: {
    range: defaultRange,
    groupBy: "day",
    current: buildEmptyDailySalesBuckets(defaultRange),
    previous: buildEmptyDailySalesBuckets(defaultComparisonRange),
  },
  products: {
    range: defaultRange,
    sortBy: "revenue",
    items: [],
  },
  salesRanking: {
    range: defaultRange,
    dimension: ANALYTICS_SALES_RANKING_DIMENSIONS.PRODUCTS,
    deductCancellations: true,
    association: ANALYTICS_SALES_RANKING_ASSOCIATIONS.HISTORICAL,
    items: [],
  },
  expenses: {
    range: defaultRange,
    previousRange: defaultComparisonRange,
    total: 0,
    registeredAmount: 0,
    cancellationsAmount: 0,
    netExpense: 0,
    paidAmount: 0,
    cancelledExpensesPaidAmount: 0,
    pendingAmount: 0,
    kpis: {
      netExpense: { value: 0, previousValue: 0, changePct: null },
      paidAmount: { value: 0, previousValue: 0, changePct: null },
      pendingAmount: { value: 0, previousValue: 0, changePct: null },
    },
    composition: {
      registeredAmount: 0,
      cancellationsAmount: 0,
      netExpense: 0,
    },
    categories: [],
    groupBy: "day",
    timeseries: buildDailyExpenseBuckets(defaultRange).map((bucket) => ({
      ...bucket,
      registeredAmount: 0,
      cancellationsAmount: 0,
      netExpense: 0,
    })),
  },
};
