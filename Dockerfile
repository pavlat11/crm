FROM php:8.3-apache
RUN apt-get update \
 && apt-get install -y --no-install-recommends libjpeg-dev libpng-dev libwebp-dev libzip-dev \
 && docker-php-ext-configure gd --with-jpeg --with-webp \
 && docker-php-ext-install gd zip \
 && rm -rf /var/lib/apt/lists/* \
 && a2enmod rewrite
RUN sed -ri 's!/var/www/html!/srv/crm/public!g' /etc/apache2/sites-available/*.conf \
 && printf '<Directory /srv/crm/public>\n  AllowOverride All\n  Require all granted\n</Directory>\n' > /etc/apache2/conf-enabled/crm.conf \
 && printf 'upload_max_filesize=20M\npost_max_size=64M\nexpose_php=Off\n' > /usr/local/etc/php/conf.d/crm.ini
COPY . /srv/crm
ENV CRM_DATA=/data
VOLUME /data
CMD ["sh", "-c", "mkdir -p /data && chown www-data:www-data /data && exec apache2-foreground"]
