/**
 * Qué 12 meses se miran en las vistas de control de la ficha (Facturación 12m e Histórico):
 *  - 'enCurso': los 12 meses calendario que terminan en el mes en curso (incluye un mes incompleto).
 *  - 'cerrados': los 12 últimos meses ya terminados (en dic-2026: dic-2025 a nov-2026).
 * Pedido de un contador (dic-2026) para el control mensual. Es sólo de VISTA: el tope, la categoría
 * y la recategorización siguen midiéndose con el mes en curso (ver `monotributo.ts`).
 * La elección se comparte entre clientes y solapas y queda guardada en este navegador.
 */
import { useSyncExternalStore } from 'react';
import { HOY } from '@/lib/monotributo';

export type ModoVentana12 = 'enCurso' | 'cerrados';

const LS_MODO = 'orbita_ventana12';
const oyentes = new Set<() => void>();

function leer(): ModoVentana12 {
  try {
    return localStorage.getItem(LS_MODO) === 'cerrados' ? 'cerrados' : 'enCurso';
  } catch {
    return 'enCurso';
  }
}

let modoActual: ModoVentana12 = leer();

function cambiarModo(modo: ModoVentana12) {
  modoActual = modo;
  try {
    localStorage.setItem(LS_MODO, modo);
  } catch {
    /* sin localStorage: la elección dura hasta recargar, no es grave */
  }
  oyentes.forEach(f => f());
}

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

export function useModoVentana12(): [ModoVentana12, (modo: ModoVentana12) => void] {
  return [useSyncExternalStore(suscribir, () => modoActual), cambiarModo];
}

/** Primer y último mes (día 1) de la ventana. */
export function limitesVentana12(modo: ModoVentana12, hoy: Date = HOY): { inicio: Date; fin: Date } {
  const corrido = modo === 'cerrados' ? 1 : 0;
  return {
    inicio: new Date(hoy.getFullYear(), hoy.getMonth() - 11 - corrido, 1),
    fin: new Date(hoy.getFullYear(), hoy.getMonth() - corrido, 1),
  };
}

/** Fecha → 'YYYY-MM'. */
export function claveMes(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** ¿El mes 'YYYY-MM' cae dentro de la ventana? */
export function enVentana12(mes: string, modo: ModoVentana12, hoy: Date = HOY): boolean {
  const { inicio, fin } = limitesVentana12(modo, hoy);
  return mes >= claveMes(inicio) && mes <= claveMes(fin);
}
