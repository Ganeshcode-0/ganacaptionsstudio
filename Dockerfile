# Gana Captions Studio — Production Dockerfile
# Provides Node.js 20 LTS runtime with system FFmpeg and FFprobe binaries.

FROM node:20-bookworm-slim

# Install system dependencies: FFmpeg, FFprobe, ca-certificates, and fonts for subtitle rendering
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    fonts-liberation \
    fonts-dejavu-core \
    python3 \
    python3-venv \
    git \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node.js dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Install the pinned Indic Shift tokenizer in an isolated Python environment.
COPY requirements-indic-shift.txt ./
RUN python3 -m venv /opt/indic-shift-venv \
 && /opt/indic-shift-venv/bin/pip install --no-cache-dir --upgrade pip \
 && /opt/indic-shift-venv/bin/pip install --no-cache-dir -r requirements-indic-shift.txt
ENV INDIC_SHIFT_PYTHON=/opt/indic-shift-venv/bin/python

# Copy application code
COPY . .

# Environment defaults (overridden by Render environment settings)
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=10000

# Expose web service port
EXPOSE 10000

# Default start command launches the unified API + static frontend web server
CMD ["node", "backend/src/server.js"]
