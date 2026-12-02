// Presentation Layer: Generic pagination — compacta (Enterprise Minimal + Data-Dense)
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { router } from '@inertiajs/react';
import type { PaginationLink } from '@/domain/entities/shared';
import NotificationService from '@/infrastructure/services/notification.service';

interface GenericPaginationProps {
  links: PaginationLink[];
  isLoading?: boolean;
}

export default function GenericPagination({ links, isLoading = false }: GenericPaginationProps) {
  // ✅ MEJORA: Normalizar URL para evitar contenido mixto
  const normalizeUrl = (url: string): string => {
    if (!url) return url;

    // Si la URL comienza con http://, convertir a URL relativa
    if (url.startsWith('http://')) {
      try {
        const parsedUrl = new URL(url);
        const currentUrl = new URL(window.location.href);

        // Si es el mismo dominio, usar ruta relativa
        if (parsedUrl.hostname === currentUrl.hostname) {
          const normalizedUrl = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
          console.warn(`[Pagination] URL normalizada: ${url} → ${normalizedUrl}`);
          return normalizedUrl;
        }
      } catch (e) {
        console.warn('[Pagination] Error parseando URL:', url, e);
      }
    }

    return url;
  };

  const handlePageNavigation = (url: string | null) => {
    if (url && !isLoading) {
      // ✅ MEJORA: Normalizar URL antes de navegar
      const normalizedUrl = normalizeUrl(url);

      router.get(normalizedUrl, {}, {
        preserveState: false,
        preserveScroll: false,
        onError: (errors) => {
          NotificationService.error('Error al navegar entre páginas');
          console.error('Pagination errors:', errors);
        }
      });
    }
  };

  // Función para limpiar y traducir las etiquetas
  const getCleanLabel = (label: string): string => {
    // Limpiar HTML entities y elementos
    const cleanHtml = label.replace(/&laquo;|&raquo;|<[^>]*>/g, '').trim();

    // Traducir textos comunes de paginación
    if (label.includes('pagination.previous') || label.includes('&laquo;') || cleanHtml === 'Previous') {
      return 'Anterior';
    }
    if (label.includes('pagination.next') || label.includes('&raquo;') || cleanHtml === 'Next') {
      return 'Siguiente';
    }

    return cleanHtml || label;
  };

  if (!links || links.length === 0) {
    return null;
  }

  return (
    <nav className="flex flex-wrap items-center gap-0.5" aria-label="Navegación de páginas">
      {links.map((link, index) => {
        const cleanLabel = getCleanLabel(link.label);
        const isPrev = cleanLabel === 'Anterior';
        const isNext = cleanLabel === 'Siguiente';
        const isEllipsis = cleanLabel === '...';

        if (isEllipsis) {
          return (
            <span key={index} className="px-1 text-xs text-muted-foreground">
              …
            </span>
          );
        }

        return (
          <button
            key={index}
            type="button"
            disabled={!link.url || isLoading}
            onClick={() => handlePageNavigation(link.url)}
            aria-current={link.active ? 'page' : undefined}
            aria-label={isPrev || isNext ? cleanLabel : `Ir a la página ${cleanLabel}`}
            title={isPrev || isNext ? cleanLabel : `Ir a la página ${cleanLabel}`}
            className={cn(
              'inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-medium tabular-nums transition-colors',
              'disabled:pointer-events-none disabled:opacity-40',
              link.active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {isPrev ? <ChevronLeft className="h-3.5 w-3.5" /> : isNext ? <ChevronRight className="h-3.5 w-3.5" /> : cleanLabel}
          </button>
        );
      })}
    </nav>
  );
}
