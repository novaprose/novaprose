# The NovaProse file server (Nova Drive).
#   docker build -t novaprose-drive apps/drive-server
#   docker run -p 1235:1235 -e NOVA_DRIVE_SECRET=… -e NOVA_DRIVE_PUBLIC_URL=https://files.example.com \
#     -v novaprose-drive:/data novaprose-drive
FROM node:24-slim

ENV NODE_ENV=production \
    PORT=1235 \
    NOVA_DRIVE_DIR=/data/files

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src ./src

# Files live in the /data volume; the process doesn't run as root.
RUN mkdir -p /data/files && chown -R node:node /data
VOLUME /data
USER node

EXPOSE 1235
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/server.mjs"]
