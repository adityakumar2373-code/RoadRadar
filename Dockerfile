FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src src
COPY scripts/pwa.mjs scripts/pwa.mjs
COPY public public
COPY vite.config.js index.html ./
ARG VITE_API_URL=/api
ARG VITE_START_LIVE=false
RUN npm run build
FROM nginx:alpine AS web
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
FROM python:3.12-slim AS api
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY backend/requirements.txt backend/ml-requirements.txt backend/
ARG REQUIREMENTS=requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir -r backend/${REQUIREMENTS} && useradd --create-home radar && mkdir .models && chown radar .models
COPY backend backend
COPY public/data/city.bin public/data/city.bin
USER radar
CMD ["python","-m","uvicorn","backend.main:app","--host","0.0.0.0","--port","8000","--no-access-log"]
