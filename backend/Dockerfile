
FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --workspace backend --include-workspace-root=false
COPY backend/src backend/src
USER node
EXPOSE 3000
CMD ["npm", "start", "-w", "backend"]
