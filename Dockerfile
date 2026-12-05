# =====================================================================
# Etapa 1: dependencias PHP (Composer)
# Solo se copia /app/vendor a la imagen final; composer no viaja.
# =====================================================================
FROM composer:2 AS vendor
WORKDIR /app

COPY composer.json composer.lock ./
RUN composer install --no-dev --prefer-dist --no-scripts --no-autoloader \
    --no-interaction --no-progress --ignore-platform-reqs

COPY . .
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative --no-scripts

# =====================================================================
# Etapa 2: assets frontend (Vite)
# Solo se copia /app/public/build; node_modules y Node no viajan.
# =====================================================================
FROM node:22-alpine AS assets
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Variables VITE_*: Vite las incrusta en el JavaScript al compilar, así que deben
# existir en el build (el .env no entra en la imagen). Railway pasa automáticamente
# las variables del servicio a los ARG declarados; en local las pasa
# docker-compose.local.yml (build.args). Son públicas por diseño (quedan en el JS).
ARG VITE_APP_NAME
ARG VITE_GOOGLE_MAPS_API_KEY
ARG VITE_WEBSOCKET_URL
ARG VITE_API_URL
ARG VITE_LOGO_SVG
ARG VITE_LOGO_PNG
ARG VITE_LOGO_ALT

ENV NODE_ENV=production
RUN npm run build

# =====================================================================
# Etapa 3: runtime (PHP-FPM + Nginx + Supervisor)
# =====================================================================
FROM php:8.2-fpm-alpine

# Extensiones PHP: el instalador elimina las libs -dev al terminar
COPY --from=mlocati/php-extension-installer /usr/bin/install-php-extensions /usr/local/bin/
# apk upgrade: aplica parches de seguridad de Alpine publicados después de la imagen base
RUN install-php-extensions gd zip pdo_pgsql mbstring \
 && apk upgrade --no-cache \
 && apk add --no-cache \
    nginx \
    supervisor \
    imagemagick \
    ghostscript \
    ghostscript-fonts

# Configuración PHP para producción
RUN { \
    echo "max_execution_time = 120"; \
    echo "max_input_time = 120"; \
    echo "memory_limit = 512M"; \
    echo "post_max_size = 100M"; \
    echo "upload_max_filesize = 100M"; \
    } >> /usr/local/etc/php/php.ini

WORKDIR /app

# Código de la app (incluye storage/app/public; ver .dockerignore)
COPY . /app/
COPY --from=vendor /app/vendor /app/vendor
COPY --from=assets /app/public/build /app/public/build

# Create the storage link in the image so runtime can keep the root filesystem read-only.
RUN if [ -L public/storage ]; then rm -f public/storage; elif [ -e public/storage ]; then echo "public/storage exists and is not a symlink" >&2; exit 1; fi \
 && ln -s /app/storage/app/public public/storage

# Inicialización de Laravel
RUN echo "🏗️  [BUILD] Inicializando Laravel..." && \
    php artisan package:discover --ansi && \
    php artisan optimize && \
    echo "✅ [BUILD] Laravel inicializado"

# Directorios de almacenamiento y permisos
RUN echo "📁 [BUILD] Creando directorios de almacenamiento..." && \
    mkdir -p \
      storage/app/private \
      storage/app/public/clientes/fotos_lugar \
      storage/app/public/productos \
      storage/app/public/empresas \
      storage/app/public/entregas \
      storage/app/public/visitas \
      storage/app/public/proveedores \
      storage/app/public/fotos_lugar \
      storage/app/backups/images \
      storage/logs \
      storage/framework/cache \
      storage/framework/sessions \
      storage/framework/views \
      public/bootstrap/cache \
      /run/nginx \
      /var/log/supervisor && \
    chown -R www-data:www-data storage bootstrap/cache public/bootstrap/cache && \
    chmod -R u=rwX,g=rwX,o= storage bootstrap/cache public/bootstrap/cache && \
    echo "✅ [BUILD] Directorios y permisos listos"

# nginx.conf no se copia: supervisord arranca nginx con -c /app/nginx.conf (viene con el código)
COPY supervisord.conf /etc/supervisord.conf

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

EXPOSE 8080

CMD ["/usr/bin/supervisord", "-c", "/etc/supervisord.conf"]
