# --- Stage 1: build ---------------------------------------------------------
# Installs all dependencies (including dev ones like TypeScript) and compiles src/ to dist/.
FROM node:22-alpine AS build
WORKDIR /app

# Copy only the package files first, so Docker can cache the npm install step
# and skip it when only the source code changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# --- Stage 2: run -----------------------------------------------------------
# A smaller image with only what the app needs at runtime: no TypeScript, no tests.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# app.ts looks for the web page at ../public relative to dist/, so keep them side by side.
COPY --from=build /app/dist ./dist
COPY public ./public

# Run as the non-root "node" user that the official image provides.
USER node

EXPOSE 3000
CMD ["node", "dist/server.js"]
