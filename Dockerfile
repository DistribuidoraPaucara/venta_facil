# check=skip=SecretsUsedInArgOrEnv
# (Las VITE_* no son secretos: Vite las incrusta en el JavaScript público. Ver etapa 2.)

# =====================================================================
# Etapa 1: código + dependencias PHP (Composer)
# Prepara /app tal como debe quedar en la imagen final; composer no viaja.
# =====================================================================
FROM composer:2 AS vendor
WORKDIR /app

COPY composer.json composer.lock ./
RUN composer install --no-dev --prefer-dist --no-scripts --no-autoloader \
    --no-interaction --no-progress --ignore-platform-reqs

COPY . .
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative --no-scripts

# Separa el código en tres partes para copiarlas a la imagen final sin capas duplicadas:
#   /app          → código (dueño root, solo lectura para php-fpm)
#   /out/writable → storage y caches (se copian con dueño www-data)
#   /out/seed     → imágenes del repo (storage/app/public), que el arranque copia
#                   al volumen en cada deploy sin pisar las existentes
# Además se quita resources/js y resources/css: ya están compilados en public/build.
RUN mkdir -p /out/seed /out/writable/bootstrap /out/writable/public/bootstrap \
 && mkdir -p storage/app/public public/bootstrap/cache bootstrap/cache \
 && cp -a storage/app/public /out/seed/public \
 && find storage/app/public -mindepth 1 -delete \
 && chmod -R u=rwX,g=rwX,o= storage bootstrap/cache public/bootstrap/cache \
 && mv storage /out/writable/storage \
 && mv bootstrap/cache /out/writable/bootstrap/cache \
 && mv public/bootstrap/cache /out/writable/public/bootstrap/cache \
 && rm -rf resources/js resources/css docker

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
# Etapa 3: runtime (PHP-FPM + Nginx, arrancados por docker/entrypoint.sh)
# =====================================================================
FROM php:8.2-fpm-alpine

# Extensiones PHP: el instalador elimina las libs -dev al terminar.
# apk upgrade: parches de seguridad de Alpine publicados después de la imagen base.
# tini: PID 1 liviano que reenvía señales y limpia procesos huérfanos.
# Sin supervisor (requería Python) ni ImageMagick/Ghostscript: la conversión
# PDF→imagen usa el servicio externo (PDF_IMAGE_SERVICE_*) y, si no responde,
# el código devuelve el PDF.
COPY --from=mlocati/php-extension-installer /usr/bin/install-php-extensions /usr/local/bin/
RUN install-php-extensions gd zip pdo_pgsql mbstring \
 && apk upgrade --no-cache \
 && apk add --no-cache nginx tini

# Configuración PHP para producción
RUN { \
    echo "max_execution_time = 120"; \
    echo "max_input_time = 120"; \
    echo "memory_limit = 512M"; \
    echo "post_max_size = 100M"; \
    echo "upload_max_filesize = 100M"; \
    } >> /usr/local/etc/php/php.ini

WORKDIR /app

COPY --from=vendor /app /app
COPY --from=vendor --chown=www-data:www-data /out/writable /app
COPY --from=vendor /out/seed /opt/storage-seed
COPY --from=assets /app/public/build /app/public/build
COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

# public/storage → storage/app/public (enlace en la imagen; el volumen se monta en el destino).
# optimize: caches de rutas, eventos y vistas (la de configuración se rehace al arrancar).
RUN if [ -L public/storage ]; then rm -f public/storage; elif [ -e public/storage ]; then echo "public/storage existe y no es un enlace" >&2; exit 1; fi \
 && ln -s /app/storage/app/public public/storage \
 && php artisan package:discover --ansi \
 && php artisan optimize \
 && mkdir -p /run/nginx

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

EXPOSE 8080

# Sin "USER": el arranque necesita root para ajustar permisos del volumen (Railway
# los monta como root) y copiar las imágenes del repo. El código PHP y las
# peticiones web corren como www-data (workers de php-fpm y nginx); solo los
# procesos maestros y el script de arranque son root, como en las imágenes oficiales.
# nosemgrep: dockerfile.security.missing-user-entrypoint.missing-user-entrypoint
ENTRYPOINT ["/sbin/tini", "--"]
# nosemgrep: dockerfile.security.missing-user.missing-user
CMD ["/usr/local/bin/entrypoint.sh"]
