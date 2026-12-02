import { Button } from '@/presentation/components/ui/button';
import { FileText, Sheet, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import ExcelJS from 'exceljs';
import { agregarHojaDatos, agregarResumenStock, descargarWorkbook, inferirColumnas, type ColumnaExcel, type MetaExcel } from '@/presentation/components/reportes/excel-reporte';

interface ExportButtonsProps {
    reportType: 'stock-actual' | 'vencimientos' | 'rotacion' | 'movimientos';
    filters?: Record<string, unknown>;
}

const TITULOS: Record<ExportButtonsProps['reportType'], string> = {
    'stock-actual': 'Reporte de stock actual',
    vencimientos: 'Reporte de vencimientos',
    rotacion: 'Reporte de rotación de inventario',
    movimientos: 'Reporte de movimientos de inventario',
};

/** Parámetros de consulta: los booleanos van como 1/0 (antes se descartaba `false` y "Todos" exportaba solo con stock). */
function construirParams(tipo: string, filters: Record<string, unknown>) {
    const params = new URLSearchParams({ tipo });
    Object.entries(filters).forEach(([k, v]) => {
        if (v === undefined || v === null || v === '') return;
        params.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
    });
    return params;
}

export function ExportButtons({ reportType, filters = {} }: ExportButtonsProps) {
    const [isLoading, setIsLoading] = useState(false);

    const handleExportPdf = async () => {
        try {
            setIsLoading(true);
            const params = construirParams(reportType, filters);

            const response = await fetch(`/reportes/inventario/export-pdf?${params}`, {
                method: 'GET',
                headers: {
                    'Accept': 'application/pdf',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            // Descargar el PDF
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `reporte_inventario_${reportType}_${new Date().toISOString().split('T')[0]}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);

            toast.success('📄 PDF descargado exitosamente');
        } catch (error) {
            console.error('Error descargando PDF:', error);
            toast.error('❌ Error al descargar el PDF');
        } finally {
            setIsLoading(false);
        }
    };

    const handleExportExcel = async () => {
        try {
            setIsLoading(true);
            const params = construirParams(reportType, filters);

            const response = await fetch(`/reportes/inventario/export?${params}`, {
                method: 'GET',
                headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const { data, columns, meta, filename } = (await response.json()) as {
                data: Record<string, unknown>[];
                columns: ColumnaExcel[] | null;
                meta: MetaExcel | null;
                filename: string;
            };

            if (!data?.length) {
                toast.error('No hay datos para exportar con los filtros actuales');
                return;
            }

            const metaFinal: MetaExcel = meta ?? { titulo: TITULOS[reportType], generado: new Date().toLocaleString('es-BO') };
            const wb = new ExcelJS.Workbook();
            wb.creator = metaFinal.usuario ?? 'Sistema';
            wb.created = new Date();

            // Hoja principal (columnas tipadas del servidor; si no vienen, se infieren de los datos)
            agregarHojaDatos(wb, reportType === 'stock-actual' ? 'Stock' : 'Datos', columns ?? inferirColumnas(data), data, metaFinal);
            if (reportType === 'stock-actual' && columns) agregarResumenStock(wb, data, metaFinal);

            await descargarWorkbook(wb, filename);
            toast.success(`Excel descargado (${data.length.toLocaleString('es-BO')} filas)`);
        } catch (error) {
            console.error('Error exportando Excel:', error);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="flex items-center gap-2">
            <Button onClick={handleExportPdf} disabled={isLoading} variant="outline" size="sm" className="h-8">
                <FileText className="h-3.5 w-3.5" />
                PDF
            </Button>
            <Button onClick={handleExportExcel} disabled={isLoading} variant="outline" size="sm" className="h-8">
                {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                {isLoading ? 'Generando…' : 'Excel'}
            </Button>
        </div>
    );
}
