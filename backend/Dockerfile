# Production Dockerfile for PostLok Backend (Express + FFmpeg + Resvg)
FROM node:22-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

FROM base AS prod-deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV FFMPEG_PATH=/usr/bin/ffmpeg

# Install FFmpeg + Hindi Devanagari & Latin fonts for FFmpeg + Resvg caption overlays
RUN apk add --no-cache ffmpeg font-noto font-noto-devanagari libc6-compat

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 appuser

COPY --from=prod-deps --chown=appuser:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:nodejs /app/dist ./dist
COPY --from=builder --chown=appuser:nodejs /app/package.json ./package.json
COPY --from=builder --chown=appuser:nodejs /app/assets ./assets
RUN mkdir -p /app/public/generated && chown -R appuser:nodejs /app/public/generated

USER appuser
EXPOSE 4000
CMD ["node", "dist/server.js"]
