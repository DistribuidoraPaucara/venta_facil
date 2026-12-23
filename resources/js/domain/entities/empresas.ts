// Domain: empresas
import type { Id } from './shared';
import type { BaseEntity, BaseFormData } from './generic';

export interface Empresa extends BaseEntity {
  id: Id;
  nombre_comercial: string;
  razon_social: string;
  nit?: string | null;
  telefono?: string | null;
  email?: string | null;
  sitio_web?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  pais?: string | null;
  logo_principal?: string | null;
  logo_compacto?: string | null;
  logo_footer?: string | null;
  qr_pago?: string | null;
  fav_ico?: string | null;
  mensaje_footer?: string | null;
  mensaje_legal?: string | null;
  configuracion_impresion?: Record<string, any>;
  activo: boolean;
  es_principal: boolean;
  permite_productos_fraccionados?: boolean;
  es_farmacia?: boolean;
  permite_vender_sin_stock?: boolean;
  permite_productos_alquilables?: boolean;
  permite_productos_comida?: boolean;
  permite_productos_combo?: boolean;
  permite_productos_adicionales?: boolean;
  permite_productos_produccion?: boolean;
  logistica_envios?: boolean;
  imprimir_al_crear_venta?: boolean;
  ventas_pantalla_completa?: boolean;
  created_at?: string;
  updated_at?: string;
  // Conteos (withCount) en el listado
  usuarios_count?: number;
  productos_count?: number;
  clientes_count?: number;
}

export interface EmpresaFormData extends BaseFormData {
  id?: Id;
  nombre_comercial: string;
  razon_social: string;
  nit?: string | null;
  telefono?: string | null;
  email?: string | null;
  sitio_web?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  pais?: string | null;
  logo_principal?: File | string | null;
  logo_compacto?: File | string | null;
  logo_footer?: File | string | null;
  qr_pago?: File | string | null;
  fav_ico?: File | string | null;
  mensaje_footer?: string | null;
  mensaje_legal?: string | null;
  activo?: boolean;
  es_principal?: boolean;
  permite_productos_fraccionados?: boolean;
  es_farmacia?: boolean;
  permite_vender_sin_stock?: boolean;
  permite_productos_alquilables?: boolean;
  permite_productos_comida?: boolean;
  permite_productos_combo?: boolean;
  permite_productos_adicionales?: boolean;
  permite_productos_produccion?: boolean;
  logistica_envios?: boolean;
  imprimir_al_crear_venta?: boolean;
  ventas_pantalla_completa?: boolean;
}
