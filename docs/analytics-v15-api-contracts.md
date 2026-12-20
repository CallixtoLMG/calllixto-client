# Analytics V1.5 — propuesta de contratos para backend

Fuentes: [especificación funcional](analytics-v15-spec.md), [hooks actuales](../src/api/analytics.js) y [proveedor simulado](../src/components/analytics/analytics.mock.js).

## Estado de confirmación

- **Acordado funcionalmente:** reglas comerciales de la especificación. Los ejemplos mantienen la estructura que consumen los hooks actuales.
- **Confirmado por backend según el contexto previo:** persistencia de snapshots históricos de productos. Los snapshots conservan nombres de marca/proveedor, sin IDs históricos explícitos. Anular un gasto no genera reintegros ni movimientos inversos de caja.
- **Propuesta HTTP:** todos los endpoints, parámetros, formatos de transporte y códigos de respuesta de este documento. Analytics aún utiliza mocks, sin contrato HTTP confirmado.
- **Pendiente backend:** campos y granularidad de los datos históricos reales, validaciones y decisiones de negocio enumeradas abajo.

## Convenciones comunes propuestas

- Prefijo `/{accountId}/analytics`. Consultas `GET`, con alcance y permisos de la cuenta autenticada. Confirmar prefijo y autorización.
- `from` y `to` obligatorios, fechas locales inclusivas `YYYY-MM-DD` en `America/Argentina/Buenos_Aires`. Validar rango y límites máximos. `range` en respuesta refleja el período consultado.
- Comparación contra el tramo inmediatamente anterior de igual duración. Por ejemplo, `2026-09-10` compara con `2026-09-09`.
- Agregar importes mediante PostgreSQL `NUMERIC`. Proponer números JSON para compatibilidad con el frontend actual. Validar precisión de transporte y redondeos; moneda de presentación actual ARS.
- Un KPI comparable devuelve `value`, `previousValue`, `changePct` o `changePercentagePoints`. Con base positiva, calcular variación relativa. Para métricas monetarias con base anterior negativa, devolver `changePct: null` y conservar ambos valores para que la UI muestre `value − previousValue` en moneda con signo. Con base cero o ausente, devolver `changePct: null` y mostrar «Sin base comparativa». Usar `isAvailable` para distinguir métricas indisponibles. Margen % compara en puntos porcentuales si ambos valores están disponibles, incluido el cero.
- Los ejemplos representan el payload funcional de éxito. Adaptar rutas, envoltorio, estados HTTP, errores y metadatos de paginación al contrato habitual de Callixto cuando se acuerde con backend. Períodos vacíos devuelven totales cero, datos indisponibles `null` y listas vacías o intervalos sin actividad. Los errores de consulta deben distinguirse del vacío.
- `mockState` y `enabled` pertenecen al frontend; quedan fuera de los parámetros HTTP.

Los ejemplos son sintéticos y coherentes entre sí. Representan dos confirmaciones por 1000 y anulaciones por 300. El producto A tiene 700 confirmados (2 unidades, costo 450) y 300 anulados (1 unidad, costo 180). El producto B tiene 300 confirmados (3 unidades, costo desconocido). Los gastos registrados suman 600 y las anulaciones 200.

## 1. Resumen — `useAnalyticsOverview`

**Endpoint propuesto** `GET /{accountId}/analytics/overview`

**Parámetros.** `from`, `to`; opcionalmente `comparisonFrom` y `comparisonTo` (par completo equivalente al período anterior). Sin el par, calcularlo en backend. Corresponde a `range` y `comparisonRange` del hook.

**Ejemplo JSON**

```json
{
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "comparisonRange": { "from": "2026-09-09", "to": "2026-09-09" },
  "kpis": {
    "netSales": { "value": 700, "previousValue": -200, "changePct": null },
    "salesCount": { "value": 2, "previousValue": 0, "changePct": null },
    "confirmedAverageTicket": { "value": 500, "previousValue": null, "changePct": null, "isAvailable": true },
    "averageTicket": { "value": 350, "previousValue": null, "changePct": null, "isAvailable": true },
    "grossProfit": {
      "value": 130, "previousValue": -80, "changePct": null, "isAvailable": true,
      "marginCoverage": { "revenueWithKnownCost": 1000, "revenueWithoutKnownCost": 300, "percentage": 76.92 },
      "hasWarning": true, "tooltip": "Cobertura parcial de costos históricos."
    },
    "grossMargin": {
      "value": 32.5, "previousValue": null, "changePercentagePoints": null, "isAvailable": true,
      "marginCoverage": { "revenueWithKnownCost": 1000, "revenueWithoutKnownCost": 300, "percentage": 76.92 },
      "hasWarning": true, "tooltip": "Cobertura parcial de costos históricos."
    },
    "expenses": { "value": 400, "previousValue": -100, "changePct": null },
    "netExpense": { "value": 400, "previousValue": -100, "changePct": null }
  },
  "salesComposition": { "confirmedSales": 1000, "cancellations": 300, "netSales": 700 },
  "marginCoverage": { "revenueWithKnownCost": 1000, "revenueWithoutKnownCost": 300, "percentage": 76.92 }
}
```

**Reglas acordadas**

- Ventas netas = facturación confirmada por `confirmedAt` menos anulada por `cancelledAt`, independiente de pagos y entregas. `salesCount` cuenta confirmaciones. Ambos tickets dividen respectivamente confirmaciones y ventas netas por ese conteo. Si es cero, ambos tickets son `null`.
- Margen = margen histórico confirmado menos margen histórico anulado. Excluir líneas sin costo conocido, conservar negativos y marcar indisponibilidad si ninguna línea tiene costo conocido. Margen % = margen dividido por facturación neta de líneas con costo conocido, solo cuando esa base es positiva.
- Cobertura usa volumen absoluto de ambos eventos. En el ejemplo, 1000 de 1300 tienen costo conocido. La facturación neta con costo es 400, y `130 / 400 × 100 = 32.5%`. `expenses` es alias actual de `netExpense` por compatibilidad.

**Pendientes.** Confirmar snapshots de importes y costo por evento, tratamiento de `cost = 0`, fraccionamiento, ajustes globales y `postConfirmDiscount`. Acordar si los textos/flags de cobertura los devuelve backend o los deriva el frontend. El margen actualmente siempre descuenta anulaciones. Queda por decidir si tendrá un selector, su valor inicial y su alcance; esta propuesta no incluye dicho parámetro.

## 2. Serie de ventas — `useAnalyticsSalesTimeseries`

**Endpoint propuesto** `GET /{accountId}/analytics/sales/timeseries`

**Parámetros.** `from`, `to`; `groupBy` opcional, `day`, `week` o `month`. Backend calcula la comparación equivalente y devuelve la granularidad resuelta.

**Ejemplo JSON**

```json
{
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "groupBy": "day",
  "current": [
    { "periodStart": "2026-09-10", "periodEnd": "2026-09-10", "periodLabel": "2026-09-10", "netSales": 700, "salesCount": 2, "grossProfit": 130 }
  ],
  "previous": [
    { "periodStart": "2026-09-09", "periodEnd": "2026-09-09", "periodLabel": "2026-09-09", "netSales": -200, "salesCount": 0, "grossProfit": -80 }
  ]
}
```

**Reglas.** Aplicar las mismas bases temporales, importe neto, conteo y margen del resumen. Mantener intervalos ordenados, incluidos los vacíos, y alinear ambas series por duración del intervalo. Si el margen bruto es indisponible, devolver `grossProfit: null` en ese intervalo, incluso sin actividad. Reservar `grossProfit: 0` para un margen conocido de cero. El mock selecciona día hasta 31 días, semana hasta 120 y mes después. Semanas en bloques de siete días desde el inicio y meses calendario recortados al rango. La serie anterior usa tramos consecutivos de la misma duración que los actuales.

**Pendientes.** Confirmar granularidad automática, límites y etiquetas. Adaptar frontend al `null` propuesto: el mock actual coloca `0` en la serie cuando el margen no está disponible. Verificar reconciliación de las sumas de intervalos disponibles con el resumen.

## 3. Productos destacados — `useAnalyticsTopProducts`

**Endpoint propuesto** `GET /{accountId}/analytics/sales/ranking?dimension=products&deductCancellations=true&association=historical&limit=1`

**Parámetros.** `from`, `to`; reutilizar los parámetros de ranking indicados en el endpoint y su orden descendente por facturación. El hook actual usa `sortBy=revenue`, que se traduce en el orden del ranking; `limit=1` se aplica después de agregar y ordenar.

**Ejemplo JSON**

```json
{
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "dimension": "products",
  "deductCancellations": true,
  "association": "historical",
  "limit": 1,
  "items": [
    { "productId": "p1", "name": "Producto A", "brandName": "Marca A", "supplierName": "Proveedor A", "revenue": 400, "commercialQuantity": 1 }
  ]
}
```

**Reglas acordadas.** Reutilizar el ranking por producto de la consulta 4 con anulaciones descontadas y asociaciones históricas. Orden descendente por facturación neta. Resumen muestra el candidato si `revenue > 0`; con lista vacía o primer resultado no positivo, muestra «Sin producto líder». Las cantidades son comerciales, tomadas de `quantity` de líneas históricas y ajustadas por anulaciones.

**Pendientes.** Confirmar fuente de facturación y cantidad histórica por producto. Adaptar el hook al endpoint de rankings y acordar el formato definitivo de `limit` con backend.

## 4. Ranking de ventas — `useAnalyticsSalesRanking`

**Endpoint propuesto** `GET /{accountId}/analytics/sales/ranking`

| Parámetro | Valor |
| --- | --- |
| `from`, `to` | Rango inclusivo obligatorio. |
| `dimension` | `products` (por defecto), `brands`, `suppliers`. |
| `deductCancellations` | Booleano, por defecto `true`. |
| `association` | `historical` (por defecto) o `current`; aplica a `brands` y `suppliers`. |
| `limit` | Opcional, máximo de grupos devueltos después de agregar y ordenar. `1` para el destacado de Resumen. |

**Ejemplo JSON** (`dimension=suppliers&deductCancellations=true&association=current`)

```json
{
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "dimension": "suppliers",
  "deductCancellations": true,
  "association": "current",
  "items": [
    { "id": "supplier-c", "name": "Proveedor C", "revenue": 400 },
    { "id": "unassigned-current", "name": "Sin asociación actual", "revenue": 300 }
  ]
}
```

`brands` usa la misma estructura que `suppliers`, con clave de grupo y nombre de marca. `products` devuelve ítems con la estructura de la consulta 3. En modo `current`, la clave propuesta corresponde al ID vigente si existe. En `historical`, la clave se deriva del nombre conservado; no representa un ID histórico de entidad. El identificador de grupo sin asociación es una propuesta; el mock actual usa el texto como ID.

**Reglas acordadas**

- `deductCancellations=false` suma confirmaciones del período; `true` también resta anulaciones por su fecha, aun de confirmaciones previas. En producto ajustar facturación y cantidad de las líneas. Orden descendente por facturación, incluidos negativos.
- `historical` usa los nombres de marca/proveedor conservados por línea. No existen IDs explícitos históricos en los snapshots reales. Los IDs históricos de los fixtures son simulados. `current` vincula cada `productId` con su asociación vigente, también para eventos de anulación. Agrupar sin asociación histórica como «Sin marca» o «Sin proveedor», y sin asociación actual como «Sin asociación actual». Ambos selectores son independientes.

**Pendientes.** Acordar agrupación estable por nombre histórico, homónimos, normalización y cambios de nombre. Confirmar identidades actuales, líneas revertidas y sus cantidades, faltantes, prorrateo de descuentos globales y recargos, reconciliación y límites/paginación. Las agrupaciones completas deben conservar el total de facturación entre dimensiones, antes de aplicar `limit`.

## 5. Gastos — `useAnalyticsExpenses`

**Endpoint propuesto** `GET /{accountId}/analytics/expenses`

**Parámetros.** `from`, `to`. El hook actual no envía comparación ni granularidad; derivarlas como en resumen y series.

**Ejemplo JSON**

```json
{
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "previousRange": { "from": "2026-09-09", "to": "2026-09-09" },
  "total": 400,
  "registeredAmount": 600, "cancellationsAmount": 200, "netExpense": 400,
  "paidAmount": 350, "cancelledExpensesPaidAmount": 50, "pendingAmount": 400,
  "kpis": {
    "netExpense": { "value": 400, "previousValue": -100, "changePct": null },
    "paidAmount": { "value": 350, "previousValue": 200, "changePct": 75 },
    "pendingAmount": { "value": 400, "previousValue": 100, "changePct": 300 }
  },
  "composition": { "registeredAmount": 600, "cancellationsAmount": 200, "netExpense": 400 },
  "categories": [
    { "name": "Servicios", "registeredAmount": 600, "cancellationsAmount": 200, "netExpense": 400, "amount": 400, "paidAmount": 250, "cancelledExpensesPaidAmount": 50, "pendingAmount": 400, "sharePct": 100 },
    { "name": "Insumos", "registeredAmount": 0, "cancellationsAmount": 0, "netExpense": 0, "amount": 0, "paidAmount": 100, "cancelledExpensesPaidAmount": 0, "pendingAmount": 0, "sharePct": 0 }
  ],
  "groupBy": "day",
  "timeseries": [
    { "periodStart": "2026-09-10", "periodEnd": "2026-09-10", "periodLabel": "2026-09-10", "registeredAmount": 600, "cancellationsAmount": 200, "netExpense": 400 }
  ]
}
```

**Reglas acordadas**

- Altas por `createdAt`, anulaciones por `cancelledAt`. Neto = altas − anulaciones. Los gastos pendientes cuentan como altas. `total` y `categories[].amount` son alias de neto actuales.
- Pagado suma pagos efectivos dentro del rango, incluidos gastos de alta anterior y anulados. `cancelledExpensesPaidAmount` es el subconjunto de esos pagos cuyos gastos estaban anulados al cierre. Una anulación posterior queda fuera de esa clasificación histórica.
- Pendiente al corte = saldo impago de gastos cuya alta está en el rango, vigentes al cierre, descontando los pagos hasta esa fecha. Los anulados al cierre aportan cero. Cada período comparativo utiliza su propio corte.
- Categorías por categoría principal, incluyendo «Sin categoría principal» y categorías con solo pagos. La serie representa altas, anulaciones y neto. El mock calcula `sharePct = amount / netExpense × 100`, con 0 si el neto total es cero. Ese comportamiento del mock queda sujeto a la decisión pendiente en escenarios con importes negativos o base cero.

**Pendientes.** Confirmar historial de importes y fechas de altas, anulaciones y pagos, conservación de pagos históricos e identidad de categoría principal. Definir cálculo y presentación de `sharePct` cuando una categoría tenga neto negativo o cuando el neto total sea cero o negativo. No usar el estado actual como sustituto del estado al corte.

## 6. Detalle por categoría — `useAnalyticsExpenseCategoryDetails`

**Endpoint propuesto** `GET /{accountId}/analytics/expenses/category-details`

**Parámetros.** `from`, `to`, `category` obligatorio (nombre URL-encoded, incluido «Sin categoría principal», compatible con hook actual). Propuesta de paginación mediante `pageNumber` desde 1 y `pageSize` positivo. Acordar valores por defecto, límites y posible ID estable de categoría con backend.

**Ejemplo JSON** (`category=Servicios&pageNumber=1&pageSize=2`)

```json
{
  "category": "Servicios",
  "range": { "from": "2026-09-10", "to": "2026-09-10" },
  "pageNumber": 1, "pageSize": 2, "count": 4,
  "total": 400, "paidAmount": 250, "cancelledExpensesPaidAmount": 50, "pendingAmount": 400,
  "items": [
    { "id": "expense-1", "category": "Servicios", "name": "Servicio nuevo", "date": "2026-09-10", "eventLabel": "Alta", "amount": 600, "paidAmount": 0, "pendingAmount": 400, "state": "PENDING", "stateLabel": "Pendiente" },
    { "id": "expense-1_payment-1", "category": "Servicios", "name": "Servicio nuevo", "date": "2026-09-10", "eventLabel": "Pago", "amount": 0, "paidAmount": 200, "pendingAmount": 0, "state": "PENDING", "stateLabel": "Pendiente" }
  ]
}
```

**Reglas acordadas.** Fila por evento, ordenada por fecha. Alta aporta importe positivo y pendiente al corte, anulación aporta importe negativo y deuda cero, pago aporta únicamente `paidAmount`. El estado de alta y pago corresponde al cierre (`PENDING`, `PAID`, `CANCELLED`). ID único por fila. Un gasto antiguo puede aportar pago o anulación sin aportar una fila de alta.

**Paginación propuesta.** `items` contiene solo la página solicitada, con orden estable por fecha e ID de evento. `count` indica el número global de filas que cumplen los filtros. `total`, `paidAmount`, `cancelledExpensesPaidAmount` y `pendingAmount` se calculan sobre toda la categoría y rango, se repiten en cada página y reconcilian con la consulta 5. En el ejemplo, la segunda página contiene la anulación de 200 y el pago de 50 del gasto anulado; los totales globales son los mismos.

**Pendientes.** Confirmar IDs de evento y de categoría, formato de paginación habitual de Callixto y orden estable cuando hay eventos en la misma fecha. Definir si backend expone códigos de evento y estado con etiquetas derivadas en frontend, en lugar de textos como en el mock.

## Dependencias transversales y criterios de aceptación

- Validar persistencia y disponibilidad de fechas e importes históricos por evento y línea. Distinguir costo cero legítimo de costo desconocido en datos migrados y confirmar unidad de costo en fraccionados y formatos de `fractionConfig`.
- Aplicar descuentos individuales, luego prorratear el descuento global y el `additionalCharge` porcentual posterior. Quedan pendientes implementación backend, redondeo, criterio de reconciliación de facturación por línea contra total persistido y visibilidad de diferencias significativas. Confirmar antes el efecto y fecha de `postConfirmDiscount`.
- Resolver como issue independiente la inconsistencia potencial al confirmar borradores editados sin guardado previo. Acordar tratamiento de confirmaciones y totales históricos inconsistentes.
- Para un mismo rango y snapshot de datos, composición y series deben reconciliar con KPIs. Ventas y ranking ajustado completo deben reconciliar cuando las líneas históricas cuadren con los importes por evento. El ranking completo por confirmaciones debe cuadrar con su composición. El destacado aplica su límite tras agregar y ordenar. El detalle conserva los totales globales de la categoría al paginar.
- Cerrar contratos HTTP, validación de tenant, formato de importes y errores. Definir límites de consulta y paginación sin truncar las agregaciones. Antes de integrar, acordar casos con eventos en períodos distintos, cobertura parcial/ausente, bases negativas, cero, asociaciones faltantes y pagos de gastos anulados.
