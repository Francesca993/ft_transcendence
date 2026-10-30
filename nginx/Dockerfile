ARG NODE_VERSION=24.22.0
ARG NPM_VERSION=12.2.0
ARG NGINX_VERSION=1.29

FROM node:${NODE_VERSION}-alpine AS frontend-build
ARG NPM_VERSION
RUN npm install -g npm@${NPM_VERSION}
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM nginx:${NGINX_VERSION}-alpine
RUN apk add --no-cache openssl
COPY --from=frontend-build /app/dist/frontend/browser /usr/share/nginx/html
COPY nginx/templates/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 nginx/docker-entrypoint.d/10-generate-cert.sh /docker-entrypoint.d/10-generate-cert.sh
