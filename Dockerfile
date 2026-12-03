FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY scripts/copy-fonts.mjs scripts/
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci --workspace @research-whiteboard/server --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server/main.ts server/rooms.ts server/store.ts server/validate.ts ./server/
COPY scripts/import-boards.mjs ./scripts/
COPY src/live/protocol.ts src/live/id.ts ./src/live/
COPY src/boards/storage.ts src/boards/document.ts ./src/boards/
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=8s --start-period=15s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/main.ts"]
