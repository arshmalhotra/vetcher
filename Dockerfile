# Venue Tinder: a small Node server with no dependencies.
# Photos and saved votes are mounted as volumes (see docker-compose.yml), so the image stays tiny.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
COPY venues.json regions.json fixes.json geocodes.json travel.json rates.json ./
# settings.local.json is optional: the glob copies it only when it exists.
COPY settings*.json ./
ENV PORT=4321 SAVE=1 DATA_DIR=/app/data
EXPOSE 4321
# Runs as root so it can write to the mounted data/ folder whatever its owner is on the host.
CMD ["node", "server.js"]
