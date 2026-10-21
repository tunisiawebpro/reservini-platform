# syntax=docker/dockerfile:1
#
# Multi-stage build: dependencies are installed once and only the runtime
# files are copied into the final image.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# argon2 ships prebuilt binaries; --ignore-scripts would break the install.
RUN npm ci --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

# Run as a non-root user.
RUN addgroup -S app && adduser -S app -G app

COPY --from=deps --chown=app:app /app/node_modules ./node_modules
COPY --chown=app:app package.json ./
COPY --chown=app:app src ./src
COPY --chown=app:app migrations ./migrations

USER app
EXPOSE 3000

# The container is considered healthy when the API reports a working database.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
