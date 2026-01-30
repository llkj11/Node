FROM node:20-slim

# Install Docker CLI and other useful tools
RUN apt-get update && apt-get install -y \
    docker.io \
    curl \
    procps \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install claude CLI globally
RUN npm install -g @anthropic-ai/claude-code

# Copy package files and install dependencies
COPY package*.json ./
RUN npm install

# Copy application code
COPY index.js ./

# Create directories and set ownership to node user (UID 1000)
# Add node user to docker group for socket access
RUN mkdir -p /app/auth /app/memory /app/.claude && \
    chown -R node:node /app && \
    groupmod -g 984 docker && usermod -aG docker node

# Switch to non-root user
USER node

CMD ["node", "index.js"]
