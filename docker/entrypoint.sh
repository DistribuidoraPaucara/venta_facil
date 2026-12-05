#!/bin/sh
# Arranque del contenedor (reemplaza a supervisord, que necesitaba Python).
#
# 1. Copia al volumen las imágenes del repositorio (storage/app/public) que falten.
# 2. Crea carpetas, regenera las cachés de Laravel y ajusta permisos.
# 3. Ejecuta php-fpm y nginx. Si cualquiera de los dos termina, el contenedor
#    termina para que Docker/Railway lo reinicie (antes supervisord lo ocultaba).
#
# PID 1 es tini (ENTRYPOINT del Dockerfile): reenvía señales y limpia procesos huérfanos.
set -eu
cd /app

log() { echo "[entrypoint] $*"; }

# --- 0) Permisos -------------------------------------------------------------
# root es dueño; el grupo www-data (php-fpm y nginx) puede leer y escribir.
# Va primero: con cap_drop ALL (docker-compose.local.yml) root no tiene
# DAC_OVERRIDE y no puede entrar en carpetas de www-data hasta ser su dueño
# (p. ej. un volumen recién creado, o carpetas que crea php-fpm al subir fotos).
# "chown -R" de busybox lee cada carpeta ANTES de cambiarle el dueño, así que
# primero se cambian las carpetas de arriba hacia abajo: find recorre en
# preorden y ejecuta chown en cada carpeta antes de entrar en ella.
mkdir -p storage bootstrap/cache
find storage bootstrap/cache -type d -exec chown root:www-data {} \;
chown -R root:www-data storage bootstrap/cache
chmod -R u=rwX,g=rwX,o= storage bootstrap/cache

# --- 1) Imágenes del repositorio → storage/app/public ------------------------
# En Railway ese directorio es un volumen que tapa lo que trae la imagen, por eso
# las imágenes del repo viajan en /opt/storage-seed y se copian en cada arranque.
# Archivo por archivo, solo si no existe: NUNCA sobrescribe. Las fotos subidas por
# los usuarios (y cualquier archivo ya presente con el mismo nombre) se conservan.
# (No se usa "cp -n" de carpeta: el de busybox se salta carpetas que ya existen.)
if [ -d /opt/storage-seed/public ]; then
    mkdir -p storage/app/public
    copiados=$(cd /opt/storage-seed/public && find . -type f | while IFS= read -r f; do
        if [ ! -e "/app/storage/app/public/$f" ]; then
            mkdir -p "/app/storage/app/public/$(dirname "$f")"
            cp -p "$f" "/app/storage/app/public/$f" && echo x
        fi
    done | wc -l)
    chown -R root:www-data storage/app/public
    chmod -R u=rwX,g=rwX,o= storage/app/public
    log "storage/app/public: $copiados archivo(s) del repositorio copiados, $(find storage/app/public -type f | wc -l) en total"
fi

# --- 2) Carpetas que Laravel y nginx necesitan --------------------------------
mkdir -p \
    storage/app/private \
    storage/app/backups/images \
    storage/app/public/clientes/fotos_lugar \
    storage/app/public/productos \
    storage/app/public/empresas \
    storage/app/public/entregas \
    storage/app/public/visitas \
    storage/app/public/proveedores \
    storage/app/public/fotos_lugar \
    storage/framework/cache \
    storage/framework/sessions \
    storage/framework/views \
    storage/logs \
    bootstrap/cache \
    /run/nginx \
    /tmp/nginx/client_body /tmp/nginx/proxy /tmp/nginx/fastcgi /tmp/nginx/uwsgi /tmp/nginx/scgi \
    /var/lib/nginx/logs /var/lib/nginx/tmp

# --- 3) Configuración ---------------------------------------------------------
# En producción las variables vienen del entorno (Railway); un .env no debe pisarlas.
if [ "${APP_ENV:-}" = "production" ]; then
    rm -f .env
fi

if [ -z "${APP_KEY:-}" ] && ! grep -q '^APP_KEY=base64:' .env 2>/dev/null; then
    log "ADVERTENCIA: APP_KEY no está definida; Laravel no podrá cifrar sesiones ni cookies"
fi

# Cachés de Laravel (paquetes, configuración, eventos, rutas, vistas): se rehacen
# en cada arranque con el código de ESTA imagen y las variables reales del entorno.
# Así un bootstrap/cache que sobreviva de una versión anterior (p. ej. un volumen)
# no puede apuntar a paquetes o rutas que ya no existen.
rm -f bootstrap/cache/*.php
if ! { php artisan package:discover && php artisan optimize; }; then
    log "ADVERTENCIA: falló la generación de cachés; se continúa sin ellas"
    php artisan optimize:clear || true
fi

# --- 4) Permisos de lo que artisan pudo crear como root (logs, caches) --------
chown -R root:www-data bootstrap/cache storage/logs storage/framework
chmod -R u=rwX,g=rwX,o= bootstrap/cache storage/logs storage/framework

# --- 5) Procesos ---------------------------------------------------------------
php-fpm -F &
FPM_PID=$!
nginx -g 'daemon off;' -c /app/nginx.conf &
NGINX_PID=$!
log "php-fpm (pid $FPM_PID) y nginx (pid $NGINX_PID) iniciados"

detener() {
    log "señal de parada recibida: deteniendo nginx y php-fpm"
    kill -TERM "$NGINX_PID" "$FPM_PID" 2>/dev/null || true
    wait "$NGINX_PID" 2>/dev/null || true
    wait "$FPM_PID" 2>/dev/null || true
    exit 0
}
trap detener TERM INT QUIT

# Vigila ambos procesos; el sleep en segundo plano permite atender señales al instante.
while kill -0 "$FPM_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do
    sleep 2 &
    wait $! || true
done

log "php-fpm o nginx terminó inesperadamente: se detiene el contenedor para que se reinicie"
kill -TERM "$NGINX_PID" "$FPM_PID" 2>/dev/null || true
wait || true
exit 1
