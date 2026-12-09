# Image for the CUPA background worker (Vercel Daemon). The API does not use this image.
# It also holds the contract analysis runtime: Python 3, Slither and solc-select, pinned in
# docker/slither-requirements.txt and docker/slither-constraints.txt. Solidity compilers are not baked in.
# solc-select downloads the one compiler a contract needs, from binaries.soliditylang.org, into the
# worker user's home at analysis time.

# Stage 1: build the Python environment. Compilers and pip stay out of the final image.
FROM node:22-bookworm-slim AS pybuild
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv python3-pip build-essential \
  && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/slither
COPY docker/slither-requirements.txt docker/slither-constraints.txt /tmp/
RUN /opt/slither/bin/pip install --no-cache-dir --upgrade pip==24.3.1 \
  && /opt/slither/bin/pip install --no-cache-dir -r /tmp/slither-requirements.txt -c /tmp/slither-constraints.txt

# Stage 2: the worker.
FROM node:22-bookworm-slim
# python3 is the interpreter the venv links to. util-linux (prlimit) and coreutils (timeout) are in the base image
# and bound the analysis process (see src/modules/contract-analysis/slither.js).
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates python3 \
  && rm -rf /var/lib/apt/lists/*
COPY --from=pybuild /opt/slither /opt/slither
ENV PATH="/opt/slither/bin:${PATH}"
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate && npm prune --omit=dev
COPY src ./src
USER node
CMD ["node", "src/worker.js"]
