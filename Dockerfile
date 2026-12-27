# Stage 1: Build the React + Vite frontend
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Stage 2: Production Node.js server (Express + WebSocket + SQLite)
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0
ENV DB_PATH=/app/server/data/krikbuzz.db

COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev --no-audit --no-fund

COPY server/src ./server/src
COPY --from=client-build /app/client/dist ./client/dist

RUN mkdir -p /app/server/data

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["node", "--no-warnings", "server/src/index.js"]
