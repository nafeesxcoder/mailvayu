# MailVanta: one image for the web app and the sending worker.
#   docker compose up -d        (see docker-compose.yml)
# The backend is TypeScript run directly by Node (type stripping), so only the web app needs a build step.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Keep WORKDIR /app in both stages: the build links frontend/.next/node_modules to /app/node_modules by absolute path.
FROM node:24-slim AS run
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/frontend/.next frontend/.next
COPY frontend/public frontend/public
COPY frontend/next.config.ts frontend/next.config.ts
COPY frontend/scripts/next.mjs frontend/scripts/next.mjs
COPY backend backend
USER node
EXPOSE 3000
# The default runs the web app; docker-compose.yml also starts the worker and the migrations from this image.
CMD ["npm", "start"]
