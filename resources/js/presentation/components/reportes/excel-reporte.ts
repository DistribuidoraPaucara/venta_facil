/**
 * Construcción de reportes Excel (ExcelJS) con estilo corporativo — compartido por los reportes
 * de stock actual y ventas por producto:
 *  - Encabezado con título, empresa, fecha, usuario y filtros aplicados.
 *  - Cabecera azul marino, filas finas con franjas suaves, formatos numéricos reales (no texto).
 *  - Autofiltro, paneles inmovilizados, fila de totales con SUBTOTAL (respeta el autofiltro).
 *  - Configurado para imprimir: horizontal, ajustado al ancho, cabecera repetida.
 */
import type ExcelJS from 'exceljs';

export type TipoColumna = 'text' | 'int' | 'qty' | 'money' | 'estado';

export interface ColumnaExcel {
    key: string;
    label: string;
    type: TipoColumna;
    width?: number;
    /** Sumar en la fila de totales */
    total?: boolean;
}

export interface MetaExcel {
    titulo: string;
    empresa?: string | null;
    usuario?: string | null;
    generado?: string;
    filtros?: string[];
}

type Fila = Record<string, unknown>;

const C = {
    acento: 'FF1E3A5F', // azul marino
    tinta: 'FF0F172A',
    secundario: 'FF64748B',
    borde: 'FFE2E8F0',
    franja: 'FFF8FAFC',
    totalFondo: 'FFF1F5F9',
    rojo: 'FFB91C1C',
    ambar: 'FFB45309',
    verde: 'FF15803D',
};

const FUENTE = 'Calibri';

const formatoNumero = (tipo: TipoColumna, valor: unknown): string | undefined => {
    if (tipo === 'money') return '#,##0.00';
    if (tipo === 'int') return '0';
    if (tipo === 'qty') return typeof valor === 'number' && !Number.isInteger(valor) ? '#,##0.00' : '#,##0';
    return undefined;
};

const esNumerica = (tipo: TipoColumna) => tipo === 'int' || tipo === 'qty' || tipo === 'money';

/** Convierte "stock_total" → "Stock total" (para reportes sin metadatos de columnas). */
export const etiquetaDesdeClave = (k: string) => {
    const t = k.replace(/_/g, ' ').trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Infere columnas a partir de los datos (respaldo para reportes que aún no envían `columns`). */
export function inferirColumnas(filas: Fila[]): ColumnaExcel[] {
    const claves = Array.from(new Set(filas.flatMap((f) => Object.keys(f))));
    return claves.map((key) => {
        const muestra = filas.find((f) => f[key] !== null && f[key] !== undefined)?.[key];
        const numerica = typeof muestra === 'number';
        return { key, label: etiquetaDesdeClave(key), type: numerica ? 'qty' : 'text', width: numerica ? 12 : Math.min(Math.max(key.length + 4, 14), 40) };
    });
}

/** Agrega una hoja de datos con encabezado, tabla, totales y configuración de impresión. */
export function agregarHojaDatos(wb: ExcelJS.Workbook, nombre: string, columnas: ColumnaExcel[], filas: Fila[], meta: MetaExcel) {
    const ws = wb.addWorksheet(nombre, {
        views: [{ state: 'frozen', ySplit: 5, xSplit: Math.min(2, columnas.length), showGridLines: false }],
        pageSetup: {
            paperSize: 9, // A4
            orientation: 'landscape',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
            printTitlesRow: '5:5',
        },
        headerFooter: { oddFooter: `&L&8${meta.empresa ?? ''} · ${meta.titulo}&R&8Página &P de &N` },
    });

    ws.columns = columnas.map((c) => ({ key: c.key, width: c.width ?? 14 }));
    const ultimaCol = columnas.length;

    // ── Encabezado del documento (filas 1–3) ──
    ws.mergeCells(1, 1, 1, ultimaCol);
    const titulo = ws.getCell(1, 1);
    titulo.value = meta.titulo;
    titulo.font = { name: FUENTE, size: 14, bold: true, color: { argb: C.tinta } };
    ws.getRow(1).height = 22;

    ws.mergeCells(2, 1, 2, ultimaCol);
    ws.getCell(2, 1).value = [meta.empresa, meta.generado && `Generado: ${meta.generado}`, meta.usuario && `Por: ${meta.usuario}`].filter(Boolean).join('   ·   ');
    ws.getCell(2, 1).font = { name: FUENTE, size: 9, color: { argb: C.secundario } };

    ws.mergeCells(3, 1, 3, ultimaCol);
    ws.getCell(3, 1).value = meta.filtros?.length ? `Filtros: ${meta.filtros.join('   ·   ')}` : 'Filtros: ninguno';
    ws.getCell(3, 1).font = { name: FUENTE, size: 9, color: { argb: C.secundario } };

    // ── Cabecera de la tabla (fila 5) ──
    const filaCab = ws.getRow(5);
    columnas.forEach((c, i) => {
        const cell = filaCab.getCell(i + 1);
        cell.value = c.label;
        cell.font = { name: FUENTE, size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.acento } };
        cell.alignment = { vertical: 'middle', horizontal: esNumerica(c.type) ? 'right' : 'left', wrapText: true };
        cell.border = { bottom: { style: 'thin', color: { argb: C.acento } } };
    });
    filaCab.height = 20;

    // ── Datos (desde la fila 6) ──
    const primera = 6;
    filas.forEach((f, idx) => {
        const row = ws.getRow(primera + idx);
        columnas.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            const v = f[c.key];
            cell.value = v === null || v === undefined || v === '' ? null : (v as ExcelJS.CellValue);
            cell.font = { name: FUENTE, size: 10, color: { argb: C.tinta } };
            cell.alignment = { vertical: 'middle', horizontal: esNumerica(c.type) ? 'right' : 'left' };
            const fmt = formatoNumero(c.type, v);
            if (fmt) cell.numFmt = fmt;
            if (c.type === 'estado') {
                // Color + texto (nunca solo color)
                // Stock: Bajo/Alto/Normal · Ventas: Aprobado/Anulado
                const color = v === 'Bajo' || v === 'Anulado' ? C.rojo : v === 'Alto' ? C.ambar : v === 'Aprobado' ? C.verde : C.secundario;
                cell.font = { name: FUENTE, size: 10, bold: v !== 'Normal', color: { argb: color } };
            }
            cell.border = { bottom: { style: 'hair', color: { argb: C.borde } } };
            if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.franja } };
        });
    });
    const ultima = primera + filas.length - 1;

    // ── Autofiltro sobre cabecera + datos ──
    if (filas.length > 0) {
        ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: ultima, column: ultimaCol } };
    }

    // ── Totales con SUBTOTAL(109, …): suma solo lo visible al usar el autofiltro ──
    if (filas.length > 0 && columnas.some((c) => c.total)) {
        const filaTot = ws.getRow(ultima + 1);
        columnas.forEach((c, i) => {
            const cell = filaTot.getCell(i + 1);
            const letra = ws.getColumn(i + 1).letter;
            if (i === 0) cell.value = 'Total';
            if (c.total) {
                const suma = filas.reduce((a, f) => a + (typeof f[c.key] === 'number' ? (f[c.key] as number) : 0), 0);
                cell.value = { formula: `SUBTOTAL(109,${letra}${primera}:${letra}${ultima})`, result: suma };
                cell.numFmt = Number.isInteger(suma) ? '#,##0' : '#,##0.00';
            }
            cell.font = { name: FUENTE, size: 10, bold: true, color: { argb: C.tinta } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.totalFondo } };
            cell.alignment = { vertical: 'middle', horizontal: esNumerica(c.type) ? 'right' : 'left' };
            cell.border = { top: { style: 'thin', color: { argb: C.acento } } };
        });
    }

    return ws;
}

/** Hoja "Resumen" por almacén para el reporte de stock actual. */
export function agregarResumenStock(wb: ExcelJS.Workbook, filas: Fila[], meta: MetaExcel) {
    const porAlmacen = new Map<string, { productos: number; total: number; disponible: number; reservada: number; bajo: number; alto: number }>();
    filas.forEach((f) => {
        const k = String(f.almacen ?? 'Sin almacén');
        const a = porAlmacen.get(k) ?? { productos: 0, total: 0, disponible: 0, reservada: 0, bajo: 0, alto: 0 };
        a.productos += 1;
        a.total += Number(f.cantidad) || 0;
        a.disponible += Number(f.disponible) || 0;
        a.reservada += Number(f.reservada) || 0;
        if (f.estado === 'Bajo') a.bajo += 1;
        if (f.estado === 'Alto') a.alto += 1;
        porAlmacen.set(k, a);
    });

    const columnas: ColumnaExcel[] = [
        { key: 'almacen', label: 'Almacén', type: 'text', width: 24 },
        { key: 'productos', label: 'Productos', type: 'int', width: 12, total: true },
        { key: 'total', label: 'Unidades', type: 'qty', width: 13, total: true },
        { key: 'disponible', label: 'Disponibles', type: 'qty', width: 13, total: true },
        { key: 'reservada', label: 'Reservadas', type: 'qty', width: 13, total: true },
        { key: 'bajo', label: 'Stock bajo', type: 'int', width: 12, total: true },
        { key: 'alto', label: 'Stock alto', type: 'int', width: 12, total: true },
    ];
    const filasResumen = Array.from(porAlmacen.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([almacen, v]) => ({ almacen, ...v }));

    const ws = agregarHojaDatos(wb, 'Resumen', columnas, filasResumen, { ...meta, titulo: `${meta.titulo} — resumen por almacén` });
    ws.views = [{ state: 'frozen', ySplit: 5, showGridLines: false }];
    return ws;
}

/** Descarga un workbook en el navegador. */
export async function descargarWorkbook(wb: ExcelJS.Workbook, nombreArchivo: string) {
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nombreArchivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
}
