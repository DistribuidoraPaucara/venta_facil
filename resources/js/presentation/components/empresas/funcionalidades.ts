import { CookingPot, Maximize2, Printer, Layers, Pill, PackageOpen, PackagePlus, Repeat, Scissors, ShoppingBasket, Truck, type LucideIcon } from 'lucide-react';

import type { EmpresaFormData } from '@/domain/entities/empresas';

export type FuncionalidadKey = Extract<
    keyof EmpresaFormData,
    | 'permite_productos_fraccionados'
    | 'es_farmacia'
    | 'permite_vender_sin_stock'
    | 'permite_productos_alquilables'
    | 'permite_productos_comida'
    | 'permite_productos_combo'
    | 'permite_productos_adicionales'
    | 'permite_productos_produccion'
    | 'logistica_envios'
    | 'imprimir_al_crear_venta'
    | 'ventas_pantalla_completa'
>;

/** Funcionalidades opcionales por empresa (mismas descripciones que el config anterior). */
export const FUNCIONALIDADES: { key: FuncionalidadKey; label: string; descripcion: string; icon: LucideIcon }[] = [
    { key: 'permite_productos_fraccionados', label: 'Productos fraccionados', descripcion: 'Conversiones de unidades en productos', icon: Scissors },
    { key: 'es_farmacia', label: 'Farmacia', descripcion: 'Campos de medicamentos (principio activo, uso de medicación)', icon: Pill },
    { key: 'permite_vender_sin_stock', label: 'Vender sin stock', descripcion: 'Permite vender aunque no haya stock; el inventario queda en negativo hasta la próxima compra', icon: PackageOpen },
    { key: 'permite_productos_alquilables', label: 'Alquilables', descripcion: 'Marcar productos como alquilables', icon: Repeat },
    { key: 'permite_productos_comida', label: 'Comida', descripcion: 'Productos de comida sin control de stock', icon: CookingPot },
    { key: 'permite_productos_combo', label: 'Combos', descripcion: 'Combos de productos', icon: ShoppingBasket },
    { key: 'permite_productos_adicionales', label: 'Adicionales', descripcion: 'Productos adicionales (toppings, salsas, etc.)', icon: PackagePlus },
    { key: 'permite_productos_produccion', label: 'Producción', descripcion: 'Productos con recetas (ingredientes y cantidades)', icon: Layers },
    { key: 'logistica_envios', label: 'Logística de envíos', descripcion: 'Elegir entre retiro y envío en ventas y proformas', icon: Truck },
    { key: 'imprimir_al_crear_venta', label: 'Imprimir al vender', descripcion: 'Imprimir el ticket automáticamente al crear una venta', icon: Printer },
    { key: 'ventas_pantalla_completa', label: 'Ventas en pantalla completa', descripcion: 'Nueva venta se abre sin menú lateral ni header; un botón los muestra', icon: Maximize2 },
];
