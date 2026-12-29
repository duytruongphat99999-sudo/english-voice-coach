FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs public-practice.mjs ./
USER node
EXPOSE 3074
CMD ["node", "server.mjs"]
