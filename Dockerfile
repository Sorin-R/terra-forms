FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY index.html tsconfig.json LICENSE THIRD-PARTY-NOTICES.txt ./
COPY src src
COPY runtime runtime
RUN npm run build
FROM build AS checks
COPY tests tests
USER node
CMD ["npm","test"]

# Node runs the test harness and local SMTP/HTTPS fixtures only. Apache runs the actual ZIP.
FROM php:8.3-apache@sha256:fbaa7a681182819711b6b1966fd9a080aad83071e8fcd6a440da35ae6833edea AS phpchecks
WORKDIR /app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules /app/node_modules
COPY src src
COPY tests tests
COPY package.json .
RUN sed -i 's/^Listen 80$/Listen 127.0.0.1:3100/' /etc/apache2/ports.conf && \
    sed -i 's/:80>/:3100>/' /etc/apache2/sites-available/000-default.conf && \
    printf 'openssl.cafile=/tmp/local-ca.pem\ncurl.cainfo=/tmp/local-ca.pem\n' > /usr/local/etc/php/conf.d/test.ini
ENV PHP_EXPORT=1
CMD ["node","--test","tests/delivery.test.mjs"]

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY --from=build /app/dist dist
COPY serve.mjs .
USER node
EXPOSE 8080
CMD ["node","serve.mjs"]
