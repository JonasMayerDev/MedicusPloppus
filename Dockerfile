FROM node:22-bookworm-slim AS frontend-base
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --fetch-timeout=30000 --fetch-retries=1; else npm install --fetch-timeout=30000 --fetch-retries=1; fi
COPY frontend/ ./

FROM frontend-base AS frontend-dev
CMD ["npm", "exec", "--", "vite", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

FROM frontend-base AS frontend-build
RUN npm run build

FROM python:3.12-slim-bookworm AS backend-base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
RUN useradd --create-home --uid 10001 app \
    && mkdir -p /app/backend/data && chown app /app/backend/data
VOLUME /app/backend/data
USER app
EXPOSE 8000

FROM backend-base AS backend-dev
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "/app/backend"]

FROM backend-base AS runtime
COPY backend/ ./backend/
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).close()"
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
