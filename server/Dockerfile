# Build stage
FROM node:20-slim AS builder

WORKDIR /app

# Install OpenSSL required by Prisma engine
RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/
RUN npm install

COPY . .
RUN npx prisma generate
RUN npm run build

# Production stage
FROM node:20-slim
WORKDIR /app

# Install OpenSSL in production image
RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/downloads ./downloads

# /app/prisma is a named volume (holds dev.db). A volume keeps the files from the
# FIRST image it was created with, so a schema.prisma inside it goes stale on every
# later deploy. Keep the live schema outside the volume and push from there.
COPY prisma/schema.prisma ./schema/schema.prisma

# Create directories for audio/video recordings, downloads, and database
RUN mkdir -p uploads/recordings uploads/media uploads/student prisma downloads

ENV PORT=5000
ENV DATABASE_URL="file:/app/prisma/dev.db"
ENV RECORDINGS_DIR="/app/uploads/recordings"
ENV CLIENT_ORIGIN="*"

EXPOSE 5000

# Prepare older databases, push DB schema, add missing accounts, and start server (also when adding accounts fails:
# the existing ones still work).
# --skip-generate: never regenerate the Prisma client at runtime (it was generated
# at build time from the current schema; regenerating from a stale schema removed
# models like MediaItem -> "Cannot read properties of undefined (reading 'findMany')").
CMD ["sh", "-c", "node dist/migrate.js && npx prisma db push --schema=./schema/schema.prisma --skip-generate && { node dist/seed.js || true; } && node dist/server.js"]
