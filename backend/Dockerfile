# syntax=docker/dockerfile:1

# keep these in sync with scripts/toolchain/toolchain.versions
ARG NODE_VERSION=24.22.0
ARG NPM_VERSION=12.2.0

FROM node:${NODE_VERSION}-alpine AS base
ARG NPM_VERSION
RUN npm install -g npm@${NPM_VERSION}
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
    npx prisma generate
RUN npm run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM base AS prisma
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma.config.ts ./
COPY prisma ./prisma
RUN chown -R node:node /app
USER node

FROM base AS runtime
ENV NODE_ENV=production
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY assets/avatars/default.png ./assets/avatars/default.png
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
