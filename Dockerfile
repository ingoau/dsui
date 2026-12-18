FROM node:24-slim AS build
ENV NODE_OPTIONS=--max-old-space-size=640
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/undici ./node_modules/undici
COPY server ./server
COPY package.json ./
USER node
EXPOSE 8080
CMD ["node", "server/index.ts"]
