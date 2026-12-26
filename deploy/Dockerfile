# Two images from one file. `app` has the pages, accounts and projects. `builder` compiles people's code, and holds nothing else.
#   docker build -f deploy/Dockerfile --target app .
#   docker build -f deploy/Dockerfile --target builder .
FROM node:24-slim AS source
RUN npm install -g pnpm@11.17.0
WORKDIR /srv
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

FROM source AS pages
RUN pnpm build

FROM source AS packages
RUN pnpm install --prod --frozen-lockfile

# ---------------------------------------------------------------- The builder
FROM emscripten/emsdk:7.0.5 AS builder
ARG TARGETARCH
# Set to fewer cores for a quick build while testing, such as "arduino:avr".
ARG CORES="arduino:avr esp32:esp32@4.0.0 rp2040:rp2040"
ENV ARDUINO_DIRECTORIES_DATA=/arduino/data ARDUINO_DIRECTORIES_USER=/arduino/user ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/arduino-downloads ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS="https://espressif.github.io/arduino-esp32/package_esp32_index.json https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json" \
    BREADBOARD_EMXX=/emsdk/upstream/emscripten/em++ BREADBOARD_ONLINE=1
RUN curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_1.5.1_Linux_$([ "$TARGETARCH" = arm64 ] && echo ARM64 || echo 64bit).tar.gz" | tar xz -C /usr/local/bin arduino-cli \
 && useradd --create-home maker && mkdir -p /arduino /srv /emsdk/upstream/emscripten/cache && chown -R maker /arduino /srv /emsdk/upstream/emscripten/cache
USER maker
# The ESP32 tools come with every chip there is: what no board here uses is cleared away again.
RUN arduino-cli core update-index && arduino-cli core install $CORES \
 && rm -rf /tmp/arduino-downloads /arduino/data/packages/esp32/tools/esp32s2-libs /arduino/data/packages/esp32/tools/esp32h2-libs /arduino/data/packages/esp32/tools/esp32c5-libs /arduino/data/packages/esp32/tools/esp32p4*-libs /arduino/data/packages/esp32/tools/esp32s31-libs /arduino/data/packages/esp32/tools/*gdb* /arduino/data/packages/esp32/tools/openocd*
COPY --chown=maker deploy/libraries.txt /tmp/libraries.txt
RUN arduino-cli lib update-index && tr '\n' '\0' < /tmp/libraries.txt | xargs -0 arduino-cli lib install && rm -rf /tmp/arduino-downloads
WORKDIR /srv
COPY --chown=maker package.json ./
COPY --from=packages --chown=maker /srv/node_modules ./node_modules
COPY --chown=maker server ./server
COPY --chown=maker src ./src
# Builds a sketch for each board ahead of time, which makes the script that runs sketches, and leaves everyone's first run quick.
RUN node --no-warnings server/warm.ts /srv/runner.mjs
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --retries=12 CMD curl -fs localhost:8080/health
CMD ["node", "--no-warnings", "server/builder.ts"]

# ---------------------------------------------------------------- The app
FROM node:24-slim AS app
ENV NODE_ENV=production PORT=8080 BREADBOARD_DATA=/data BREADBOARD_RUNNER=/srv/runner.mjs
WORKDIR /srv
COPY package.json ./
COPY --from=packages /srv/node_modules ./node_modules
COPY --from=pages /srv/dist ./dist
COPY server ./server
COPY src ./src
# Taken while the image is made, so what runs in people's browsers never comes from a builder that has seen strangers' code.
COPY --from=builder /srv/runner.mjs ./runner.mjs
RUN mkdir -p /data && chown node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --retries=12 CMD node -e "fetch('http://localhost:8080/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--no-warnings", "server/main.ts"]
