/**
 * DesglosePageosCard Component
 *
 * Responsabilidades:
 * ✅ Mostrar desglose de pagos por tipo desde detalles_pago_venta
 * ✅ Mostrar cantidad y monto total por tipo de pago
 * ✅ Mostrar sumatoria total de pagos desglosados
 */

import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/presentation/components/ui/card';
import { Loader2 } from 'lucide-react';

interface DetallePagoDesglosado {
    tipo_pago_id: number;
    tipo: string;
    codigo: string;
    total: number;
    cantidad: number;
}

interface DesglosePageosCardProps {
    detallesPagoDesglosado: DetallePagoDesglosado[] | null;
    totalDetallesPago: number;
    cargando?: boolean;
}

const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-BO', {
        style: 'currency',
        currency: 'BOB',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(value);
};

export function DesglosePageosCard({
    detallesPagoDesglosado,
    totalDetallesPago = 0,
    cargando = false
}: DesglosePageosCardProps) {

    if (cargando) {
        return (
            <Card className="gap-3 rounded-md py-3 shadow-none border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <CardHeader className="px-3 pt-0">
                    <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100">💳 Desglose de Pagos por Tipo</CardTitle>
                </CardHeader>
                <CardContent className="px-3">
                    <div className="flex items-center justify-center py-12">
                        <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
                        <span className="ml-2 text-slate-600 dark:text-slate-400">Cargando datos...</span>
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (!detallesPagoDesglosado || detallesPagoDesglosado.length === 0) {
        return (
            <Card className="gap-3 rounded-md py-3 shadow-none border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <CardHeader className="px-3 pt-0">
                    <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100">💳 Desglose de Pagos por Tipo</CardTitle>
                    <CardDescription className="text-xs">
                        Sumatoria de pagos registrados en detalles_pago_venta
                    </CardDescription>
                </CardHeader>
                <CardContent className="px-3">
                    <p className="text-slate-500 dark:text-slate-400 text-center py-6">
                        No hay pagos desglosados registrados
                    </p>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="gap-3 rounded-md py-3 shadow-none border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <CardHeader className="px-3 pt-0">
                <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100">💳 Desglose de Pagos por Tipo</CardTitle>
                <CardDescription className="text-xs">
                    Sumatoria de pagos registrados en detalles_pago_venta
                </CardDescription>
            </CardHeader>
            <CardContent className="px-3">
                <div className="space-y-3">
                    {/* Tabla de desglose */}
                    <div className="overflow-x-auto">
                        <table className="w-full text-[13px]">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-700">
                                    <th className="text-left py-1.5 px-2 font-semibold text-slate-700 dark:text-slate-300">
                                        Tipo de Pago
                                    </th>
                                    <th className="text-right py-1.5 px-2 font-semibold text-slate-700 dark:text-slate-300">
                                        Cantidad
                                    </th>
                                    <th className="text-right py-1.5 px-2 font-semibold text-slate-700 dark:text-slate-300">
                                        Monto Total
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {detallesPagoDesglosado.map((detalle, index) => (
                                    <tr
                                        key={`${detalle.tipo_pago_id}-${index}`}
                                        className="border-b border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition"
                                    >
                                        <td className="py-1.5 px-2">
                                            <div>
                                                <p className="font-medium text-slate-900 dark:text-slate-100">
                                                    {detalle.tipo}
                                                </p>
                                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                                    ({detalle.codigo})
                                                </p>
                                            </div>
                                        </td>
                                        <td className="text-right py-1.5 px-2 text-slate-600 dark:text-slate-300">
                                            {detalle.cantidad}
                                        </td>
                                        <td className="text-right py-1.5 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                            {formatCurrency(detalle.total)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Sumatoria Total */}
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                        <div className="flex justify-between items-center bg-blue-50 dark:bg-blue-900/30 rounded-md p-4">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 text-lg">
                                Total Pagos Desglosados:
                            </span>
                            <span className="font-bold text-blue-600 dark:text-blue-400 text-2xl">
                                {formatCurrency(totalDetallesPago)}
                            </span>
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
