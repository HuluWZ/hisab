FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run web:build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci
COPY --from=build /app/web/dist ./web/dist
COPY config ./config
COPY db ./db
COPY src ./src
COPY tsconfig.json ./
EXPOSE 8888
CMD ["npx", "tsx", "src/server/index.ts"]
