# Especificación funcional de Analytics V1.5

Las reglas acordadas de este documento definen Analytics V1.5. Las funcionalidades previstas y los pendientes requieren validación. Los mocks y sus tests describen el prototipo actual.

## Reglas acordadas

### Períodos y comparaciones

- Fechas inclusivas en `America/Argentina/Buenos_Aires`. Cada evento pertenece al día local en que ocurrió.
- Comparar contra el tramo inmediatamente anterior, con la misma cantidad de días y los mismos criterios de cálculo.
- Variación relativa = `(actual − anterior) / anterior × 100`. Con base positiva y valores iguales, mostrar `0%`. Con base cero, ausente o inválida, mostrar «Sin base comparativa».
- Para métricas monetarias con base anterior negativa, mostrar `actual − anterior` en moneda, con signo para diferencias positivas o negativas. Por ejemplo, pasar de −$100 a $0 muestra +$100. La flecha y el criterio de mejora usan la diferencia monetaria. Los mocks mantienen su variación relativa y las métricas no monetarias conservan su comparación previa.
- El margen bruto % compara por diferencia en puntos porcentuales cuando ambos márgenes son válidos, incluido un margen de `0%`. Si falta uno, mostrar «Sin base comparativa».
- Las futuras agregaciones monetarias en PostgreSQL usarán `NUMERIC`.

### Ventas

La facturación es devengada. Se reconoce al confirmar, independientemente de cobros y entregas. Confirmaciones y cancelaciones se contabilizan por fecha de su propio evento, aunque el estado actual de la venta haya cambiado.

| Métrica | Regla |
| --- | --- |
| Ventas netas | Importe de confirmaciones del período menos importe de cancelaciones del período. Una cancelación posterior impacta en su propio período. |
| Cantidad de ventas | Conteo de confirmaciones del período. Las cancelaciones no reducen el conteo. |
| Ticket promedio confirmado | Importe de confirmaciones dividido por cantidad de confirmaciones. |
| Ticket promedio ajustado | Ventas netas divididas por cantidad de confirmaciones. Puede ser negativo. |
| Cantidad comercial vendida | Sumar `quantity` de las líneas de las ventas confirmadas. En fraccionados, `quantity` cuenta unidades comerciales y `fractionConfig.value` expresa la medida por unidad. |

Ambos tickets se muestran en Ventas. Si el período carece de confirmaciones, ambos muestran «Sin datos», incluso cuando hay cancelaciones. Cada uno compara su valor contra el mismo indicador del período anterior. El mock conserva `averageTicket` para el ajustado e incorpora `confirmedAverageTicket`.

### Margen y rankings

- Selector «Descontar anulaciones» en rankings de Ventas por producto, marca y proveedor, activo por defecto. Activado, suma confirmaciones por `confirmedAt` y resta anulaciones por `cancelledAt`, aunque la confirmación sea de otro período. Desactivado, suma solo confirmaciones del período. Las ventas netas conservan su propia definición en ambos modos. El selector de margen sigue previsto.
- Margen bruto ajustado = suma de `importe histórico − costo histórico` de líneas confirmadas por `confirmedAt`, menos la misma suma de líneas anuladas por `cancelledAt`, aunque su confirmación sea de otro período. Excluir líneas sin costo conocido de ambos cálculos. Admitir margen monetario negativo o cero. Sin líneas con costo conocido, mostrar «Sin datos».
- Margen bruto % = margen bruto ajustado / facturación neta ajustada de líneas con costo histórico × 100. Solo calcularlo si esa base es positiva. Ante una base cero o negativa, mostrar «Sin datos» aunque el margen monetario exista.
- Cobertura = volumen absoluto de facturación con costo histórico conocido / volumen absoluto total de confirmaciones y anulaciones × 100. Las anulaciones suman volumen para cobertura. Advertir cuando existan importes sin costo conocido. El costo actual del catálogo queda excluido del cálculo histórico.
- Resumen y Ventas mantienen siempre el margen ajustado en mocks. El selector de rankings afecta únicamente las listas de Ventas.
- Ordenar rankings por facturación descendente, incluidos importes negativos. Sumar la facturación histórica de cada línea y revertirla para anulaciones cuando corresponda. En producto, sumar y revertir `quantity` comercial explícito de las líneas y agrupar por `productId`.
- Marca y proveedor ofrecen el selector «Histórica / Actual», con Histórica por defecto, independiente de «Descontar anulaciones». Histórica agrupa por el ID conservado en la línea (con «Sin marca» o «Sin proveedor» ante faltantes). Actual vincula el `productId` de la línea con los IDs de asociaciones vigentes del mock, incluso para anulaciones. Si falta el producto o la asociación correspondiente, agrupar bajo «Sin asociación actual». El selector solo se muestra en esas dimensiones y no cambia la facturación ni las cantidades.
- El producto líder de Resumen usa el ranking de productos con anulaciones descontadas. Se muestra el primero por facturación neta positiva. Si ninguna lo tiene, mostrar «Sin producto líder» en los destacados. El estado vacío general del dashboard se mantiene para períodos sin actividad.
- Calcular la base de cada línea con su descuento individual. Distribuir proporcionalmente el descuento global sobre esas bases y luego el recargo sobre los importes ya descontados. `additionalCharge` es un porcentaje aplicado después del descuento global. `total = subtotal tras descuento global × (1 + additionalCharge / 100)`.
- Reconciliar la suma por línea con el total persistido. Mostrar diferencias significativas y conservar ambos importes para diagnóstico. Tolerancia y tratamiento de diferencias por definir.

### Gastos

| Métrica | Fecha y regla |
| --- | --- |
| Gasto registrado | Sumar altas por fecha de alta. Incluye gastos pendientes. |
| Anulaciones | Sumar importes anulados por fecha de anulación, incluidas altas de otros períodos. |
| Gasto neto | Gasto registrado menos anulaciones. |
| Pagado en el período | Sumar desembolsos registrados por fecha efectiva de pago, con independencia de la fecha de alta. Incluye pagos de gastos anulados. Según la confirmación de backend, anular no genera reintegros ni movimientos inversos. |
| Pagado de gastos anulados | Subtotal de los pagos del período cuyo gasto se anuló hasta el cierre inclusive. Una anulación posterior no reclasifica pagos de una consulta con un cierre anterior. |
| Pendiente de altas al corte | Solo gastos dados de alta en el período y vigentes al cierre. Por gasto, `max(importe − pagos hasta el cierre, 0)`. Un gasto anulado al cierre aporta cero deuda. |

Los gráficos mantienen sus series de altas, anulaciones y neto. Resumen mantiene el gasto neto. Categorías y detalle usan los mismos criterios por métrica. El detalle muestra filas separadas para alta, anulación y pago en la fecha de cada evento. El pago suma solo a desembolsos. El pendiente se atribuye a la fila de alta. Una categoría con solo pagos aparece en Gastos y queda fuera del destacado de gasto neto.

## Pendientes

- Confirmar unidad de `cost` en fraccionados y formatos históricos de `fractionConfig`. Determinar cuándo `cost = 0` en datos migrados significa costo cero o costo desconocido.
- Confirmar persistencia, fecha propia y efecto de `postConfirmDiscount` sobre total y métricas.
- Implementar prorrateo por línea de descuentos globales y recargos sobre importes históricos reconciliados.
- Validar identidades históricas de marca y proveedor y su vínculo con las asociaciones vigentes en datos reales. Definir estado inicial del selector de margen. Validar disponibilidad del ajuste por cancelación a nivel de línea en datos reales.
- Registrar issue independiente para confirmar borradores con cambios sin guardar. El frontend puede enviar el total editado sin reenviar las líneas. Confirmar cómo responde backend ante la diferencia.
- Confirmar disponibilidad de importes históricos por evento y por línea. Definir tolerancia y tratamiento de diferencias al reconciliar con totales persistidos.
- Cerrar contratos de APIs agregadas.

## Diferencias con los mocks actuales

| Área | Comportamiento actual |
| --- | --- |
| Ventas | Neto por evento, conteo de confirmaciones y ambos tickets implementados con datos simulados. [Mock](../src/components/analytics/analytics.mock.js#L605) · [Tests](../tests/unit/analytics-dashboard.test.js#L575) |
| Margen | Margen ajustado y cobertura absoluta implementados. Los mocks revierten las líneas completas de la venta anulada y consideran `cost = 0` conocido. Los datos migrados y snapshots históricos por evento dependen de validación. [Margen](../src/components/analytics/analytics.mock.js#L539) · [Tests](../tests/unit/analytics-dashboard.test.js#L658) |
| Rankings | Ventas agrega líneas históricas simuladas. Los selectores de anulaciones y asociaciones funcionan de forma independiente. Las asociaciones actuales son fixtures por ID de producto, con cambios y faltantes simulados. Resumen reutiliza el ranking ajustado para mostrar únicamente un líder positivo. Pendientes contratos reales, prorrateo y reconciliación. [Ranking](../src/components/analytics/analytics.mock.js#L791) · [Tests del selector](../tests/unit/analytics-dashboard.test.js#L1015) · [Tests del destacado](../tests/unit/analytics-dashboard.test.js#L870) |
| Gastos | Las reglas por evento y al corte están implementadas con datos simulados. La cobertura de fechas e importes históricos reales depende del contrato agregado de backend. [Mock](../src/components/analytics/analytics.mock.js#L355) · [Tests](../tests/unit/analytics-dashboard.test.js#L1215) |
| General | Las comparaciones siguen las reglas acordadas, incluida la presentación monetaria ante bases negativas. Los mocks aún usan fechas simples e importes JavaScript. [Período](../src/components/analytics/analytics.utils.js#L68) · [Formato](../src/components/analytics/analytics.utils.js#L122) · [Tests](../tests/unit/analytics-dashboard.test.js#L491) |
