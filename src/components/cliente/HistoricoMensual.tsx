import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency, formatMonto, cn } from '@/lib/utils';
import { VerDetalle } from '@/components/cliente/VerDetalle';
import { detalleHistorico } from '@/lib/trazabilidad';
import { useHistorico } from '@/lib/queries';
import { formatPuntoVenta, indicePuntosVenta, sistemaCorto } from '@/lib/puntosVenta';
import { SumaMeses } from '@/components/cliente/SumaMeses';
import { SelectorVentana12 } from '@/components/cliente/SelectorVentana12';
import { enVentana12, useModoVentana12 } from '@/lib/ventana12';
import type { Cliente } from '@/types';

interface Props {
  cliente: Cliente;
  /** Cliente real (backend): habilita el rango histórico y el ajuste por inflación. En el mock se
   *  cae al historial embebido (mensual, nominal). */
  real?: boolean;
}

type Rango = 12 | 24 | 60 | 999;
type Unidad = 'nominal' | 'hoy';
type Vista = 'ambos' | 'emitidas' | 'recibidas' | 'pv';
/** Una fila del período. `pv` = emitidas netas discriminadas por punto de venta (vacío si no aplica). */
type Fila = {
  periodo: string;
  emit: number;
  recib: number;
  ing: number;
  pv: Record<number, number>;
};

/** Colores de las series por punto de venta. Arranca con los de la marca y sigue con tonos bien
 *  separados; con más puntos que colores se repiten (igual quedan distinguibles por el orden). */
const COLORES_PV = [
  'hsl(var(--primary))',
  'hsl(var(--success))',
  'hsl(var(--warning))',
  'hsl(268 55% 58%)',
  'hsl(192 75% 42%)',
  'hsl(var(--danger))',
  'hsl(142 40% 38%)',
  'hsl(44 78% 47%)',
];

/** Una serie del tooltip (lo que recharts pasa por cada barra apilada del período). */
interface SerieTooltip {
  dataKey?: string | number;
  value?: number;
  color?: string;
}

/**
 * Tooltip de la vista por punto de venta. Además del monto dice QUÉ es cada punto (número, nombre y
 * sistema con el que emite): dos puntos del mismo negocio suelen llamarse igual y sin el sistema no
 * hay forma de distinguirlos. Deja afuera los puntos que no facturaron en el período.
 */
function TooltipPuntosVenta({
  activo,
  series,
  periodo,
  rotulo,
  sistema,
}: {
  activo?: boolean;
  series?: SerieTooltip[];
  periodo?: string;
  rotulo: (pv: number) => string;
  sistema: (pv: number) => string | undefined;
}) {
  const conMonto = (series ?? []).filter(s => (s.value ?? 0) !== 0);
  if (!activo || conMonto.length === 0) return null;
  const total = conMonto.reduce((acc, s) => acc + (s.value ?? 0), 0);
  return (
    <div className="rounded-lg border border-border bg-card p-2.5 text-xs shadow-md">
      <div className="mb-1.5 font-medium">{periodo}</div>
      <div className="space-y-1">
        {conMonto.map(s => {
          const pv = Number(s.dataKey);
          const sis = sistema(pv);
          return (
            <div key={String(s.dataKey)} className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-1.5">
                <span
                  className="mt-1 h-2 w-2 shrink-0 rounded-full"
                  style={{ background: s.color }}
                />
                <div>
                  <div>{rotulo(pv)}</div>
                  {sis && <div className="text-[11px] text-muted-foreground">{sis}</div>}
                </div>
              </div>
              <span className="tabular-nums font-medium">{formatMonto(s.value ?? 0)}</span>
            </div>
          );
        })}
      </div>
      {conMonto.length > 1 && (
        <div className="mt-1.5 flex justify-between gap-4 border-t border-border/60 pt-1.5">
          <span className="text-muted-foreground">Total</span>
          <span className="tabular-nums font-medium">{formatMonto(total)}</span>
        </div>
      )}
    </div>
  );
}

export function HistoricoMensual({ cliente, real = true }: Props) {
  const [vista, setVista] = useState<Vista>('ambos');
  const [rango, setRango] = useState<Rango>(12);
  const [modo12] = useModoVentana12();
  // 12 meses cerrados: se pide un mes más y se descarta el que está en curso.
  const cerrados = rango === 12 && modo12 === 'cerrados';
  const [unidad, setUnidad] = useState<Unidad>('nominal');
  // Meses tildados para sumar (pedido de los contadores: suma/promedio y margen contra el tope).
  const [seleccion, setSeleccion] = useState<Set<string>>(() => new Set());

  // Sólo clientes reales tienen histórico/ajuste; el tab se monta al abrirlo, así que la consulta es
  // efectivamente perezosa. El mock usa el historial embebido.
  const { data: hist, isFetching } = useHistorico(cliente.cuit, cerrados ? 13 : rango, real);
  const usaEndpoint = real && !!hist;
  const esAnio = usaEndpoint && hist!.agrupacion === 'anio';

  // Ingresos no facturados marcados por el contador (viven en el historial embebido, por mes). Sólo
  // tienen sentido en la vista mensual y en valores nominales.
  const ingPorMes = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of cliente.historialMensual) m.set(h.mes, h.ingresosNoFacturados || 0);
    return m;
  }, [cliente.historialMensual]);

  const filas: Fila[] = useMemo(() => {
    if (usaEndpoint) {
      const conIng = !esAnio && unidad === 'nominal';
      const periodos = cerrados
        ? hist!.periodos.filter(p => enVentana12(p.periodo, 'cerrados'))
        : hist!.periodos;
      return periodos.map(p => ({
        periodo: p.periodo,
        emit: unidad === 'hoy' ? p.emitidasNetasReal : p.emitidasNetas,
        recib: unidad === 'hoy' ? p.recibidasReal : p.recibidas,
        ing: conIng ? ingPorMes.get(p.periodo) || 0 : 0,
        pv: Object.fromEntries(
          (p.porPuntoVenta ?? []).map(x => [x.puntoVenta, unidad === 'hoy' ? x.netoReal : x.neto]),
        ) as Record<number, number>,
      }));
    }
    // Fallback embebido (mock, o mientras carga la primera vez): mensual, nominal, últimos `rango`.
    const meses = cliente.historialMensual;
    const corte = rango >= 900 ? 0 : Math.max(0, meses.length - rango);
    const visibles = cerrados
      ? meses.filter(h => enVentana12(h.mes, 'cerrados'))
      : meses.slice(corte);
    return visibles.map(h => ({
      periodo: h.mes,
      emit: h.emitidasNetas,
      recib: h.recibidas,
      ing: h.ingresosNoFacturados || 0,
      pv: {},
    }));
  }, [usaEndpoint, hist, esAnio, unidad, ingPorMes, cliente.historialMensual, rango, cerrados]);

  const hayIngresos = filas.some(f => f.ing > 0);

  // El desglose por punto de venta sólo se ofrece si el cliente factura desde más de uno (con uno
  // solo sería idéntico a la vista de emitidas). Si deja de aplicar (otro rango, otro cliente),
  // la vista cae a 'ambos' sola.
  // Con meses cerrados se deja afuera el punto que sólo facturó en el mes descartado.
  const pvs = (usaEndpoint ? hist!.puntosVenta ?? [] : []).filter(
    pv => !cerrados || filas.some(f => pv in f.pv),
  );
  const hayPV = pvs.length > 1;
  const vistaEf: Vista = vista === 'pv' && !hayPV ? 'ambos' : vista;

  // Rótulo de la serie/columna de cada punto: el número siempre, y su nombre si lo tiene. El
  // sistema con el que emite va aparte (leyenda, tooltip y tabla): es lo que distingue dos puntos
  // que se llaman igual.
  const pvIndex = indicePuntosVenta(cliente);
  const rotuloPV = (pv: number) => {
    const nombre = pvIndex.get(pv)?.nombre;
    return nombre ? `${formatPuntoVenta(pv)} · ${nombre}` : `Punto ${formatPuntoVenta(pv)}`;
  };
  const sistemaPV = (pv: number) => sistemaCorto(pvIndex.get(pv)?.sistema);

  const data = filas.map(f => {
    const fila: Record<string, string | number> = {
      periodo: formatPeriodoCorto(f.periodo, esAnio),
      Emitidas: f.emit,
      'Ingresos no fact.': f.ing,
      Recibidas: f.recib,
    };
    // En la vista por punto de venta cada punto es una serie apilada (las emitidas del período).
    if (vistaEf === 'pv') for (const pv of pvs) fila[String(pv)] = f.pv[pv] ?? 0;
    return fila;
  });

  // Total del rango por punto de venta (pie de la tabla).
  const totalPorPV: Record<number, number> = {};
  for (const f of filas) {
    for (const [pv, v] of Object.entries(f.pv)) {
      totalPorPV[Number(pv)] = (totalPorPV[Number(pv)] ?? 0) + v;
    }
  }

  const refCorto = hist ? formatMesCorto(hist.mesReferencia) : '';
  const rangoTxt =
    rango >= 900 ? 'todo el período' : rango === 60 ? 'últimos 5 años' : `últimos ${rango} meses${cerrados ? ' cerrados' : ''}`;
  const desdeTxt =
    (rango === 60 || rango >= 900) && hist?.primerPeriodo
      ? ` · desde ${formatMesLargo(hist.primerPeriodo)}`
      : '';
  // Totales del rango visible (pedido de los contadores: totalizar ventas y compras del período).
  const totalEmit = filas.reduce((s, f) => s + f.emit, 0);
  const totalIng = filas.reduce((s, f) => s + f.ing, 0);
  const totalRecib = filas.reduce((s, f) => s + f.recib, 0);
  const totalMostrado = vistaEf === 'recibidas' ? totalRecib : totalEmit;

  // Sólo se suman meses (en la vista por año no aplica). Lo tildado que ya no está en el rango
  // visible (cambió el rango) simplemente no cuenta.
  const sumable = !esAnio;
  const filasSel = sumable ? filas.filter(f => seleccion.has(f.periodo)) : [];
  const conCasillas = sumable && vistaEf !== 'pv';
  const todasTildadas = filas.length > 0 && filasSel.length === filas.length;
  const alternar = (periodo: string) =>
    setSeleccion(prev => {
      const sig = new Set(prev);
      if (sig.has(periodo)) sig.delete(periodo);
      else sig.add(periodo);
      return sig;
    });
  const tildar = (periodos: string[]) => setSeleccion(new Set(periodos));

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between mb-4">
        <div>
          <div className="text-base font-semibold inline-flex items-center gap-1.5">
            Facturación histórica
            <VerDetalle detalle={detalleHistorico} />
          </div>
          <div className="text-sm text-muted-foreground">
            {esAnio ? 'Por año' : 'Por mes'} · {rangoTxt}
            {desdeTxt}
          </div>
        </div>
        <Tabs value={vistaEf} onValueChange={(v) => setVista(v as Vista)}>
          <TabsList className="w-full lg:w-auto">
            <TabsTrigger value="ambos" className="flex-1 lg:flex-none">Ambos</TabsTrigger>
            <TabsTrigger value="emitidas" className="flex-1 lg:flex-none">Emitidas</TabsTrigger>
            <TabsTrigger value="recibidas" className="flex-1 lg:flex-none">Recibidas</TabsTrigger>
            {hayPV && (
              <TabsTrigger value="pv" className="flex-1 lg:flex-none">Puntos de venta</TabsTrigger>
            )}
          </TabsList>
        </Tabs>
      </div>

      {real && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between mb-4">
          <Tabs value={String(rango)} onValueChange={(v) => setRango(Number(v) as Rango)}>
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="12" className="flex-1 sm:flex-none">12 meses</TabsTrigger>
              <TabsTrigger value="24" className="flex-1 sm:flex-none">24 meses</TabsTrigger>
              <TabsTrigger value="60" className="flex-1 sm:flex-none">5 años</TabsTrigger>
              <TabsTrigger value="999" className="flex-1 sm:flex-none">Todo</TabsTrigger>
            </TabsList>
          </Tabs>
          {rango === 12 && <SelectorVentana12 />}
          <Tabs value={unidad} onValueChange={(v) => setUnidad(v as Unidad)}>
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="nominal" className="flex-1 sm:flex-none">Nominal</TabsTrigger>
              <TabsTrigger value="hoy" className="flex-1 sm:flex-none">Pesos de hoy</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      )}

      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ left: 0, right: 12, top: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="periodo"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              interval="preserveStartEnd"
              minTickGap={esAnio ? 0 : 8}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              tickFormatter={(v) => formatCurrency(v, { compact: true })}
            />
            <Tooltip
              cursor={{ fill: 'hsl(var(--muted) / 0.4)' }}
              contentStyle={{
                background: 'hsl(var(--card))',
                border: '1px solid hsl(var(--border))',
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(value: number) => formatMonto(value)}
              // En la vista por punto de venta el tooltip es propio: suma el sistema de cada punto
              // (para distinguir los que se llaman igual) y esconde los que no facturaron.
              content={
                vistaEf === 'pv'
                  ? (props) => (
                      <TooltipPuntosVenta
                        activo={props.active}
                        series={props.payload as SerieTooltip[] | undefined}
                        periodo={props.label as string | undefined}
                        rotulo={rotuloPV}
                        sistema={sistemaPV}
                      />
                    )
                  : undefined
              }
            />
            <Legend
              wrapperStyle={{ fontSize: 12 }}
              iconType="circle"
              // Cada punto de venta aclara con qué sistema emite: es lo único que diferencia dos
              // puntos con el mismo nombre.
              formatter={(value, entry) => {
                const sis = vistaEf === 'pv' ? sistemaPV(Number(entry?.dataKey)) : undefined;
                return (
                  <span>
                    {value}
                    {sis && <span className="text-muted-foreground"> · {sis}</span>}
                  </span>
                );
              }}
            />
            {(vistaEf === 'ambos' || vistaEf === 'emitidas') && (
              <Bar
                dataKey="Emitidas"
                stackId="emit"
                fill="hsl(var(--primary))"
                radius={hayIngresos ? [0, 0, 0, 0] : [6, 6, 0, 0]}
              />
            )}
            {(vistaEf === 'ambos' || vistaEf === 'emitidas') && hayIngresos && (
              <Bar
                dataKey="Ingresos no fact."
                stackId="emit"
                fill="hsl(var(--warning))"
                radius={[6, 6, 0, 0]}
              />
            )}
            {vistaEf === 'pv' &&
              pvs.map((pv, i) => (
                <Bar
                  key={pv}
                  dataKey={String(pv)}
                  name={rotuloPV(pv)}
                  stackId="pv"
                  fill={COLORES_PV[i % COLORES_PV.length]}
                  radius={i === pvs.length - 1 ? [6, 6, 0, 0] : [0, 0, 0, 0]}
                />
              ))}
            {(vistaEf === 'ambos' || vistaEf === 'recibidas') && (
              <Bar
                dataKey="Recibidas"
                fill="hsl(var(--muted-foreground))"
                radius={[6, 6, 0, 0]}
                opacity={0.45}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          {vistaEf === 'recibidas'
            ? `Compras del período: ${formatMonto(totalRecib)}`
            : vistaEf === 'ambos'
              ? `Ventas del período: ${formatMonto(totalEmit)} · Compras: ${formatMonto(totalRecib)}`
              : `Ventas del período: ${formatMonto(totalEmit)}`}
        </span>
        {real && (
          <span>
            {unidad === 'hoy'
              ? `Ajustado por inflación${refCorto ? ` — pesos de ${refCorto}` : ''}. Cifra de referencia.`
              : 'Valores nominales de cada período.'}
            {isFetching ? ' · Actualizando…' : ''}
          </span>
        )}
      </div>

      {sumable && (
        <SumaMeses
          cliente={cliente}
          meses={filasSel}
          nominal={unidad === 'nominal'}
          hayIngresos={hayIngresos}
          cerrados={modo12 === 'cerrados'}
          onUltimos12={() =>
            tildar(filas.filter(f => enVentana12(f.periodo, modo12)).map(f => f.periodo))
          }
          onTodos={() => tildar(filas.map(f => f.periodo))}
          onLimpiar={() => tildar([])}
        />
      )}

      {/* Escritorio: tabla. Mobile (< lg): tarjetas apiladas. */}
      <div className="mt-6 hidden max-h-80 overflow-auto scrollbar-thin -mx-6 px-6 lg:block">
        {vistaEf === 'pv' ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{esAnio ? 'Año' : 'Mes'}</TableHead>
                {pvs.map(pv => (
                  <TableHead key={pv} className="whitespace-nowrap text-right">
                    <div className="tabular-nums">{formatPuntoVenta(pv)}</div>
                    {pvIndex.get(pv)?.nombre && (
                      <div className="max-w-[9rem] truncate text-[11px] font-normal normal-case text-foreground">
                        {pvIndex.get(pv)!.nombre}
                      </div>
                    )}
                    {sistemaPV(pv) && (
                      <div className="max-w-[9rem] truncate text-[11px] font-normal normal-case text-muted-foreground">
                        {sistemaPV(pv)}
                      </div>
                    )}
                  </TableHead>
                ))}
                <TableHead className="text-right">Total emitidas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...filas].reverse().map(f => (
                <TableRow key={f.periodo}>
                  <TableCell className="whitespace-nowrap font-medium">
                    {formatPeriodoLargo(f.periodo, esAnio)}
                  </TableCell>
                  {pvs.map(pv => (
                    <TableCell key={pv} className="whitespace-nowrap text-right tabular-nums">
                      {f.pv[pv] == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        formatMonto(f.pv[pv])
                      )}
                    </TableCell>
                  ))}
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                    {formatMonto(f.emit)}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableCell className="whitespace-nowrap font-semibold">Total del período</TableCell>
                {pvs.map(pv => (
                  <TableCell
                    key={pv}
                    className="whitespace-nowrap text-right font-semibold tabular-nums"
                  >
                    {formatMonto(totalPorPV[pv] ?? 0)}
                  </TableCell>
                ))}
                <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                  {formatMonto(totalMostrado)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {conCasillas && (
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Tildar todos los meses"
                      checked={todasTildadas}
                      ref={el => {
                        if (el) el.indeterminate = filasSel.length > 0 && !todasTildadas;
                      }}
                      onChange={() => tildar(todasTildadas ? [] : filas.map(f => f.periodo))}
                      className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]"
                    />
                  </TableHead>
                )}
                <TableHead>{esAnio ? 'Año' : 'Mes'}</TableHead>
                <TableHead className="text-right">Emitidas netas</TableHead>
                {hayIngresos && <TableHead className="text-right">Ingresos no fact.</TableHead>}
                <TableHead className="text-right">Recibidas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...filas].reverse().map(f => (
                <TableRow
                  key={f.periodo}
                  onClick={conCasillas ? () => alternar(f.periodo) : undefined}
                  className={cn(
                    conCasillas && 'cursor-pointer',
                    conCasillas && seleccion.has(f.periodo) && 'bg-primary/[0.06] hover:bg-primary/[0.09]',
                  )}
                >
                  {conCasillas && (
                    <TableCell className="w-10">
                      <input
                        type="checkbox"
                        aria-label={`Tildar ${formatPeriodoLargo(f.periodo, esAnio)}`}
                        checked={seleccion.has(f.periodo)}
                        onChange={() => alternar(f.periodo)}
                        onClick={e => e.stopPropagation()}
                        className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]"
                      />
                    </TableCell>
                  )}
                  <TableCell className="font-medium">{formatPeriodoLargo(f.periodo, esAnio)}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {formatMonto(f.emit)}
                  </TableCell>
                  {hayIngresos && (
                    <TableCell
                      className={cn(
                        'text-right tabular-nums',
                        f.ing > 0 ? 'text-warning-foreground font-medium' : 'text-muted-foreground',
                      )}
                    >
                      {f.ing > 0 ? formatMonto(f.ing) : '—'}
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular-nums">{formatMonto(f.recib)}</TableCell>
                </TableRow>
              ))}
              {filas.length > 0 && (
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  {conCasillas && <TableCell className="w-10" />}
                  <TableCell className="whitespace-nowrap font-semibold">Total del período</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                    {formatMonto(totalEmit)}
                  </TableCell>
                  {hayIngresos && (
                    <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                      {formatMonto(totalIng)}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                    {formatMonto(totalRecib)}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Mobile: en la vista por punto de venta, una tarjeta por período con el detalle de cada punto. */}
      <div className="mt-5 space-y-3 lg:hidden">
        {filas.length > 0 && (
          <div className="rounded-xl border border-border/60 bg-muted/40 p-3">
            <div className="font-semibold">Total del período</div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Ventas</span>
                <span className="tabular-nums font-semibold">{formatMonto(totalEmit)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Compras</span>
                <span className="tabular-nums font-semibold">{formatMonto(totalRecib)}</span>
              </div>
              {hayIngresos && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Ing. no fact.</span>
                  <span className="tabular-nums font-semibold">{formatMonto(totalIng)}</span>
                </div>
              )}
            </div>
          </div>
        )}
        {vistaEf === 'pv' &&
          [...filas].reverse().map(f => (
            <div key={f.periodo} className="rounded-xl border border-border/60 p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">{formatPeriodoLargo(f.periodo, esAnio)}</span>
                <span className="text-sm font-medium tabular-nums">{formatMonto(f.emit)}</span>
              </div>
              <div className="mt-2 space-y-1">
                {pvs.map(pv => (
                  <div key={pv} className="flex justify-between gap-3 text-xs">
                    <span className="tabular-nums text-muted-foreground">
                      {rotuloPV(pv)}
                      {sistemaPV(pv) && <span className="opacity-70"> · {sistemaPV(pv)}</span>}
                    </span>
                    <span className="tabular-nums">
                      {f.pv[pv] == null ? '—' : formatMonto(f.pv[pv])}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        {vistaEf !== 'pv' &&
          [...filas].reverse().map(f => (
            <div
              key={f.periodo}
              onClick={conCasillas ? () => alternar(f.periodo) : undefined}
              className={cn(
                'rounded-xl border border-border/60 p-3',
                conCasillas && 'cursor-pointer',
                conCasillas && seleccion.has(f.periodo) && 'border-primary/40 bg-primary/[0.06]',
              )}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-medium">
                  {conCasillas && (
                    <input
                      type="checkbox"
                      aria-label={`Tildar ${formatPeriodoLargo(f.periodo, esAnio)}`}
                      checked={seleccion.has(f.periodo)}
                      onChange={() => alternar(f.periodo)}
                      onClick={e => e.stopPropagation()}
                      className="h-4 w-4 accent-[hsl(var(--primary))]"
                    />
                  )}
                  {formatPeriodoLargo(f.periodo, esAnio)}
                </span>
                <span className="text-sm tabular-nums font-medium">
                  {formatMonto(f.emit)}{' '}
                  <span className="text-xs font-normal text-muted-foreground">emitidas</span>
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {hayIngresos && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Ing. no fact.</span>
                    <span
                      className={cn(
                        'tabular-nums',
                        f.ing > 0 ? 'text-warning-foreground font-medium' : 'text-muted-foreground',
                      )}
                    >
                      {f.ing > 0 ? formatMonto(f.ing) : '—'}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Recibidas</span>
                  <span className="tabular-nums">{formatMonto(f.recib)}</span>
                </div>
              </div>
            </div>
          ))}
      </div>
    </Card>
  );
}

function formatPeriodoCorto(periodo: string, esAnio: boolean) {
  return esAnio ? periodo : formatMesCorto(periodo);
}

function formatPeriodoLargo(periodo: string, esAnio: boolean) {
  return esAnio ? periodo : formatMesLargo(periodo);
}

function formatMesCorto(mes: string) {
  const [y, m] = mes.split('-');
  const nombres = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${nombres[Number(m) - 1]} ${y.slice(2)}`;
}

function formatMesLargo(mes: string) {
  const [y, m] = mes.split('-');
  const nombres = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  return `${nombres[Number(m) - 1]} ${y}`;
}
